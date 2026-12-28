/**
 * Keeps recent photos from kliq screens for offline viewing. Only addresses
 * found in these responses are saved, so private message photos never are.
 */
import { offlineStore } from "./offlineStore";
import { resolveAssetUrl } from "./apiConfig";

const CACHE = "mykliq-offline-images";
const SOURCES = /^\/api\/(auth\/user|kliq-feed|friends|events|kliqs|stories)\b/;
const PHOTO = /^(https:\/\/api\.mykliq\.app)?\/(objects|public-objects)\//;
const PER_RESPONSE = 30;
const MAX_PHOTOS = 200;
const MAX_BYTES = 3 * 1024 * 1024;

const skipped = new Set<string>();
let queue: Promise<void> = Promise.resolve();

function findPhotos(value: unknown, found: Set<string>) {
  if (found.size >= PER_RESPONSE) return;
  if (typeof value === "string") {
    if (PHOTO.test(value)) found.add(new URL(resolveAssetUrl(value)!, location.origin).href);
  } else if (value && typeof value === "object") {
    Object.values(value).forEach(child => findPhotos(child, found));
  }
}

export function savePhotos(path: string, body: string, generation: number): Promise<void> {
  if (!SOURCES.test(path) || !("caches" in window)) return Promise.resolve();
  const found = new Set<string>();
  findPhotos(JSON.parse(body), found);
  // One at a time, so saving never competes with the screen for requests.
  queue = queue.then(async () => {
    const cache = await caches.open(CACHE);
    for (const url of Array.from(found)) {
      if (generation !== offlineStore.generation || !navigator.onLine) break;
      if (skipped.has(url) || await cache.match(url, { ignoreVary: true })) continue;
      try {
        const response = await fetch(url, { credentials: "include" });
        const type = response.headers.get("content-type") ?? "";
        const size = Number(response.headers.get("content-length") ?? 0);
        if (!response.ok || !type.startsWith("image/") || size > MAX_BYTES) {
          skipped.add(url);
          await response.body?.cancel();
          continue;
        }
        await cache.put(url, response);
        if (generation !== offlineStore.generation) await caches.delete(CACHE);
      } catch {
        skipped.add(url);
      }
    }
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PHOTOS)).map(k => cache.delete(k)));
  }).catch(() => {});
  return queue;
}
