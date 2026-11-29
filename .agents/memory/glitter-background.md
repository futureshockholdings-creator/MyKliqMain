---
name: Glitter background motion and performance
description: Why the glitter theme uses a static reflective texture rather than continuous particles.
---

Glitter uses the member's selected color with dense reflective grain and larger sparkle shapes. Its finish is intentionally static rather than a continuously animated particle effect.

**Why:** The owner asked for an “outrageous yet beautiful” glitter background and found the initial finish insufficiently glittery. Favor clearly visible reflective flakes and strong sparkle highlights over faint noise. A static texture provides that finish without continuous animation work, flashing, extra network requests, or interference with mobile scrolling.

**How to apply:** Keep color selection, previews, saved themes, and profile rendering consistent. Do not add continuous animation or alter PWA safe-area and navigation layout as an incidental part of refining glitter.
