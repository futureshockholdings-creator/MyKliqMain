---
name: Offline last-seen mode
description: Rules that keep offline support from reintroducing stale or private data.
---
The owner wants offline opening to behave like Facebook: last-seen content, no updates until reconnected, in both the iPhone wrapper and Home Screen app.

**Why:** earlier caching left weeks-old posts on screen. Review also found that caching by media URL would keep private message photos.
**How to apply:** serve saved data only when the server is unreachable, never write a saved copy into another cache, never save messages or cache photos by URL path alone, and make worker imports optional so alerts still install.
