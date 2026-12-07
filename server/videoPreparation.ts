import jwt from "jsonwebtoken";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { File } from "@google-cloud/storage";
import { ObjectStorageService, objectStorageClient } from "./objectStorage";
import { JWT_CONFIG } from "./mobile-auth";

const execFileAsync = promisify(execFile);
const MAX_BYTES = 250 * 1024 * 1024;
const LEASE_MS = 18 * 60 * 1000;
const CONVERSION_MS = 12 * 60 * 1000;
const AUDIENCE = "mykliq-video-preparation";
const VERSION = 1;
let activeConversions = 0;

type Preparation = {
  version: number;
  ownerId: string;
  updatedAt: number;
  status: "processing" | "ready" | "failed";
  attemptId: string;
  mediaUrl?: string;
  message?: string;
};

type Probe = {
  streams?: Array<{
    index?: number;
    codec_type?: string;
    codec_name?: string;
    pix_fmt?: string;
    color_transfer?: string;
    width?: number;
    height?: number;
    level?: number;
    avg_frame_rate?: string;
    disposition?: { attached_pic?: number };
  }>;
};

export class VideoPreparationError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Scoped to one newly-issued upload; cannot be used as an account/login token. */
export function createVideoUploadTicket(ownerId: string, objectPath: string): string {
  if (!/^\/objects\/uploads\/[A-Za-z0-9._-]+$/.test(objectPath)) {
    throw new Error("Invalid video upload location");
  }
  return jwt.sign({ ownerId, objectPath }, JWT_CONFIG.secret, {
    algorithm: "HS256", audience: AUDIENCE, issuer: "mykliq-media", expiresIn: "24h",
  });
}

function verifyTicket(ticket: unknown, ownerId: string): string {
  try {
    if (typeof ticket !== "string" || ticket.length > 4096) throw new Error();
    const payload = jwt.verify(ticket, JWT_CONFIG.secret, {
      algorithms: ["HS256"], audience: AUDIENCE, issuer: "mykliq-media",
    }) as jwt.JwtPayload;
    if (payload.ownerId !== ownerId ||
        typeof payload.objectPath !== "string" ||
        !/^\/objects\/uploads\/[A-Za-z0-9._-]+$/.test(payload.objectPath)) throw new Error();
    return payload.objectPath;
  } catch {
    throw new VideoPreparationError(403, "This video upload has expired. Please choose the video again.");
  }
}

function filesFor(sourcePath: string) {
  const parts = new ObjectStorageService().getPrivateObjectDir().split("/").filter(Boolean);
  const bucket = objectStorageClient.bucket(parts[0]);
  const prefix = parts.slice(1).join("/");
  const id = createHash("sha256").update(`${VERSION}:${sourcePath}`).digest("hex");
  return {
    job: bucket.file(`${prefix}/video-preparation/${id}.json`),
    output: bucket.file(`${prefix}/compatible-videos/${id}.mp4`),
    mediaUrl: `/objects/compatible-videos/${id}.mp4`,
  };
}

async function readJob(file: File): Promise<{ job?: Preparation; generation: string | number }> {
  try {
    const [metadata] = await file.getMetadata();
    // Read this exact generation so claim/update decisions cannot race.
    const [bytes] = await file.bucket.file(file.name, { generation: metadata.generation }).download();
    return { job: JSON.parse(bytes.toString("utf8")), generation: String(metadata.generation) };
  } catch (error: any) {
    if (error?.code === 404) return { generation: 0 };
    throw error;
  }
}

async function writeJob(file: File, job: Preparation, generation?: string | number) {
  await file.save(JSON.stringify(job), {
    resumable: false,
    metadata: { contentType: "application/json", cacheControl: "private, no-store" },
    ...(generation !== undefined ? { preconditionOpts: { ifGenerationMatch: generation } } : {}),
  });
}

async function finishJob(file: File, job: Preparation) {
  const current = await readJob(file);
  if (current.job?.attemptId !== job.attemptId) return;
  // A restarted/reclaimed preparation must not be overwritten by an older
  // worker finally completing after its lease expired.
  await writeJob(file, job, current.generation);
}

async function probeVideo(filePath: string): Promise<Probe> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_streams", "-of", "json", filePath,
  ], { timeout: 30000, maxBuffer: 1024 * 1024, killSignal: "SIGKILL" });
  return JSON.parse(stdout);
}

