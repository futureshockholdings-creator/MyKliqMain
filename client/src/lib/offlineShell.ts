/**
 * Keeps the files this page is actually using, so MyKliq can open with no
 * connection whichever service worker (web, iPhone, notifications) is active.
 */
const CACHE = "mykliq-offline-files";
const EXTRAS = [
  "/assets/startup-languages.js", "/assets/app-badge.js", "/assets/offline-worker.js",
  "/manifest.json", "/icons/icon-192x192.png", "/icons/icon-512x512.png",
];

let saving = false;

async function saveAppFiles() {
  if (saving || !navigator.onLine) return;
  saving = true;
  try {
    const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
    if (!entry) return;
    const entryPath = new URL(entry.src).pathname;
    const referenced = [
      ...Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]"), s => s.src),
      ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"],link[rel="modulepreload"]'), l => l.href),
      ...performance.getEntriesByType("resource").map(r => r.name),
    ];
    const paths = new Set([entryPath, ...EXTRAS]);
    for (const value of referenced) {
      const url = new URL(value, location.origin);
      if (url.origin === location.origin && /^\/assets\/.+\.(js|css)$/.test(url.pathname)) paths.add(url.pathname);
    }

    const cache = await caches.open(CACHE);
    let complete = true;
    for (const path of Array.from(paths)) {
      if (await cache.match(path, { ignoreVary: true })) continue;
      const response = await fetch(path);
      // A missing file can come back as the app's HTML page; never save that.
      if (response.ok && !response.headers.get("content-type")?.includes("text/html")) {
        await cache.put(path, response);
      } else complete = false;
    }

    const page = await fetch("/index.html", { cache: "no-store" });
    const html = page.ok ? await page.clone().text() : "";
    // Only keep a page that matches the files saved above.
    if (complete && html.includes(entryPath)) {
      const previous = await cache.match("/index.html");
      const changed = previous && !(await previous.text()).includes(entryPath);
      await cache.put("/index.html", page);
      if (changed) {
        for (const request of await cache.keys()) {
          const path = new URL(request.url).pathname;
          if (path.startsWith("/assets/") && !paths.has(path)) await cache.delete(request);
        }
      }
    }
  } catch {
    // Best effort; tried again next time.
  } finally {
    saving = false;
  }
}

export function keepAppAvailableOffline() {
  if (!import.meta.env.PROD || !("caches" in window)) return;
  setTimeout(() => void saveAppFiles(), 5000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void saveAppFiles();
  });
}
