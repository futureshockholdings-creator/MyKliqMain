import type { RequestHandler } from 'express';
import { facebookEmbedTarget, isFacebookShareUrl, parseFacebookUrl,
  type FacebookEmbedTarget } from '../shared/facebook';

const cache = new Map<string, { target: FacebookEmbedTarget | null; expires: number }>();
const pending = new Map<string, Promise<FacebookEmbedTarget | null>>();

function canonicalFromHtml(html: string): FacebookEmbedTarget | null {
  // Read public canonical URLs only. No remote HTML is rendered or returned.
  for (const tag of html.match(/<(?:meta|link)\b[^>]*>/gi) || []) {
    const attrs: Record<string, string> = {};
    for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)) {
      attrs[match[1].toLowerCase()] = match[3];
    }
    const value = attrs.property?.toLowerCase() === 'og:url' ? attrs.content :
      attrs.rel?.toLowerCase() === 'canonical' ? attrs.href : null;
    if (value) {
      const target = facebookEmbedTarget(value.replace(/&amp;/g, '&'));
      if (target) return target;
    }
  }
  return null;
}

function preserveShareVideoKind(input: string, target: FacebookEmbedTarget | null): FacebookEmbedTarget | null {
  if (!target) return null;
  const isShareReel = /\/share\/r\//i.test(input);
  const isShareVideo = /\/share\/v\//i.test(input) || /(?:^|\/\/)(?:www\.)?fb\.watch\//i.test(input);
  if (!isShareReel && !isShareVideo) return target;

  if (target.kind === 'post') {
    try {
      const parsed = new URL(target.url);
      const storyId = parsed.searchParams.get('story_fbid');
      if (/^\/(?:story|permalink)\.php$/i.test(parsed.pathname) && storyId && /^\d+$/.test(storyId)) {
        return isShareReel
          ? { url: `https://www.facebook.com/reel/${storyId}/`, kind: 'video', portrait: true }
          : { url: `https://www.facebook.com/watch/?v=${storyId}`, kind: 'video', portrait: false };
      }
    } catch {
      // Fall through with original URL
    }
    return { url: target.url, kind: 'video', portrait: isShareReel || target.portrait };
  }
  return isShareReel ? { ...target, portrait: true } : target;
}

async function resolveShareOnce(
  input: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<{ target: FacebookEmbedTarget | null; hops: number; lastStatus: number | null; lastPath: string }> {
  let current = parseFacebookUrl(input)!;
  let lastStatus: number | null = null;
  for (let hop = 0; hop < 5; hop++) {
    const direct = facebookEmbedTarget(current.href);
    if (direct) {
      return { target: preserveShareVideoKind(input, direct), hops: hop, lastStatus, lastPath: current.pathname };
    }
    // Login redirects sometimes contain the public permalink. Extract it
    // without logging in; the official plugin still enforces visibility.
    if (current.pathname.startsWith('/login')) {
      const fromNext = facebookEmbedTarget(current.searchParams.get('next') || '');
      return { target: preserveShareVideoKind(input, fromNext), hops: hop, lastStatus, lastPath: current.pathname };
    }
    const response = await fetch(current.href, {
      redirect: 'manual', signal, headers,
    });
    lastStatus = response.status;
    const location = response.headers.get('location');
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      await response.body?.cancel();
      const next = parseFacebookUrl(new URL(location, current).href);
      if (!next) return { target: null, hops: hop + 1, lastStatus, lastPath: current.pathname };
      current = next;
      continue;
    }
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      await response.body?.cancel();
      return { target: null, hops: hop + 1, lastStatus, lastPath: current.pathname };
    }
    const reader = response.body?.getReader();
    if (!reader) return { target: null, hops: hop + 1, lastStatus, lastPath: current.pathname };
    const decoder = new TextDecoder();
    let html = '';
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 131072) {
        await reader.cancel();
        return { target: preserveShareVideoKind(input, canonicalFromHtml(html)), hops: hop + 1, lastStatus, lastPath: current.pathname };
      }
      html += decoder.decode(value, { stream: true });
    }
    return {
      target: preserveShareVideoKind(input, canonicalFromHtml(html + decoder.decode())),
      hops: hop + 1,
      lastStatus,
      lastPath: current.pathname,
    };
  }
  return {
    target: preserveShareVideoKind(input, facebookEmbedTarget(current.href)),
    hops: 5,
    lastStatus,
    lastPath: current.pathname,
  };
}

async function resolveShare(input: string): Promise<FacebookEmbedTarget | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    // Primary strategy: minimal Accept header (Facebook cleanly returns 302 for /share/r/ links).
    const primary = await resolveShareOnce(input, { Accept: 'text/html' }, controller.signal);
    if (primary.target) {
      console.log(`[FacebookEmbed] resolved=true strategy=primary hops=${primary.hops} status=${primary.lastStatus} kind=${primary.target.kind} portrait=${primary.target.portrait} path=${new URL(primary.target.url).pathname}`);
      return primary.target;
    }
    // Fallback strategy: standard browser User-Agent + Accept-Language in case Meta edge diverts bare fetch.
    const fallback = await resolveShareOnce(
      input,
      {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      },
      controller.signal,
    );
    console.log(
      `[FacebookEmbed] resolved=${Boolean(fallback.target)} strategy=fallback primaryStatus=${primary.lastStatus} primaryPath=${primary.lastPath} fallbackStatus=${fallback.lastStatus} fallbackPath=${fallback.lastPath}` +
      (fallback.target ? ` kind=${fallback.target.kind} portrait=${fallback.target.portrait} path=${new URL(fallback.target.url).pathname}` : ''),
    );
    return fallback.target;
  } finally {
    clearTimeout(timer);
  }
}

export const resolveFacebookEmbed: RequestHandler = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const input = req.body?.url;
  if (typeof input !== 'string' || input.length > 2048 || !isFacebookShareUrl(input)) {
    res.status(400).json({ message: 'A Facebook share link is required.' });
    return;
  }
  const key = parseFacebookUrl(input)!;
  key.search = '';
  key.hash = '';
  const cached = cache.get(key.href);
  if (cached && cached.expires > Date.now()) {
    res.json({ target: cached.target });
    return;
  }
  let work = pending.get(key.href);
  if (!work) {
    if (pending.size >= 20) {
      res.status(503).json({ message: 'Please try again shortly.' });
      return;
    }
    work = resolveShare(input).catch(() => null).then(target => {
      if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
      cache.set(key.href, { target, expires: Date.now() + (target ? 3600000 : 60000) });
      return target;
    }).finally(() => pending.delete(key.href));
    pending.set(key.href, work);
  }
  res.json({ target: await work });
};
