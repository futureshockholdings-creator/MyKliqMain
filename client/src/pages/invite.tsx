import { useEffect, useState } from "react";
import { useRoute, useLocation } from "wouter";
import { Check, Copy, ArrowRight } from "lucide-react";
import { detectDevice } from "@/lib/deviceDetection";
import { buildApiUrl } from "@/lib/apiConfig";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface InvitePreviewData {
  valid: boolean;
  status: "active" | "closed" | "full" | "not_found" | "invalid" | "error";
  firstName?: string;
  kliqName?: string;
  inviteCode?: string;
  kliqClosed?: boolean;
  isFull?: boolean;
}

const GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=com.mykliq";

export default function InvitePage() {
  useUiLanguage();
  const [, params] = useRoute("/invite/:code");
  const [, navigate] = useLocation();
  const rawCode = params?.code ? decodeURIComponent(params.code).trim() : "";

  const [preview, setPreview] = useState<InvitePreviewData | null>(null);
  const [copied, setCopied] = useState(false);

  const device = detectDevice();
  const isAndroid = device.isAndroid;

  useEffect(() => {
    if (!rawCode) return;
    let cancelled = false;
    fetch(buildApiUrl(`/api/invite-preview/${encodeURIComponent(rawCode)}`))
      .then((res) => res.json())
      .then((data: InvitePreviewData) => {
        if (!cancelled) setPreview(data);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [rawCode]);

  const displayCode = preview?.inviteCode || rawCode;
  const senderFirstName = preview?.firstName;

  const handleCopyCode = async () => {
    if (!displayCode) return;
    try {
      await navigator.clipboard.writeText(displayCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure on restricted browsers
    }
  };

  const handleOpenInvite = () => {
    if (isAndroid) {
      window.location.href = GOOGLE_PLAY_URL;
      return;
    }
    const target = displayCode
      ? `/signup?inviteCode=${encodeURIComponent(displayCode)}`
      : "/signup";
    navigate(target);
  };

  return (
    <div
      className="min-h-[100dvh] w-full flex items-center justify-center px-5 py-10 text-white"
      style={{
        background:
          "radial-gradient(circle at 50% 42%, rgba(232, 121, 249, 0.36) 0%, rgba(126, 34, 206, 0.22) 38%, #09050f 78%)",
      }}
    >
      <main className="w-full max-w-sm flex flex-col items-center text-center">
        <h1
          className="text-5xl font-black leading-[0.94] tracking-tight text-white mb-7 select-none"
          style={{
            textShadow:
              "0 0 22px rgba(244, 114, 182, 0.95), 0 0 44px rgba(192, 132, 252, 0.65)",
          }}
        >
          {uiText("YOU'RE")}
          <br />
          {uiText("INVITED")}
        </h1>

        {/* Glowing pearl notched VIP ticket */}
        <div
          className="relative w-64 px-5 py-6 rounded-2xl text-[#3b3552] transition-transform duration-300 rotate-[3deg] hover:rotate-0 hover:scale-[1.02]"
          style={{
            background:
              "linear-gradient(135deg, #dff4ff 0%, #f5f3ff 38%, #fce7f3 72%, #dff6ff 100%)",
            boxShadow:
              "0 0 36px rgba(236, 72, 153, 0.78), 0 0 72px rgba(168, 85, 247, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.95)",
          }}
        >
          {/* Top & bottom center ticket notches */}
          <span
            aria-hidden="true"
            className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-12 h-5 rounded-b-full bg-[#1a0c28]"
            style={{ boxShadow: "inset 0 -2px 8px rgba(236, 72, 153, 0.5)" }}
          />
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-12 h-5 rounded-t-full bg-[#1a0c28]"
            style={{ boxShadow: "inset 0 2px 8px rgba(236, 72, 153, 0.5)" }}
          />

          <div className="text-[11px] font-extrabold tracking-[0.16em] text-[#5b5375] mt-1">
            {uiText("INVITE ONLY")}
          </div>

          <div
            className="my-3 rounded-xl border border-[#6b6385]/25 px-3 py-5 relative"
            style={{
              background:
                "linear-gradient(160deg, rgba(255,255,255,0.72), rgba(243,232,255,0.35))",
            }}
          >
            <span
              aria-hidden="true"
              className="absolute top-3 right-7 text-base text-white"
              style={{
                textShadow: "0 0 10px #ffffff, 0 0 16px #f472b6",
              }}
            >
              ✦
            </span>

            <div
              className="text-4xl font-black tracking-tight bg-gradient-to-b from-gray-400 to-gray-700 bg-clip-text text-transparent inline-block"
            >
              MyKliq
            </div>

            {senderFirstName && (
              <div className="mt-2 text-xs font-extrabold uppercase tracking-wider text-purple-800">
                {uiText("From {{name}}", { name: senderFirstName })}
              </div>
            )}

            {displayCode && (
              <button
                type="button"
                onClick={handleCopyCode}
                className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1f1635] hover:bg-[#2d204d] text-[#fde047] font-mono text-xs font-extrabold tracking-wider transition-colors"
                data-testid="button-copy-vip-code"
              >
                <span>{displayCode}</span>
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-green-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          <div className="text-[11px] font-extrabold tracking-[0.16em] text-[#5b5375] mb-1">
            {uiText("ADMIT ONE")}
          </div>
        </div>

        {/* Status warning if closed, full, or not found */}
        {preview?.status === "closed" && (
          <div className="mt-5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-amber-400/15 border border-amber-300/45 text-amber-200">
            {uiText("This Kliq is currently closed to new members.")}
          </div>
        )}
        {preview?.status === "full" && (
          <div className="mt-5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-amber-400/15 border border-amber-300/45 text-amber-200">
            {uiText("This Kliq has reached its 28-member limit.")}
          </div>
        )}
        {preview?.status === "not_found" && (
          <div className="mt-5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-amber-400/15 border border-amber-300/45 text-amber-200">
            {uiText("This invite code could not be found, but you can still explore MyKliq.")}
          </div>
        )}

        {/* Primary CTA */}
        <button
          type="button"
          onClick={handleOpenInvite}
          className="mt-7 w-full max-w-[280px] inline-flex items-center justify-center gap-2 py-3.5 px-6 rounded-full font-black text-base text-[#1c1000] transition-transform active:scale-[0.98]"
          style={{
            background: "linear-gradient(90deg, #fde047, #f59e0b)",
            boxShadow: "0 10px 28px rgba(245, 158, 11, 0.42)",
          }}
          data-testid="button-open-vip-invite"
        >
          <span>
            {isAndroid
              ? uiText("Get MyKliq on Google Play")
              : uiText("Tap to Open Invite")}
          </span>
          <ArrowRight className="w-4 h-4" />
        </button>

        <p className="mt-3 text-xs text-purple-200">
          {isAndroid
            ? uiText("Copy your invite code above before opening Google Play")
            : uiText("Your invite code will be applied automatically")}
        </p>

        <button
          type="button"
          onClick={() => navigate("/login")}
          className="mt-5 text-xs font-medium text-pink-300 underline hover:text-pink-200"
          data-testid="link-invite-login"
        >
          {uiText("Already have MyKliq? Log in")}
        </button>
      </main>
    </div>
  );
}
