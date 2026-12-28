---
name: HeyCatch web analytics
description: Privacy safeguards and publish order for the HeyCatch install.
---
HeyCatch runs on the web app only, with on-screen text and element attributes masked, and members who switched analytics off in Settings stay opted out.

The owner also chose to send no names, emails or IP addresses, and does not want the privacy policy changed now. They may use it for about two months only.

**Why:** MyKliq is private; unmasked click capture would send posts, messages and names to a third party.
**How to apply:** do not remove masking to get nicer dashboard labels without the owner's approval.

The API allows HeyCatch tracing headers. Publish the backend before any frontend that sends a new cross-origin header, or those requests fail.
