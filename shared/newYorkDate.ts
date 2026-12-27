/**
 * MyKliq's calendar day starts at 12:00 AM New York time. Servers run on UTC,
 * so date-based features must use these helpers instead of the server's date.
 */
const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
});

export function newYorkDate(now: Date = new Date()) {
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(now)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  const { year, month, day, hour } = parts;
  return {
    year,
    month,
    day,
    hour,
    monthDay: `${pad(month)}-${pad(day)}`,
    isoDate: `${year}-${pad(month)}-${pad(day)}`,
  };
}

/** The instant of 12:00 AM in New York. Month and day may overflow, as in Date.UTC. */
export function newYorkMidnight(year: number, month: number, day: number): Date {
  // 05:00 UTC is midnight in winter and 1 AM during daylight saving time.
  const guess = new Date(Date.UTC(year, month - 1, day, 5));
  return newYorkDate(guess).hour === 0 ? guess : new Date(guess.getTime() - 3_600_000);
}

export function nextNewYorkMidnight(now: Date = new Date()): Date {
  const { year, month, day } = newYorkDate(now);
  return newYorkMidnight(year, month, day + 1);
}
