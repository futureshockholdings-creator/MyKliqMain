import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Loader2, Volume2, VolumeX, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { buildApiUrl } from "@/lib/apiConfig";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface LiveHlsPlayerProps {
  actionId: string;
  authorName: string;
  streamReadySignal?: number;
  onStreamEnded?: () => void;
  className?: string;
}

interface PlaybackTokenResponse {
  active: boolean;
  ready: boolean;
  status: "live" | "ended";
  playlistUrl: string;
}

export function LiveHlsPlayer({
  actionId,
  authorName,
  streamReadySignal = 0,
  onStreamEnded,
  className = "",
}: LiveHlsPlayerProps) {
  useUiLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [phase, setPhase] = useState<"starting" | "playing" | "ended" | "error">("starting");
  const [playlistUrl, setPlaylistUrl] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Poll playback-token until the stream has at least 2 HLS segments ready
  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;

    const checkPlayback = async () => {
      try {
        const res = (await apiRequest(
          "GET",
          `/api/actions/${encodeURIComponent(actionId)}/live/playback-token`
        )) as PlaybackTokenResponse;

        if (cancelled) return;

        if (res.status === "ended") {
          setPhase("ended");
          onStreamEnded?.();
          return;
        }

        if (res.active && res.ready && res.playlistUrl) {
          setPlaylistUrl(buildApiUrl(res.playlistUrl));
          setPhase("playing");
          return;
        }

        setPhase("starting");
        pollTimer = setTimeout(checkPlayback, 2000);
      } catch (err) {
        if (cancelled) return;
        console.warn("[LiveHlsPlayer] Failed to check playback readiness:", err);
        pollTimer = setTimeout(checkPlayback, 3000);
      }
    };

    if (phase !== "playing") {
      void checkPlayback();
    }

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [actionId, streamReadySignal, phase]);

  // Attach HLS player once playlistUrl is ready
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playlistUrl || phase !== "playing") return;

    setErrorMessage(null);

    const attemptAutoplay = async () => {
      try {
        video.muted = false;
        setIsMuted(false);
        await video.play();
      } catch {
        // Mobile browsers often block unmuted autoplay; fall back to muted autoplay with tap-to-unmute
        try {
          video.muted = true;
          setIsMuted(true);
          await video.play();
        } catch {
          // User can still tap native play control
        }
      }
    };

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 6,
        maxBufferLength: 12,
        backBufferLength: 10,
      });
      hlsRef.current = hls;

      let fatalNetworkRetries = 0;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        void attemptAutoplay();
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          fatalNetworkRetries += 1;
          if (data.response?.code === 404) {
            setPhase("ended");
            onStreamEnded?.();
            return;
          }
          if (fatalNetworkRetries <= 5) {
            hls.startLoad();
            return;
          }
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }
        setErrorMessage(uiText("Connection to live stream was interrupted."));
        setPhase("error");
      });

      hls.loadSource(playlistUrl);
      hls.attachMedia(video);

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    // Native HLS (iOS Safari / iOS PWA / macOS Safari)
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = playlistUrl;
      const handleLoadedMetadata = () => {
        void attemptAutoplay();
      };
      const handleError = () => {
        setErrorMessage(uiText("Unable to play live stream on this device."));
        setPhase("error");
      };
      video.addEventListener("loadedmetadata", handleLoadedMetadata);
      video.addEventListener("error", handleError);
      video.load();

      return () => {
        video.removeEventListener("loadedmetadata", handleLoadedMetadata);
        video.removeEventListener("error", handleError);
        video.removeAttribute("src");
        video.load();
      };
    }

    setErrorMessage(uiText("Live video playback is not supported in this browser."));
    setPhase("error");
  }, [playlistUrl, phase]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted && video.paused) {
      void video.play().catch(() => {});
    }
  };

  return (
    <div className={`relative w-full h-full bg-black flex items-center justify-center ${className}`}>
      {phase === "starting" && (
        <div className="text-center p-4">
          <Loader2 className="w-10 h-10 text-red-500 mx-auto mb-2 animate-spin" />
          <p className="text-white font-medium">{uiText("Starting stream...")}</p>
          <p className="text-gray-400 text-xs mt-1">
            {uiText("Connecting to {{authorName}}'s live video", { authorName })}
          </p>
        </div>
      )}

      {phase === "ended" && (
        <div className="text-center p-4">
          <Video className="w-10 h-10 text-gray-400 mx-auto mb-2" />
          <p className="text-white font-medium">{uiText("Live stream ended")}</p>
          <p className="text-gray-400 text-xs mt-1">{uiText("Replay will appear shortly.")}</p>
        </div>
      )}

      {phase === "error" && (
        <div className="text-center p-4 space-y-2">
          <Video className="w-10 h-10 text-red-400 mx-auto" />
          <p className="text-white text-sm">{errorMessage || uiText("Stream interrupted")}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="bg-white/10 text-white border-white/30 hover:bg-white/20"
            onClick={() => {
              setPlaylistUrl(null);
              setPhase("starting");
            }}
          >
            {uiText("Reconnect")}
          </Button>
        </div>
      )}

      <video
        ref={videoRef}
        playsInline
        controls
        className={phase === "playing" ? "w-full h-full object-contain bg-black" : "hidden"}
        data-testid="live-hls-video"
      />

      {phase === "playing" && isMuted && (
        <Button
          type="button"
          size="sm"
          onClick={toggleMute}
          className="absolute top-2 left-2 bg-black/75 hover:bg-black text-white text-xs h-7 px-2.5 flex items-center gap-1"
          data-testid="button-unmute-live"
        >
          <VolumeX className="w-3.5 h-3.5" />
          {uiText("Tap for sound")}
        </Button>
      )}
      {phase === "playing" && !isMuted && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={toggleMute}
          className="absolute top-2 left-2 bg-black/50 hover:bg-black/75 text-white h-7 w-7"
          aria-label={uiText("Mute")}
        >
          <Volume2 className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  );
}
