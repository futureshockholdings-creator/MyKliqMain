---
name: Calendar reminders across synced kliqs
description: Syncing calendar entries creates one copy per kliq; reminders must treat the copies as one.
---
"Sync to all kliqs" stores a copy of an entry for each kliq. One reminder post comes from the person who added the entry, and each member gets at most one alert.

**Why:** the owner reported every kliq member auto-posting the same reminder and considered it spam.
**How to apply:** anything that acts on calendar entries by date must group the copies. Alert types must exist in the database's notification type list, or delivery fails after the post is made.
