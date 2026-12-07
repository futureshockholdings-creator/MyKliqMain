import { formatNativeDate } from "@/i18n/formatting";
import { uiText } from "@/i18n/interfaceText";

/**
 * Announcement text used to contain a server-formatted New York clock time.
 * Use the linked event's saved instant, never parse that human-readable text.
 * This also repairs the display of existing linked announcements.
 */
export function formatEventAnnouncement(
  content: string,
  sourceEventDate?: string | Date | null,
): string {
  if (!sourceEventDate ||
      !/^(?:📅 (?:Created an event:|Created event:|New event:)|✏️ Updated [Ee]vent)/u.test(content)) {
    return content;
  }

  const eventDate = sourceEventDate instanceof Date ? sourceEventDate : new Date(sourceEventDate);
  if (!Number.isFinite(eventDate.getTime())) return content;

  // Match the Events page, including local timezone and daylight-saving rules.
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const date = formatNativeDate(eventDate, {
    weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone,
  });
  const time = formatNativeDate(eventDate, {
    hour: "2-digit", minute: "2-digit", timeZone,
  });
  return content.replace(
    /^🕒 [^\r\n]*/m,
    () => `🕒 ${uiText("{{date}} at {{time}}", { date, time })}`,
  );
}
