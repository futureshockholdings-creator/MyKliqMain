
// Use the same dynamic base URL logic as apiConfig.ts so that:
//   - On mykliq.app (production)  → https://api.mykliq.app
//   - On Replit / dev             → '' (same origin, no rewrite)
//
// The old hardcoded Replit dev-tunnel URL caused every /api/ request to land
// on a specific Replit preview origin that had its own service worker with a
// stale cached [] response for /api/nearby-activities. Bumping the app SW
// never affected that foreign origin, so the cache was permanent.
import { getApiBaseUrl } from './lib/apiConfig';
import { fetchWithSavedView, savedViewPath } from './lib/savedViews';

const API_BASE = getApiBaseUrl();

const originalFetch = window.fetch;

function isMyKliqUrl(url: string): boolean {
  if (url.startsWith("/")) return true;
  try {
    const targetOrigin = new URL(url).origin;
    if (targetOrigin === window.location.origin) return true;
    if (API_BASE) {
      const apiOrigin = new URL(API_BASE).origin;
      if (targetOrigin === apiOrigin) return true;
    }
  } catch {
    return false;
  }
  return false;
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  // Pass Request objects for third-party origins straight through untouched
  if (input instanceof Request) {
    if (!isMyKliqUrl(input.url)) {
      return originalFetch(input, init);
    }
    const nextInit: RequestInit = { ...init, credentials: "include" };
    return originalFetch(input, nextInit);
  }

  let url = typeof input === "string" ? input : input.href;

  if (url.startsWith("/api/")) {
    url = `${API_BASE}${url}`;
  }

  // Only attach cookies/credentials to MyKliq's own origins.
  // Third-party APIs (like Google Firebase FCM/Installations) reject
  // credentialed CORS requests with TypeError: Failed to fetch.
  if (!isMyKliqUrl(url)) {
    return originalFetch(input, init);
  }

  const nextInit: RequestInit = { ...init, credentials: "include" };
  console.log("📡 Fetching:", url);
  const viewPath = (init?.method ?? "GET").toUpperCase() === "GET" ? savedViewPath(url) : null;
  if (viewPath) return fetchWithSavedView(viewPath, () => originalFetch(url, nextInit));
  return originalFetch(url, nextInit);
};

console.log("✅ Global API base set to:", API_BASE || "(same origin)");
