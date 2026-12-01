---
name: Poll vote integrity
description: Product rules for preserving a member's chosen answer through poll edits.
---

Poll edits must never transfer an existing vote to a different answer. When an answer with votes is removed, retain its original label and votes in the results, mark it “Removed,” and prevent new votes for it.

**Why:** The user reported that removing “Yes” changed a previous “No” vote into “Maybe” and explicitly chose to keep removed answers' votes rather than block removal.

**How to apply:** Treat replacement answer wording as a new answer rather than changing the meaning of existing votes. Do not discard votes or guess their original meaning if an older poll was already corrupted before this protection existed.
