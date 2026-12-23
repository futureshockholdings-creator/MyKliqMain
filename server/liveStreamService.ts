import { spawn, execFile, type ChildProcessWithoutNullStreams } from "child_process";
import { promisify } from "util";
import * as fs from "fs";
import * as path from "path";
import jwt from "jsonwebtoken";
import type { Response } from "express";
import { and, eq, lt } from "drizzle-orm";
import { db } from "./db";
import { actions } from "@shared/schema";
import { storage } from "./storage";
import { ObjectStorageService } from "./objectStorage";
import { thumbnailService } from "./thumbnailService";
import { JWT_CONFIG } from "./mobile-auth";
import { invalidateCache } from "./cache";
import { cacheService } from "./cacheService";

const execFileAsync = promisify(execFile);

const LIVE_HLS_ROOT = "/tmp/live-hls";
const MAX_CONCURRENT_STREAMS = 3;
const MAX_DURATION_MS = 60 * 60 * 1000; // 60 minutes hard cap
const WARNING_AT_MS = 55 * 60 * 1000; // 55 minutes warning (5 min left)
const WATCHDOG_MS = 35_000; // Auto-finalize if no chunks arrive for 35s
const MAX_STDIN_BACKPRESSURE_BYTES = 10 * 1024 * 1024; // 10MB cap to protect RAM
const SEGMENT_REGEX = /^seg_\d{5}\.ts$/;

const PLAYBACK_TOKEN_ISSUER = "mykliq-live";
const PLAYBACK_TOKEN_AUDIENCE = "mykliq-live-playback";

export interface LiveStreamCallbacks {
  onStreamReady?: (actionId: string, userId: string) => void | Promise<void>;
  onStreamWarning?: (actionId: string, minutesRemaining: number) => void;
  onStreamEnded?: (actionId: string, reason: string, recordingUrl?: string | null) => void;
}

interface ActiveLiveSession {
  actionId: string;
  userId: string;
  streamDir: string;
  playlistPath: string;
  recordingPath: string;
  ffmpeg: ChildProcessWithoutNullStreams;
  startedAt: number;
  lastChunkAt: number;
  bytesReceived: number;
  chunksReceived: number;
  readyNotified: boolean;
  finalizing: Promise<string | null> | null;
  warningTimer: ReturnType<typeof setTimeout> | null;
  maxDurationTimer: ReturnType<typeof setTimeout> | null;
  watchdogInterval: ReturnType<typeof setInterval> | null;
  readyInterval: ReturnType<typeof setInterval> | null;
  syncInterval: ReturnType<typeof setInterval> | null;
  syncInFlight: boolean;
  uploadedSegments: Set<string>;
  lastUploadedPlaylist: string;
  callbacks: LiveStreamCallbacks;
}

class LiveStreamService {
  private sessions = new Map<string, ActiveLiveSession>();
  private objectStorage = new ObjectStorageService();

  /**
   * Wipe stale local /tmp/live-hls directories and mark ONLY expired (>65 min old)
   * DB 'live' actions as ended. Safe when Autoscale boots new machines mid-stream.
   */
  async cleanupOrphanedLiveStreamsOnBoot(): Promise<void> {
    try {
      fs.rmSync(LIVE_HLS_ROOT, { recursive: true, force: true });
      fs.mkdirSync(LIVE_HLS_ROOT, { recursive: true });
    } catch (err) {
      console.warn("[LiveStream] Failed to reset /tmp/live-hls on boot:", err);
    }

    try {
      const staleCutoff = new Date(Date.now() - 65 * 60 * 1000);
      const orphaned = await db
        .update(actions)
        .set({ status: "ended", endedAt: new Date() })
        .where(and(eq(actions.status, "live"), lt(actions.createdAt, staleCutoff)))
        .returning({ id: actions.id });
      if (orphaned.length > 0) {
        console.log(`[LiveStream] Marked ${orphaned.length} expired live stream(s) as ended on startup`);
        invalidateCache("kliq-feed");
        invalidateCache("actions");
        await cacheService.invalidatePattern("kliq-feed:*");
        await cacheService.invalidatePattern("actions:*");
      }
    } catch (err) {
      console.error("[LiveStream] Failed to clean expired live actions on boot:", err);
    }
  }

