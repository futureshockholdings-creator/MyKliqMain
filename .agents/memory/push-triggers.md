---
name: Push alert content and missed calls
description: Message pushes never carry message text; missed calls are detected on the server.
---
Incognito message pushes show who sent it but never what it says. New posts deliberately do not push.

**Why:** lock screens are public, and the owner chose messages, new events and missed calls, not posts.
**How to apply:** keep message text out of push payloads. Call signaling identities are supplied by the client and unauthenticated, so anything persisted from it must check kliq membership.

`scripts/validate-pwa-badges.cjs` had six failing checks before this work (stale import mocks), so a failure there is not by itself a new regression.
