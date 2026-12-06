import { useState, useRef, useEffect, useCallback } from "react";
import { Play, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface VideoThumbnailProps {
  src: string;
  className?: string;
  onClick?: () => void;
  posterUrl?: string;
}

export function VideoThumbnail({ src, className = "", onClick, posterUrl }: VideoThumbnailProps) {
  useUiLanguage();
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(posterUrl || null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const generateThumbnail = useCallback(() => {
    const video = document.createElement("video");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    video.crossOrigin = "anonymous";
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      video.removeEventListener("loadedmetadata", onLoadedData);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      video.removeAttribute("src");
      video.load();
    };

    const onLoadedData = () => {
      video.currentTime = Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(0.5, video.duration / 2) : 0.5;
    };

    const onSeeked = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 360;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
          if (dataUrl && dataUrl !== "data:,") {
            setThumbnailUrl(dataUrl);
            cleanup();
            return;
          }
        }
      } catch (e) {
        // CORS prevented canvas capture - fall through to fallback
      }
      cleanup();
    };

    const onError = () => {
      cleanup();
    };

    video.addEventListener("loadedmetadata", onLoadedData);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);

    timer = setTimeout(cleanup, 12000);
    video.src = src;
    video.load();
    return cleanup;
  }, [src]);

  useEffect(() => {
    setIsPlaying(false);
    setPlaybackError(null);
  }, [src]);

  useEffect(() => {
    setThumbnailUrl(posterUrl || null);
    if (posterUrl) {
      return;
    }
    return generateThumbnail();
  }, [generateThumbnail, posterUrl]);

  const handlePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (playbackError) video.load();
    setPlaybackError(null);
    setIsPlaying(true);
    // Keep play() in the actual tap handler, on an already-mounted element.
    // A delayed play on a newly mounted video can lose Safari's user gesture.
    void video.play().catch(error => {
      if (error.name === "AbortError" || error.name === "NotAllowedError") return;
      setPlaybackError("This video couldn’t be played. Please try again.");
    });
  };

  return (
    <div className={`relative w-full h-full bg-black ${className}`}>
      <video
        key={src}
        ref={videoRef}
        className="w-full h-full object-cover"
        controls={isPlaying}
        playsInline
        preload="none"
        src={src}
        poster={thumbnailUrl || undefined}
        onPlaying={() => setPlaybackError(null)}
        onError={() => {
          const code = videoRef.current?.error?.code;
          if (!code || code === 1) return;
          setPlaybackError(code === 3 || code === 4
            ? "This video couldn’t be played on this device. Try again, or upload an MP4 video encoded with H.264."
            : "The video connection was interrupted. Please try again.");
          setIsPlaying(true);
        }}
        onEnded={() => setIsPlaying(false)}
      />
      {!isPlaying && (
      <button
        type="button"
        className="absolute inset-0 w-full h-full cursor-pointer"
        aria-label={uiText("Play video")}
        onClick={onClick || handlePlay}
      >
      {thumbnailUrl ? (
        <img
          src={thumbnailUrl}
          alt={uiText("Video thumbnail")}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-gray-700 to-gray-900 flex items-center justify-center">
          <Video className="w-10 h-10 text-gray-400" />
        </div>
      )}
      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
        <div className="w-14 h-14 bg-white/90 rounded-full flex items-center justify-center shadow-lg">
          <Play className="w-7 h-7 text-black ml-0.5" />
        </div>
      </div>
      </button>
      )}
      {playbackError && (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/90 p-4 text-center text-white">
          <p className="text-sm">{uiText(playbackError)}</p>
          <Button type="button" variant="outline" className="bg-white text-black" onClick={handlePlay}>
            {uiText("Try again")}
          </Button>
        </div>
      )}
    </div>
  );
}