  hasActiveSession(actionId: string): boolean {
    return this.sessions.has(actionId);
  }

  getActiveStreamCount(): number {
    return this.sessions.size;
  }

  signPlaybackToken(actionId: string, userId: string): string {
    return jwt.sign(
      { actionId, userId },
      JWT_CONFIG.secret,
      {
        algorithm: JWT_CONFIG.algorithm,
        issuer: PLAYBACK_TOKEN_ISSUER,
        audience: PLAYBACK_TOKEN_AUDIENCE,
        expiresIn: "90m",
      }
    );
  }

  verifyPlaybackToken(token: string, expectedActionId: string): { actionId: string; userId: string } | null {
    if (!token) return null;
    try {
      const decoded = jwt.verify(token, JWT_CONFIG.secret, {
        algorithms: [JWT_CONFIG.algorithm],
        issuer: PLAYBACK_TOKEN_ISSUER,
        audience: PLAYBACK_TOKEN_AUDIENCE,
      }) as { actionId?: string; userId?: string };

      if (!decoded?.actionId || !decoded?.userId || decoded.actionId !== expectedActionId) {
        return null;
      }
      return { actionId: decoded.actionId, userId: decoded.userId };
    } catch {
      return null;
    }
  }

  isStreamReady(actionId: string): boolean {
    const session = this.sessions.get(actionId);
    if (!session) return false;
    try {
      if (!fs.existsSync(session.playlistPath)) return false;
      const content = fs.readFileSync(session.playlistPath, "utf8");
      const segments = content.match(/^seg_\d{5}\.ts$/gm);
      return !!segments && segments.length >= 2;
    } catch {
      return false;
    }
  }

  getRewrittenPlaylist(actionId: string, playbackToken: string): string | null {
    const session = this.sessions.get(actionId);
    if (!session || !this.isStreamReady(actionId)) return null;
    try {
      const raw = fs.readFileSync(session.playlistPath, "utf8");
      const encodedToken = encodeURIComponent(playbackToken);
      return raw.replace(/^(seg_\d{5}\.ts)$/gm, `$1?st=${encodedToken}`);
    } catch {
      return null;
    }
  }

  getSegmentPath(actionId: string, segmentName: string): string | null {
    if (!SEGMENT_REGEX.test(segmentName)) return null;
    const session = this.sessions.get(actionId);
    if (!session) return null;
    const fullPath = path.join(session.streamDir, segmentName);
    if (!fullPath.startsWith(session.streamDir + path.sep)) return null;
    if (!fs.existsSync(fullPath)) return null;
    return fullPath;
  }

  /**
   * Multi-machine readiness check: checks local disk first, then shared Object Storage.
   */
  async isStreamReadyAnywhere(actionId: string): Promise<boolean> {
    if (this.isStreamReady(actionId)) return true;
    try {
      const buf = await this.objectStorage.downloadBuffer(`live-hls/${actionId}/index.m3u8`);
      if (!buf) return false;
      const segments = buf.toString("utf8").match(/^seg_\d{5}\.ts$/gm);
      return !!segments && segments.length >= 2;
    } catch {
      return false;
    }
  }

  /**
   * Multi-machine playlist reader: serves local disk first, falls back to shared Object Storage.
   */
  async getRewrittenPlaylistAnywhere(actionId: string, playbackToken: string): Promise<string | null> {
    const localPlaylist = this.getRewrittenPlaylist(actionId, playbackToken);
    if (localPlaylist) return localPlaylist;
    try {
      const buf = await this.objectStorage.downloadBuffer(`live-hls/${actionId}/index.m3u8`);
      if (!buf) return null;
      const raw = buf.toString("utf8");
      const segments = raw.match(/^seg_\d{5}\.ts$/gm);
      if (!segments || segments.length < 2) return null;
      const encodedToken = encodeURIComponent(playbackToken);
      return raw.replace(/^(seg_\d{5}\.ts)$/gm, `$1?st=${encodedToken}`);
    } catch {
      return null;
    }
  }

