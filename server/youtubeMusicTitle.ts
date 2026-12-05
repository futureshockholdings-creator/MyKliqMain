/** Only fetch YouTube's fixed public metadata endpoint, never a supplied host. */
export async function resolveYouTubeMusicTitle(url: string, savedTitle: string): Promise<string> {
  // Keep titles deliberately customized by the member.
  const title = savedTitle.trim();
  if (title && !/^YouTube Track(?: \d+)?$/i.test(title)) return title;

  let videoId: string | null = null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === "youtu.be") {
      videoId = parsed.pathname.slice(1);
    } else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
      videoId = parsed.searchParams.get("v") ||
        parsed.pathname.match(/^\/(?:embed|shorts|v)\/([^/]+)\/?$/)?.[1] || null;
    }
  } catch {
    return title || "YouTube Track";
  }
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return title || "YouTube Track";

  try {
    const canonical = `https://www.youtube.com/watch?v=${videoId}`;
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`, {
      signal: AbortSignal.timeout(4000),
      redirect: "error",
    });
    if (!response.ok) return title || "YouTube Track";
    const data = await response.json();
    if (typeof data.title === "string" && data.title.trim()) return data.title.trim().slice(0, 500);
  } catch {
    // Metadata being unavailable must not prevent saving a playable playlist.
  }
  return title || "YouTube Track";
}
