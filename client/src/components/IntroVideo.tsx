import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Play, Volume2, VolumeX } from "lucide-react";
import { buildApiUrl } from "@/lib/apiConfig";
import { markIntroSeen, shouldPlayIntro } from "@/lib/introVideo";
import { getActiveStartupSplash } from "@/lib/startupSplash";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

const LOAD_TIMEOUT_MS = 8000;
// The "Claim Your Spot" end card is drawn into the video from this point.
const END_CARD_SECONDS = 38;
const BUTTON_CLASS = "flex min-h-11 items-center gap-2 rounded-full bg-black/70 px-4 text-sm font-semibold text-white border border-white/30";

/** Full-screen first-visit video shown over the signed-out landing page. */
export function IntroVideo() {
  useUiLanguage();
  const [open, setOpen] = useState(shouldPlayIntro);
  const [splashDone, setSplashDone] = useState(() => !getActiveStartupSplash());
  const [muted, setMuted] = useState(true);
  const [needsTap, setNeedsTap] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [onEndCard, setOnEndCard] = useState(false);
  const [ended, setEnded] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Do not start the video while it is still hidden behind the startup splash.
  useEffect(() => {
    if (!open || splashDone) return;
    const timer = window.setInterval(() => {
      if (!getActiveStartupSplash()) setSplashDone(true);
    }, 100);
    return () => window.clearInterval(timer);
  }, [open, splashDone]);

  useEffect(() => {
    const video = videoRef.current;
    if (!open || !splashDone || !video) return;
    video.muted = true;
    video.play().catch((error: unknown) => {
      // For example iPhone Low Power Mode, which blocks even muted autoplay.
      if ((error as { name?: string })?.name === "NotAllowedError") setNeedsTap(true);
    });
  }, [open, splashDone]);

  // A slow or broken video must never keep a visitor from the landing page.
  useEffect(() => {
    if (!open || !splashDone || playing || needsTap) return;
    const timer = window.setTimeout(() => setOpen(false), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [open, splashDone, playing, needsTap]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  if (!open) return null;

  const skip = () => {
    markIntroSeen();
    setOpen(false);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={uiText("Welcome video")}
      className="fixed inset-0 z-[2147482000] bg-black"
    >
      <video
        ref={videoRef}
        src={buildApiUrl("/api/intro-video?v=1")}
        className="h-full w-full object-contain"
        muted={muted}
        playsInline
        preload="auto"
        onPlaying={() => {
          markIntroSeen();
          setNeedsTap(false);
          setPlaying(true);
        }}
        onTimeUpdate={(event) => setOnEndCard(event.currentTarget.currentTime >= END_CARD_SECONDS)}
        // Hold the last frame so there is time to tap the end card.
        onEnded={() => setEnded(true)}
        onError={() => setOpen(false)}
        data-testid="intro-video"
      />
      {onEndCard && (
        <button
          type="button"
          className="absolute inset-0 cursor-pointer"
          aria-label={uiText("Claim Your Spot")}
          onClick={() => { window.location.href = "/signup"; }}
          data-testid="button-intro-claim"
        />
      )}
      {needsTap && (
        <button
          type="button"
          className={`${BUTTON_CLASS} absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2`}
          onClick={() => { videoRef.current?.play().catch(() => setOpen(false)); }}
        >
          <Play className="h-5 w-5" />
          {uiText("Play video")}
        </button>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between [&>button]:pointer-events-auto p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <button
          type="button"
          className={BUTTON_CLASS}
          onClick={() => {
            const next = !muted;
            if (videoRef.current) videoRef.current.muted = next;
            setMuted(next);
          }}
          data-testid="button-intro-sound"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          {muted ? uiText("Turn sound on") : uiText("Turn sound off")}
        </button>
        <button type="button" className={BUTTON_CLASS} onClick={skip} data-testid="button-intro-skip">
          {ended ? uiText("Close") : uiText("Skip")}
        </button>
      </div>
    </div>,
    document.body,
  );
}