  /**
   * Multi-machine segment server: serves local disk first, falls back to streaming from Object Storage.
   */
  async serveSegmentAnywhere(actionId: string, segmentName: string, res: Response): Promise<boolean> {
    if (!SEGMENT_REGEX.test(segmentName)) return false;
    const localPath = this.getSegmentPath(actionId, segmentName);
    if (localPath) {
      res.setHeader("Content-Type", "video/mp2t");
      res.setHeader("Cache-Control", "public, max-age=60");
      res.sendFile(localPath);
      return true;
    }
    try {
      return await this.objectStorage.streamPrivateFile(
        `live-hls/${actionId}/${segmentName}`,
        res,
        "video/mp2t",
        "public, max-age=60"
      );
    } catch {
      return false;
    }
  }

  private async syncLiveHlsToObjectStorage(session: ActiveLiveSession): Promise<void> {
    if (session.syncInFlight || session.finalizing) return;
    session.syncInFlight = true;
    try {
      if (!fs.existsSync(session.streamDir)) return;
      const entries = fs.readdirSync(session.streamDir);
      const localSegments = entries.filter((name) => SEGMENT_REGEX.test(name)).sort();

      // Upload any new completed .ts segments first so playlists never reference missing segments
      for (const segName of localSegments) {
        if (session.uploadedSegments.has(segName)) continue;
        const segPath = path.join(session.streamDir, segName);
        try {
          const data = fs.readFileSync(segPath);
          if (data.length === 0) continue;
          await this.objectStorage.uploadBuffer(
            data,
            `live-hls/${session.actionId}/${segName}`,
            "video/mp2t"
          );
          session.uploadedSegments.add(segName);
        } catch (segErr) {
          console.warn(`[LiveStream] Failed to sync segment ${segName} for ${session.actionId}:`, segErr);
        }
      }

      // Upload index.m3u8 only when every segment it references is already in Object Storage
      if (fs.existsSync(session.playlistPath)) {
        const playlistText = fs.readFileSync(session.playlistPath, "utf8");
        if (playlistText !== session.lastUploadedPlaylist) {
          const referenced = playlistText.match(/^seg_\d{5}\.ts$/gm) || [];
          const allUploaded =
            referenced.length >= 2 &&
            referenced.every((seg) => session.uploadedSegments.has(seg));
          if (allUploaded) {
            await this.objectStorage.uploadBuffer(
              Buffer.from(playlistText, "utf8"),
              `live-hls/${session.actionId}/index.m3u8`,
              "application/vnd.apple.mpegurl"
            );
            session.lastUploadedPlaylist = playlistText;
          }
        }
      }

      // Prune old segments from Object Storage (keep rolling window of latest 10)
      if (session.uploadedSegments.size > 10) {
        const sorted = Array.from(session.uploadedSegments).sort();
        const toDelete = sorted.slice(0, sorted.length - 10);
        for (const oldSeg of toDelete) {
          session.uploadedSegments.delete(oldSeg);
          void this.objectStorage
            .deletePrivateFile(`live-hls/${session.actionId}/${oldSeg}`)
            .catch(() => {});
        }
      }
    } catch (err) {
      console.warn(`[LiveStream] HLS Object Storage sync error for ${session.actionId}:`, err);
    } finally {
      session.syncInFlight = false;
    }
  }

