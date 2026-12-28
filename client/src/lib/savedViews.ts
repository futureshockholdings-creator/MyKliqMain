/**
 * "Last seen" offline views. Successful reads of the listed screens are kept on
 * this device and are returned ONLY when the server cannot be reached, so an
 * online member never sees old data. Private messages are never listed here.
 */
import { offlineStore, savedViewStore, OFFLINE_OWNER_KEY } from "./offlineStore";
import { getUserIdFromToken } from "./tokenStorage";
import { savePhotos } from "./offlinePhotos";

const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const SLOW_NETWORK_MS = 8000;
const SAVED_PATHS = /^\/api\/(auth\/user|user\/theme|user\/profile|kliq-feed|posts|posts\/[^/]+\/comments|stories|friends|kliqs|kliqs\/joined|events|calendar\/notes|calendar\/accessible-kliqs|polls|filters|memes|moviecons|sports\/updates|scrapbook\/albums|scrapbook\/saves|kliq-koins\/wallet)$/;

interface SavedView { body: string; savedAt: number }

/** Paths the server has answered since this page opened. */
const answeredLive = new Set<string>();

const readOwner = () => {
  try { return localStorage.getItem(OFFLINE_OWNER_KEY); } catch { return null; }
};

/** The stable path (without cache-busting parameters), or null if not saved. */
export function savedViewPath(url: string): string | null {
  const parsed = new URL(url, window.location.origin);
  if (!SAVED_PATHS.test(parsed.pathname)) return null;
  // Lookups of one post or comment must reflect deletions, never a saved copy.
  if (parsed.searchParams.has("postId") || parsed.searchParams.has("commentId")) return null;
  ["t", "_", "ts"].forEach(name => parsed.searchParams.delete(name));
  return parsed.pathname + parsed.search;
}

const keyFor = (owner: string, path: string) => `view:${owner}:${path}`;

async function readSaved(path: string): Promise<SavedView | null> {
  const owner = readOwner();
  if (!owner) return null;
  // A different signed-in account must never see the previous one's copy.
  const tokenUser = getUserIdFromToken();
  if (tokenUser && String(tokenUser) !== owner) return null;
  try {
    const entry = await savedViewStore.getItem<SavedView>(keyFor(owner, path));
    return entry && Date.now() - entry.savedAt < MAX_AGE ? entry : null;
  } catch {
    return null;
  }
}

function serve(entry: SavedView): Response {
  offlineStore.showingSaved(entry.savedAt);
  return new Response(entry.body, { status: 200, headers: { "Content-Type": "application/json", "X-MyKliq-Saved": "1" } });
}

async function remember(path: string, response: Response, ownerAtStart: string | null, generation: number) {
  if (!response.headers.get("content-type")?.includes("application/json")) return;
  const body = await response.text();
  // Signed out (or wiped) while this was loading.
  if (generation !== offlineStore.generation) return;
  let owner = readOwner();
  if (path.startsWith("/api/auth/user")) {
    const id = JSON.parse(body)?.id;
    if (!id) return;
    if (owner && owner !== String(id)) {
      await offlineStore.clearAll();
      generation = offlineStore.generation;
    }
    owner = String(id);
    localStorage.setItem(OFFLINE_OWNER_KEY, owner);
  } else if (!owner || (ownerAtStart && owner !== ownerAtStart)) {
    return;
  }
  const key = keyFor(owner, path);
  await savedViewStore.setItem(key, { body, savedAt: Date.now() });
  if (generation !== offlineStore.generation) await savedViewStore.removeItem(key);
  else await savePhotos(path, body, generation);
}

export async function fetchWithSavedView(path: string, run: () => Promise<Response>): Promise<Response> {
  const saved = await readSaved(path);
  if (saved && navigator.onLine === false) return serve(saved);

  const ownerAtStart = readOwner();
  const generation = offlineStore.generation;
  const request = run().then(async response => {
    if (response.status === 401 && path.startsWith("/api/auth/user")) await offlineStore.clearAll();
    if (response.ok) {
      answeredLive.add(path);
      offlineStore.markOnline();
      void remember(path, response.clone(), ownerAtStart, generation).catch(() => {});
    }
    return response;
  });

  if (!saved) return request;
  // Slow or failing servers may only be covered before the first live answer.
  // After that, the screen already has newer data than a fallback should risk.
  const coverSlowServer = !answeredLive.has(path);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!coverSlowServer) return await request;
    // A very weak signal (in-flight Wi-Fi) should not leave the screen empty.
    const slow = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SLOW_NETWORK_MS); });
    const response = await Promise.race([request, slow]);
    if (!response) {
      // Swap the saved copy for live data as soon as it arrives.
      request.then(late => {
        if (late.ok) window.dispatchEvent(new Event("mykliq:live-data"));
      }).catch(() => {});
      return serve(saved);
    }
    return [502, 503, 504].includes(response.status) ? serve(saved) : response;
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    // No connection at all: the saved copy is the last answer we have.
    return serve(saved);
  } finally {
    clearTimeout(timer);
  }
}
