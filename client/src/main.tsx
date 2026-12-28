import "./setupApi"; // 👈 must be first
import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { withDeadline } from "./lib/withDeadline";
import { analytics } from "@heycatch/sdk";
import { isHeyCatchOptedOut } from "./lib/heycatch";

analytics.init({
  projectKey: "hck_pk_cOMTQ2liyK1Tdf8mWCU5iqta-TH7efxr",
  install: { framework: "vite-react", frameworkVersion: "18", agent: "replit" },
  tracingHosts: ["api.mykliq.app"],
  // Private social app: never send on-screen text (posts, messages, names).
  maskAllText: true,
  collectIp: false,
  maskAllElementAttributes: true,
  optOutCapturingByDefault: isHeyCatchOptedOut(),
});

// ── Version-keyed cache bust ──────────────────────────────────────────────
// Bump CACHE_VERSION whenever a fix that requires clearing stale IndexedDB
// data is deployed. On first load after a version change, both the
// enterprise_cache and offline_data IndexedDB stores are wiped before React
// renders — so no stale data can ever be served by the SWR fallback.
const CACHE_VERSION = "v4-credential-privacy";
const CACHE_VERSION_KEY = "mykliq_cache_version";

async function bustCacheIfNeeded() {
  // In privacy-restricted browsers there is no reliable version marker.
  // Still clear the two known caches; never silently skip the privacy cleanup.
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(CACHE_VERSION_KEY);
  } catch {
    // Storage restrictions do not establish that cleanup already succeeded.
  }
  if (stored !== CACHE_VERSION) {
      // Dynamically import to avoid bloating the critical path normally
      const localforage = (await import("localforage")).default;
      // Clear enterprise disk cache (MyKliq / enterprise_cache)
      const enterpriseCache = localforage.createInstance({ name: "MyKliq", storeName: "enterprise_cache" });
      await enterpriseCache.clear();
      // Clear offline store (MyKliq_Offline / offline_data)
      const offlineCache = localforage.createInstance({ name: "MyKliq_Offline", storeName: "offline_data" });
      await offlineCache.clear();
      try {
        localStorage.setItem(CACHE_VERSION_KEY, CACHE_VERSION);
      } catch {
        // Cleanup succeeded; a blocked marker only means repeating next launch.
      }
      console.log(`[CacheBust] Cleared all IndexedDB caches — updated to ${CACHE_VERSION}`);
  }
}

// Register Service Worker for PWA
import { registerServiceWorker } from "./utils/registerServiceWorker";
import { keepAppAvailableOffline } from "./lib/offlineShell";
registerServiceWorker();
keepAppAvailableOffline();

// NOTE: Google Analytics is NOT initialized here for GDPR compliance
// It will only be initialized for authenticated users in App.tsx
// after verifying they accepted Terms & Privacy during sign-up (termsAcceptedAt)

if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.documentElement.classList.add('touch-device');
  document.addEventListener('touchend', (e) => {
    const target = e.target as HTMLElement;
    const button = target.closest('button, [role="button"], a');
    if (button && button instanceof HTMLElement) {
      setTimeout(() => {
        button.blur();
      }, 100);
    }
  }, { passive: true });
}

// Do not initialize private app caches until mandatory cleanup has succeeded.
// A blocked IndexedDB request must expose recovery, never hang or fail open.
let cleanup: Promise<void> | undefined;
let starting = false;
let rendered = false;

async function startApp() {
  if (starting || rendered) return;
  starting = true;
  let loadingBundle = false;
  try {
    cleanup ??= bustCacheIfNeeded().catch(error => {
      cleanup = undefined; // Failed operations may be retried explicitly.
      throw error;
    });
    await withDeadline(cleanup, 8000, "Startup cache cleanup timed out.");
    loadingBundle = true;
    const { default: App } = await withDeadline(
      import("./App"), 30000, "Application files took too long to load.",
    );
    createRoot(document.getElementById("root")!).render(<App />);
    rendered = true;
  } catch {
    window.dispatchEvent(new CustomEvent("mykliq:startup-failed", {
      detail: { recoverBundle: loadingBundle },
    }));
  } finally {
    starting = false;
  }
}

window.addEventListener("mykliq:startup-retry", event => {
  if (rendered) return; // React owns session retry after mounting.
  event.preventDefault();
  void startApp();
});
void startApp();
