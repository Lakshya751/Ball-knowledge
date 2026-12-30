import type { IsoDate } from "@/lib/types";

/** Today's date in UTC as "YYYY-MM-DD" (client copy; the daily resets at midnight UTC). */
export function todayUtc(now: Date = new Date()): IsoDate {
  return now.toISOString().slice(0, 10);
}

/** "Friday 1 January 2027" style label for an ISO date (rendered in UTC). */
export function formatIsoDate(date: IsoDate, locale = "en-GB"): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
