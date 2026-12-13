---
name: Global fetch credentials scope
description: Never force credentials: "include" on third-party origins in setupApi.ts; it breaks Android Firebase FCM with CORS Failed to fetch.
---

The global `window.fetch` wrapper must only rewrite `/api/` paths and attach `credentials: "include"` for MyKliq's own origins (relative paths, `window.location.origin`, and `API_BASE`). All third-party URLs and third-party `Request` objects must pass through untouched.

**Why:** Google's Firebase Installations and FCM Registrations endpoints do not return `Access-Control-Allow-Credentials: true`, so forcing `credentials: "include"` globally caused Chrome/Android `getToken()` to fail with `TypeError: Failed to fetch` while iOS Web Push (which bypasses Firebase) continued working.

**How to apply:** Keep credential attachment scoped strictly to MyKliq origins in `setupApi.ts`, and when registering `/firebase-messaging-sw.js` on Android, verify `registration.active?.scriptURL.includes('firebase-messaging-sw.js')` rather than any active service worker.
