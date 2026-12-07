import type { QueryClient } from "@tanstack/react-query";
import type { ScrapbookAlbum, ScrapbookSave } from "@shared/schema";

const isScrapbookQuery = (query: { queryKey: readonly unknown[] }) =>
  typeof query.queryKey[0] === "string" &&
  query.queryKey[0].startsWith("/api/scrapbook/");

const isSavesQuery = (query: { queryKey: readonly unknown[] }) =>
  typeof query.queryKey[0] === "string" &&
  /^\/api\/scrapbook\/saves(?:\?|$)/.test(query.queryKey[0]);

// Query keys contain the entire URL, so prefix-key invalidation of "/saves"
// alone misses lists such as "/saves?albumId=...".
export async function applyScrapbookChange(
  client: QueryClient, method: string, url: string, saved: any,
): Promise<void> {
  const path = new URL(url, "https://cache.invalid").pathname;
  if (!["POST", "PATCH", "DELETE"].includes(method.toUpperCase()) ||
      !path.startsWith("/api/scrapbook/") ||
      path === "/api/scrapbook/check-saved") return;

  await client.cancelQueries({ predicate: isScrapbookQuery }, { revert: false });

  const albumMatch = path.match(/^\/api\/scrapbook\/albums\/([^/]+)$/);
  if (method === "POST" && path === "/api/scrapbook/albums" && saved?.id) {
    client.setQueryData<(ScrapbookAlbum & { saveCount: number })[]>(
      ["/api/scrapbook/albums"],
      // Saving from a post can create the first album before Reflect has ever
      // loaded this query. Seed that cache too, not only an existing list.
      previous => [
        { ...saved, saveCount: 0 },
        ...(previous ?? []).filter(album => album.id !== saved.id),
      ],
    );
  } else if (method === "PATCH" && albumMatch && saved?.id) {
    client.setQueryData<ScrapbookAlbum[]>(["/api/scrapbook/albums"], previous =>
      previous?.map(album => album.id === saved.id ? { ...album, ...saved } : album),
    );
  } else if (method === "DELETE" && albumMatch) {
    const albumId = decodeURIComponent(albumMatch[1]);
    client.setQueryData<ScrapbookAlbum[]>(["/api/scrapbook/albums"], previous =>
      previous?.filter(album => album.id !== albumId),
    );
  } else if (method === "PATCH" && /^\/api\/scrapbook\/save\/[^/]+\/note$/.test(path) && saved?.id) {
    client.setQueriesData<ScrapbookSave[]>({ predicate: isSavesQuery }, previous =>
      previous?.map(save => save.id === saved.id ? { ...save, ...saved } : save),
    );
  }

  // Reconcile counts and saved items with fresh server data without holding
  // the success toast or dialog open for another network round trip.
  void client.invalidateQueries({ predicate: isScrapbookQuery, refetchType: "active" })
    .catch(() => console.warn("[Scrapbook] Change saved; refresh unavailable"));
}
