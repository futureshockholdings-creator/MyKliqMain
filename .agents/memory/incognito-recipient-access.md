---
name: Incognito recipient access
description: Invalid direct conversation links must return to the Incognito Messages inbox.
---

A direct message URL for a nonexistent recipient or someone outside the signed-in member's accepted Kliq must redirect to Incognito Messages, where the member can start a conversation from the member list. Do not expose a partial conversation with disabled text controls but an active media picker.

**Why:** The owner found that manually entering an unrelated recipient ID opened a nonfunctional conversation and still allowed media selection.

**How to apply:** Confirm current membership before exposing conversation controls, and enforce the same recipient restriction when opening, creating, or sending a PWA conversation. Cached profile or message history alone is not proof of current membership. Temporary network failures should offer retry rather than be treated as confirmed non-membership.
