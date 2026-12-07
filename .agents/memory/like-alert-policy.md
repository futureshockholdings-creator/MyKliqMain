---
name: First-like alert policy
description: Notify only once per member and post or comment, regardless of reaction toggling or cleared alerts.
---

Unlikes must never notify the post or comment owner. Each member may generate only their initial like alert on a particular post or comment; liking again must not alert again, even after the recipient clears their alerts. New comment alerts remain unchanged.

**Why:** The user explicitly wants to prevent social friction from unlike alerts and repeated notifications caused by toggling reactions.

**How to apply:** Keep notification history independent of the current reaction and visible alert list. Cleanup and clearing alerts must not reset first-like history. Do not infer the actor from a display name, because names are not unique.