  startIngestSession(
    actionId: string,
    userId: string,
    mimeType: string,
    callbacks: LiveStreamCallbacks
  ): { ok: true } | { ok: false; error: string } {
    if (this.sessions.has(actionId)) {
      return { ok: false, error: "This live stream is already broadcasting." };
    }
    if (this.sessions.size >= MAX_CONCURRENT_STREAMS) {
      return {
        ok: false,
        error: "Live streaming is currently at capacity. Please try again in a few minutes.",
      };
    }

    const streamDir = path.join(LIVE_HLS_ROOT, actionId);
    fs.rmSync(streamDir, { recursive: true, force: true });
    fs.mkdirSync(streamDir, { recursive: true });

    const playlistPath = path.join(streamDir, "index.m3u8");
    const segmentPattern = path.join(streamDir, "seg_%05d.ts");
    const recordingPath = path.join(streamDir, "recording.mp4");

    const teeTarget =
      `[f=hls:hls_time=2:hls_list_size=6:hls_flags=delete_segments+independent_segments+temp_file:hls_segment_filename=${segmentPattern}]${playlistPath}` +
      `|[f=mp4:movflags=frag_keyframe+empty_moov+default_base_moof]${recordingPath}`;

    const ffmpegArgs = [
      "-hide_banner",
      "-loglevel", "warning",
      "-fflags", "+genpts+discardcorrupt",
      "-err_detect", "ignore_err",
      "-probesize", "5000000",
      "-analyzeduration", "5000000",
      "-i", "pipe:0",
      "-map", "0:v:0",
      "-map", "0:a:0?",
      "-vf", "scale='min(1280,iw)':-2,setsar=1",
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-tune", "zerolatency",
      "-profile:v", "main",
      "-level:v", "3.1",
      "-pix_fmt", "yuv420p",
      "-fps_mode", "vfr",
      "-sc_threshold", "0",
      "-force_key_frames", "expr:gte(t,n_forced*2)",
      "-b:v", "1500k",
      "-maxrate", "2000k",
      "-bufsize", "3000k",
      "-threads", "2",
      "-flags", "+global_header",
      "-c:a", "aac",
      "-b:a", "128k",
      "-ar", "48000",
      "-ac", "2",
      "-af", "aresample=async=1:min_hard_comp=0.100000",
      "-avoid_negative_ts", "make_zero",
      "-max_muxing_queue_size", "1024",
      "-f", "tee",
      teeTarget,
    ];

    console.log(`[LiveStream] Spawning ffmpeg for action=${actionId}, mimeType=${mimeType}`);
    const ffmpeg = spawn("ffmpeg", ffmpegArgs, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const now = Date.now();
    const session: ActiveLiveSession = {
      actionId,
      userId,
      streamDir,
      playlistPath,
      recordingPath,
      ffmpeg,
      startedAt: now,
      lastChunkAt: now,
      bytesReceived: 0,
      chunksReceived: 0,
      readyNotified: false,
      finalizing: null,
      warningTimer: null,
      maxDurationTimer: null,
      watchdogInterval: null,
      readyInterval: null,
      syncInterval: null,
      syncInFlight: false,
      uploadedSegments: new Set<string>(),
      lastUploadedPlaylist: "",
      callbacks,
    };

    ffmpeg.stderr.on("data", (chunk: Buffer) => {
      const msg = chunk.toString("utf8").trim();
      if (msg) {
        console.warn(`[LiveStream ffmpeg:${actionId}] ${msg.slice(0, 400)}`);
      }
    });

    ffmpeg.stdin.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code !== "EPIPE" && err.code !== "ERR_STREAM_DESTROYED") {
        console.warn(`[LiveStream] stdin error for ${actionId}:`, err.message);
      }
    });

    ffmpeg.on("error", (err) => {
      console.error(`[LiveStream] ffmpeg spawn error for ${actionId}:`, err);
      void this.finalizeStream(actionId, "ffmpeg_error");
    });

    ffmpeg.on("exit", (code, signal) => {
      console.log(`[LiveStream] ffmpeg exited for ${actionId} (code=${code}, signal=${signal})`);
      if (!session.finalizing) {
        void this.finalizeStream(actionId, "ffmpeg_exited");
      }
    });

    // Poll until first 2 HLS segments exist, then fire onStreamReady once
    session.readyInterval = setInterval(() => {
      if (session.readyNotified || session.finalizing) return;
      if (this.isStreamReady(actionId)) {
        session.readyNotified = true;
        if (session.readyInterval) {
          clearInterval(session.readyInterval);
          session.readyInterval = null;
        }
        console.log(`[LiveStream] Stream ${actionId} is READY for HLS playback`);
        Promise.resolve(session.callbacks.onStreamReady?.(actionId, userId)).catch((err) => {
          console.error(`[LiveStream] onStreamReady callback error for ${actionId}:`, err);
        });
      }
    }, 1000);

    // 55-minute warning timer
    session.warningTimer = setTimeout(() => {
      if (!session.finalizing) {
        console.log(`[LiveStream] 55-minute warning for ${actionId}`);
        session.callbacks.onStreamWarning?.(actionId, 5);
      }
    }, WARNING_AT_MS);

    // 60-minute hard auto-end timer
    session.maxDurationTimer = setTimeout(() => {
      if (!session.finalizing) {
        console.log(`[LiveStream] 60-minute hard limit reached for ${actionId}`);
        void this.finalizeStream(actionId, "max_duration");
      }
    }, MAX_DURATION_MS);

    // 35-second ingest watchdog (handles dropped phones / closed tabs)
    session.watchdogInterval = setInterval(() => {
      if (session.finalizing) return;
      const idleMs = Date.now() - session.lastChunkAt;
      if (idleMs >= WATCHDOG_MS) {
        console.warn(`[LiveStream] Watchdog timeout (${idleMs}ms idle) for ${actionId}`);
        void this.finalizeStream(actionId, "ingest_timeout");
      }
    }, 5000);

    // Multi-machine sync: mirror HLS segments + playlist to Object Storage every 1s
    session.syncInterval = setInterval(() => {
      void this.syncLiveHlsToObjectStorage(session);
    }, 1000);

    this.sessions.set(actionId, session);
    return { ok: true };
  }

  writeChunk(actionId: string, chunk: Buffer): boolean {
    const session = this.sessions.get(actionId);
    if (!session || session.finalizing) return false;
    if (!chunk || chunk.length === 0) return true;

    session.lastChunkAt = Date.now();
    session.bytesReceived += chunk.length;
    session.chunksReceived += 1;

    if (session.ffmpeg.stdin.destroyed || !session.ffmpeg.stdin.writable) {
      return false;
    }

    if (session.ffmpeg.stdin.writableLength > MAX_STDIN_BACKPRESSURE_BYTES) {
      console.warn(`[LiveStream] Backpressure cap hit for ${actionId}; dropping chunk`);
      return true;
    }

    try {
      session.ffmpeg.stdin.write(chunk);
      return true;
    } catch (err) {
      console.warn(`[LiveStream] Failed writing chunk for ${actionId}:`, err);
      return false;
    }
  }

  async finalizeStream(actionId: string, reason: string): Promise<string | null> {
    const session = this.sessions.get(actionId);
    if (!session) return null;
    if (session.finalizing) return session.finalizing;

    const finalizePromise = this.runFinalization(session, reason);
    session.finalizing = finalizePromise;
    return finalizePromise;
  }

  private async runFinalization(session: ActiveLiveSession, reason: string): Promise<string | null> {
    const { actionId, userId, streamDir, recordingPath, ffmpeg, startedAt } = session;
    console.log(
      `[LiveStream] Finalizing ${actionId} (reason=${reason}, chunks=${session.chunksReceived}, bytes=${session.bytesReceived})`
    );

    if (session.warningTimer) clearTimeout(session.warningTimer);
    if (session.maxDurationTimer) clearTimeout(session.maxDurationTimer);
    if (session.watchdogInterval) clearInterval(session.watchdogInterval);
    if (session.readyInterval) clearInterval(session.readyInterval);
    if (session.syncInterval) clearInterval(session.syncInterval);

    // 1. Gracefully close ffmpeg stdin and wait up to 15s for flush
    await new Promise<void>((resolve) => {
      if (ffmpeg.exitCode !== null || ffmpeg.killed) {
        resolve();
        return;
      }
      const killTimer = setTimeout(() => {
        console.warn(`[LiveStream] ffmpeg did not exit cleanly for ${actionId}; sending SIGKILL`);
        try {
          ffmpeg.kill("SIGKILL");
        } catch {}
        resolve();
      }, 15_000);

      ffmpeg.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });

      try {
        if (!ffmpeg.stdin.destroyed) {
          ffmpeg.stdin.end();
        }
      } catch {
        try {
          ffmpeg.kill("SIGTERM");
        } catch {}
      }
    });

    // Remove from active live sessions immediately so HLS stops serving
    this.sessions.delete(actionId);

    const durationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    let recordingUrl: string | null = null;
    let thumbnailUrl: string | null = null;

    // 2. Mark action ended in DB
    try {
      await storage.endAction(actionId);
    } catch (err) {
      console.error(`[LiveStream] Failed to mark action ${actionId} ended:`, err);
    }

    // 3. Remux fragmented MP4 -> faststart replay MP4 & upload from disk
    try {
      if (fs.existsSync(recordingPath)) {
        const stat = fs.statSync(recordingPath);
        if (stat.size > 10_000) {
          const replayPath = path.join(streamDir, "replay.mp4");
          let uploadSourcePath = recordingPath;

          try {
            await execFileAsync("ffmpeg", [
              "-hide_banner",
              "-loglevel", "warning",
              "-y",
              "-i", recordingPath,
              "-c", "copy",
              "-movflags", "+faststart",
              replayPath,
            ], { timeout: 60_000 });

            if (fs.existsSync(replayPath) && fs.statSync(replayPath).size > 10_000) {
              uploadSourcePath = replayPath;
            }
          } catch (remuxErr) {
            console.warn(`[LiveStream] Faststart remux failed for ${actionId}, uploading fragmented MP4:`, remuxErr);
          }

          const fileName = `recordings/action_${actionId}_${Date.now()}.mp4`;
          recordingUrl = await this.objectStorage.uploadFileFromPath(
            uploadSourcePath,
            fileName,
            "video/mp4"
          );

          try {
            thumbnailUrl = await thumbnailService.generateThumbnailFromLocalFile(
              uploadSourcePath,
              `action_${actionId}`
            );
          } catch (thumbErr) {
            console.warn(`[LiveStream] Thumbnail generation failed for ${actionId}:`, thumbErr);
          }

          await storage.updateAction(actionId, {
            recordingUrl,
            recordingDuration: durationSeconds,
            ...(thumbnailUrl ? { thumbnailUrl } : {}),
          });

          await storage.enforceRecordingLimit(userId, 10);
          console.log(
            `[LiveStream] Saved replay for ${actionId}: ${recordingUrl} (${durationSeconds}s, thumb=${!!thumbnailUrl})`
          );
        } else {
          console.warn(`[LiveStream] Recording too small (${stat.size} bytes) for ${actionId}, skipping upload`);
        }
      }
    } catch (err) {
      console.error(`[LiveStream] Replay upload/finalization error for ${actionId}:`, err);
    }

    // 4. Clean up /tmp/live-hls/<actionId> and mirrored live HLS objects in Object Storage
    try {
      fs.rmSync(streamDir, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[LiveStream] Failed to clean temp dir for ${actionId}:`, err);
    }

    void (async () => {
      try {
        await this.objectStorage.deletePrivateFile(`live-hls/${actionId}/index.m3u8`);
        await Promise.allSettled(
          Array.from(session.uploadedSegments).map((seg) =>
            this.objectStorage.deletePrivateFile(`live-hls/${actionId}/${seg}`)
          )
        );
      } catch {}
    })();

    // 5. Invalidate feed/action caches & notify clients
    try {
      invalidateCache("kliq-feed");
      invalidateCache("actions");
      await cacheService.invalidatePattern("kliq-feed:*");
      await cacheService.invalidatePattern("actions:*");
    } catch (err) {
      console.warn(`[LiveStream] Cache invalidation error for ${actionId}:`, err);
    }

    try {
      session.callbacks.onStreamEnded?.(actionId, reason, recordingUrl);
    } catch (err) {
      console.warn(`[LiveStream] onStreamEnded callback error for ${actionId}:`, err);
    }

    return recordingUrl;
  }
}

export const liveStreamService = new LiveStreamService();
