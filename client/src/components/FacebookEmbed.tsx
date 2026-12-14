import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Play, RotateCcw } from 'lucide-react';
import { SiFacebook } from 'react-icons/si';
import { facebookEmbedTarget, type FacebookEmbedTarget } from '@shared/facebook';
import { apiRequest } from '@/lib/queryClient';
import { uiText, useUiLanguage } from '@/i18n/interfaceText';

export function FacebookEmbed({ url, className = '' }: { url: string; className?: string }) {
  useUiLanguage();
  const container = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);
  const [width, setWidth] = useState(350);
  const [lockedWidth, setLockedWidth] = useState<number | null>(null);
  const [target, setTarget] = useState<FacebookEmbedTarget | null>(null);
  const resolvedTargetRef = useRef<FacebookEmbedTarget | null>(null);
  const [phase, setPhase] = useState<'idle' | 'resolving' | 'loading' | 'loaded' | 'error'>('idle');
  const [slow, setSlow] = useState(false);
  const started = useRef(false);
  const dismissed = useRef(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const generation = useRef(0);

  useEffect(() => {
    mounted.current = true;
    const element = container.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth <= 0) return;
      const measured = Math.max(220, Math.min(750, Math.round(element.clientWidth)));
      setWidth(measured);
    };
    measure();
    const size = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    size?.observe(element);
    const visibility = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entries => {
        const entry = entries.find(item => item.target === element);
        if (entry) setNearby(entry.isIntersecting);
      }, { rootMargin: '300px' }) : null;
    visibility?.observe(element);
    return () => {
      mounted.current = false;
      generation.current++;
      busy.current = false;
      started.current = false;
      size?.disconnect();
      visibility?.disconnect();
    };
  }, []);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    started.current = true;
    const request = ++generation.current;
    setSlow(false);
    setPhase('resolving');
    try {
      let resolved = resolvedTargetRef.current ?? facebookEmbedTarget(url);
      if (!resolved) {
        const result = await apiRequest('POST', '/api/facebook/resolve', { url });
        // Revalidate server URL against the strict Facebook allowlist, while
        // preserving server-determined video/portrait flags.
        const validated = typeof result?.target?.url === 'string'
          ? facebookEmbedTarget(result.target.url) : null;
        if (validated) {
          resolved = {
            url: validated.url,
            kind: result?.target?.kind === 'video' ? 'video' : validated.kind,
            portrait: Boolean(result?.target?.portrait) || validated.portrait,
          };
        }
      }
      if (!resolved) throw new Error('Embed unavailable');
      resolvedTargetRef.current = resolved;
      if (mounted.current && request === generation.current) {
        const currentWidth = container.current?.clientWidth || 0;
        const measured = currentWidth > 0
          ? Math.max(220, Math.min(750, Math.round(currentWidth)))
          : width;
        setLockedWidth(prev => prev ?? measured);
        setTarget(resolved);
        setPhase('loading');
      }
    } catch {
      if (mounted.current && request === generation.current) {
        setTarget(null);
        setPhase('error');
      }
    } finally {
      if (request === generation.current) busy.current = false;
    }
  }, [url, width]);

  useEffect(() => {
    if (nearby && !started.current && !dismissed.current) void load();
    // Do not discard the frame or repeat share resolution when scrolling away.
    // Close and page unmount still release it.
  }, [nearby, load]);

  useEffect(() => {
    if (phase !== 'loading') return;
    const timer = setTimeout(() => setSlow(true), 15000);
    return () => clearTimeout(timer);
  }, [phase, target]);

  const isShareReel = /\/share\/r\//i.test(url);
  const isShareVideo = /\/share\/v\//i.test(url) || /(?:^|\/\/)(?:www\.)?fb\.watch\//i.test(url);
  const portrait = target?.portrait || isShareReel || /\/reels?\//i.test(url);
  const video = target?.kind === 'video' || isShareReel || isShareVideo;
  // Freeze iframe dimensions once the player mounts so ResizeObserver shifts
  // (scrollbars, mobile browser chrome) never mutate iframe.src and abort playback.
  const baseWidth = lockedWidth ?? width;
  const embedWidth = portrait ? Math.min(baseWidth, 380) : baseWidth;
  const height = !video ? 680 :
    Math.round(portrait ? embedWidth * 16 / 9 : embedWidth * 9 / 16);
  const plugin = new URL(`https://www.facebook.com/plugins/${video ? 'video' : 'post'}.php`);
  if (target) {
    let embedHref = target.url;
    // Facebook redirects /share/r/ and /share/v/ links to story.php?story_fbid=<id>,
    // which plugins/post.php rejects with 400. Normalize numeric IDs to canonical video URLs.
    if (isShareReel || isShareVideo) {
      try {
        const parsed = new URL(target.url);
        const storyId = parsed.searchParams.get('story_fbid');
        if (/^\/(?:story|permalink)\.php$/i.test(parsed.pathname) && storyId && /^\d+$/.test(storyId)) {
          embedHref = isShareReel
            ? `https://www.facebook.com/reel/${storyId}/`
            : `https://www.facebook.com/watch/?v=${storyId}`;
        }
      } catch {
        // Keep target.url
      }
    }
    plugin.searchParams.set('href', embedHref);
  }
  plugin.searchParams.set('width', String(embedWidth));
  if (!video) {
    plugin.searchParams.set('height', String(height));
  }
  plugin.searchParams.set('show_text', video ? 'false' : 'true');
  plugin.searchParams.set('autoplay', 'false');
  plugin.searchParams.set('allowfullscreen', 'true');

  return (
    <div ref={container} className={`min-w-0 overflow-hidden rounded-lg border border-[#1877F2]/30 bg-white text-black ${className}`}
      onClick={event => event.stopPropagation()}>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1877F2] p-3 text-white">
        <span className="inline-flex items-center gap-2 font-semibold text-sm">
          <SiFacebook className="h-6 w-6 shrink-0" aria-hidden="true" />
          Facebook
        </span>
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-2 py-2 text-sm underline">
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          {uiText('View on {{name}}', { name: 'Facebook' })}
        </a>
      </div>
      {target && phase !== 'error' ? (
        <>
          {phase === 'loading' && <p role="status" className="p-2 text-center text-sm">
            {slow ? uiText('Facebook is taking longer to load. You can use View on Facebook instead.') : uiText('Loading...')}
          </p>}
          <div className={video ? 'bg-neutral-950' : 'bg-white'}>
            <iframe key={target.url} title={uiText('Facebook post')}
              src={plugin.href} width={embedWidth} height={height}
              className="mx-auto block max-w-full border-0" style={{ width: embedWidth, height }}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              onLoad={() => { setPhase('loaded'); setSlow(false); }} />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 px-3 py-2 text-xs text-gray-600">
            <span>{uiText('If this content is unavailable here, use View on Facebook.')}</span>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1877F2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#166FE5]"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {uiText('View on {{name}}', { name: 'Facebook' })}
            </a>
          </div>
          <button type="button" className="mx-auto block px-4 py-2 text-sm underline"
            onClick={() => {
              dismissed.current = true;
              generation.current++;
              busy.current = false;
              setTarget(null);
              setPhase('idle');
              setSlow(false);
            }}>{uiText('Close')}</button>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center gap-3 p-6 text-center"
          style={{ minHeight: portrait ? width * 16 / 9 : 220 }}>
          <p className="text-sm" role={phase === 'error' ? 'status' : undefined}>
            {phase === 'error'
              ? uiText('This content could not be loaded here. You can still view it on Facebook.')
              : uiText('Facebook content loads here. This connects to Facebook.')}
          </p>
          <button type="button" disabled={phase === 'resolving'} onClick={load}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1877F2] px-4 py-3 text-sm font-medium text-white disabled:opacity-60">
            {phase === 'error' ? <RotateCcw className="h-5 w-5" aria-hidden="true" /> : <Play className="h-5 w-5" aria-hidden="true" />}
            {phase === 'resolving' ? uiText('Loading...') : phase === 'error' ? uiText('Try again') : uiText('Load Facebook post')}
          </button>
        </div>
      )}
    </div>
  );
}
