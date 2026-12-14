---
name: Facebook share link embeds
description: Durable constraints for resolving Facebook /share/r/ and /share/v/ links and keeping embedded video players stable.
---

Facebook share links (`/share/r/`, `/share/v/`, `fb.watch`) need a multi-strategy server resolver and video-kind preservation:

1. **Preserve video/portrait intent across `story.php` redirects:** Facebook frequently redirects Reel and video share links to `story.php?story_fbid=<id>`. Treating `story.php` as a text post routes it to `plugins/post.php`, which Facebook rejects with HTTP 400. Preserve `kind: 'video'` (and `portrait: true` for `/share/r/`) and normalize numeric `story_fbid` to `/reel/<id>/` or `/watch/?v=<id>`, and never let client URL revalidation discard the server's `kind`/`portrait` flags.
2. **Multi-strategy server resolution for datacenter IPs:** Bare Node `fetch` requests from production cloud IPs can be rejected or diverted to login by Meta even when they succeed from dev. Cascade across minimal HTML fetch, `facebookexternalhit/1.1` (clean 302 redirects), and mobile Safari (canonical/og:url meta tags), and log resolution outcomes.
3. **Keep the iframe stable once mounted:** Use `referrerPolicy="strict-origin-when-cross-origin"`, avoid `autoplay 'none'` in `allow` (use `autoplay=false` in the plugin URL instead), omit the undocumented `height` query param on `plugins/video.php`, and freeze the embed width once mounted so `ResizeObserver` layout shifts do not mutate `iframe.src` and abort playback.

**Why:** Production Facebook Reel posts repeatedly failed with error cards and mid-playback reloads until all three constraints were satisfied together (confirmed working by the user on December 14, 2026).

**How to apply:** Whenever touching Facebook (or similar social) embed resolution or iframe rendering, preserve these three invariants and avoid reverting to bare single-strategy fetches or dynamic resize-coupled `iframe.src` URLs.
