---
name: Event announcement time zones
description: Keep automatic Headlines event announcements consistent with the Events page.
---

Event announcements must show the saved event instant in the viewer's local time zone, just like the Events page. Editing a title or other non-time detail must not change the displayed event time.

**Why:** The owner reported that the Events page retained the correct time after editing, while automatic Headlines announcements appeared to change it because their text was formatted in New York time.

**How to apply:** Use the linked event's saved date as the display source. Never recover an instant by parsing server-generated human-readable announcement text. Keep any text-only fallback explicitly zone-labeled. Different viewers can see different local clock times for the same event instant, but their Events page and Headlines must agree.
