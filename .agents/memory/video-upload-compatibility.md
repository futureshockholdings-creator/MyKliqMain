---
name: Video upload compatibility
description: Why iPhone media needs actual codec inspection and bounded server conversion, and why cancelled streams must release request slots.
---

A thumbnail, a `.mov`/`.mp4` extension, or a successful post save does not establish browser playback compatibility. Inspect actual video/audio codecs and prepare real H.264/AAC MP4 bytes before accepting a new video into the post composer.

**Why:** The owner reported an iPhone-recorded video that showed a thumbnail but would not play. Legacy conversion UI existed without being connected to the active uploader; changing a result's filename is not conversion.

**How to apply:** Prefer bounded server-side preparation over large WebAssembly conversions on an iPhone. Keep originals, reuse completed transfers when preparation/save is retried, and retain durable member-scoped preparation status across server instances. Repackage already-compatible video rather than re-encoding it unnecessarily. Conversion consumes backend CPU and creates an additional stored copy; do not describe it as free or instantaneous.

Request/concurrency accounting must release a slot on both response completion and connection close, exactly once.

**Why:** Video players cancel byte-range requests during seeking and scrolling. Counting only completed responses leaves cancelled requests occupying slots and can make later requests for the same video fail as busy.

**How to apply:** Preserve idempotent release on both lifecycle events when changing streaming or request limiting. Distinguish object-serving failures, transfer failures, and codec failures rather than assuming an upload API's HTTP 200 proves the media plays.