async function runPreparation(
  source: File, jobFile: File, output: File, mediaUrl: string, ownerId: string, attemptId: string,
) {
  let directory: string | undefined;
  let stage = "download";
  try {
    directory = await mkdtemp(path.join(tmpdir(), "mykliq-video-"));
    const inputPath = path.join(directory, "source");
    const outputPath = path.join(directory, "playback.mp4");
    await pipeline(source.createReadStream({ decompress: false }), createWriteStream(inputPath), {
      signal: AbortSignal.timeout(120000),
    });
    stage = "inspect";
    const probe = await probeVideo(inputPath);
    const video = probe.streams?.find(stream =>
      stream.codec_type === "video" && !stream.disposition?.attached_pic);
    const audio = probe.streams?.find(stream => stream.codec_type === "audio");
    if (!video || !Number.isInteger(video.index)) throw new Error("No video stream");
    const hdr = ["smpte2084", "arib-std-b67"].includes(video.color_transfer || "");
    const [numerator, denominator] = (video.avg_frame_rate || "").split("/").map(Number);
    const fps = denominator > 0 ? numerator / denominator : Infinity;
    const longEdge = Math.max(video.width || 0, video.height || 0);
    const shortEdge = Math.min(video.width || 0, video.height || 0);
    const canCopy = video.codec_name === "h264" && video.pix_fmt === "yuv420p" &&
      (!audio || audio.codec_name === "aac") && !hdr &&
      longEdge > 0 && longEdge <= 1920 && shortEdge <= 1080 &&
      fps > 0 && fps <= 30.1 && (video.level || Infinity) <= 41;

    stage = canCopy ? "repackage" : "convert";
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-threads", "2",
      "-i", inputPath, "-map", `0:${video.index}`, "-map", "0:a:0?", "-sn", "-dn"];
    if (canCopy) {
      args.push("-c", "copy");
    } else {
      const scale = "scale=w='if(gte(iw,ih),min(1920,iw),min(1080,iw))':h='if(gte(iw,ih),min(1080,ih),min(1920,ih))':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1";
      // iPhone HDR/HEVC needs tone mapping as well as a codec change, otherwise
      // the compatible copy can look washed out on SDR screens.
      const filter = hdr
        ? `${scale},zscale=t=linear:npl=100,format=gbrpf32le,tonemap=tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv,format=yuv420p`
        : scale;
      args.push("-vf", filter, "-filter_threads", "1", "-c:v", "libx264",
        "-threads", "2", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-profile:v", "main", "-level:v", "4.1",
        "-r", "30", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000");
      if (hdr) args.push("-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709");
    }
    args.push("-movflags", "+faststart", outputPath);
    await execFileAsync("ffmpeg", args, {
      timeout: CONVERSION_MS, maxBuffer: 1024 * 1024, killSignal: "SIGKILL",
    });
    stage = "verify";
    const result = await probeVideo(outputPath);
    if (!result.streams?.some(stream => stream.codec_type === "video" && stream.codec_name === "h264") ||
        result.streams.some(stream => stream.codec_type === "audio" && stream.codec_name !== "aac")) {
      throw new Error("Incompatible output");
    }
    const info = await stat(outputPath);
    if (!info.size || info.size > 512 * 1024 * 1024) throw new Error("Invalid output size");
    stage = "store";
    // Upload from disk, not a second large in-memory Buffer. Retain the source.
    await output.bucket.upload(outputPath, {
      destination: output.name, resumable: true, timeout: 120000,
      metadata: { contentType: "video/mp4", cacheControl: "public, max-age=3600, no-transform" },
    });
    await finishJob(jobFile, {
      version: VERSION, ownerId, attemptId, status: "ready", mediaUrl, updatedAt: Date.now(),
    });
    console.info(`[VideoPreparation] Ready; mode=${canCopy ? "repackage" : "convert"}`);
  } catch (error: any) {
    // Never log ffmpeg arguments/stderr, signed URLs, tickets or member files.
    const candidate = typeof error?.code === "string" || typeof error?.code === "number"
      ? String(error.code) : "";
    const code = /^[A-Z0-9_-]{1,40}$/.test(candidate) ? candidate : "PROCESSING_FAILED";
    console.error(`[VideoPreparation] Failed; stage=${stage}; code=${code}`);
    await finishJob(jobFile, {
      version: VERSION, ownerId, attemptId, status: "failed", updatedAt: Date.now(),
      message: stage === "inspect"
        ? "This video could not be read. Please choose the original video file and try again."
        : "The video could not be prepared for playback. Your upload is retained; please try again.",
    }).catch(() => console.warn("[VideoPreparation] Could not save failure state"));
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
    activeConversions--;
  }
}

/** Durable status lives in private object storage, shared across app instances. */
export async function prepareUploadedVideo(ticket: unknown, ownerId: string, retry: boolean) {
  const sourcePath = verifyTicket(ticket, ownerId);
  const { job: jobFile, output, mediaUrl } = filesFor(sourcePath);
  const saved = await readJob(jobFile);
  if (saved.job && saved.job.version === VERSION && saved.job.ownerId === ownerId) {
    if (saved.job.status === "ready") return { status: "ready", mediaUrl: saved.job.mediaUrl };
    if (saved.job.status === "processing" && Date.now() - saved.job.updatedAt < LEASE_MS) {
      return { status: "processing" };
    }
    if (saved.job.status === "failed" && !retry) {
      return { status: "failed", message: saved.job.message };
    }
  }
  if (activeConversions >= 1) return { status: "busy" };
  activeConversions++;
  let handedOff = false;
  const attemptId = randomUUID();
  try {
    const source = await new ObjectStorageService().getObjectEntityFile(sourcePath);
    const [metadata] = await source.getMetadata();
    const size = Number(metadata.size);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) {
      throw new VideoPreparationError(400, "Please choose a video between 1 byte and 250 MB.");
    }
    try {
      await writeJob(jobFile, {
        version: VERSION, ownerId, attemptId, status: "processing", updatedAt: Date.now(),
      }, saved.generation);
    } catch (error: any) {
      // Another instance claimed this same upload. Its durable status will be
      // available on the next poll; never run duplicate conversions.
      if (error?.code === 412) return { status: "processing" };
      throw error;
    }
    handedOff = true;
    void runPreparation(source, jobFile, output, mediaUrl, ownerId, attemptId);
    return { status: "processing" };
  } finally {
    if (!handedOff) activeConversions--;
  }
}
