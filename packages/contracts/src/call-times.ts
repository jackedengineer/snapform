// When a client can have a call (ADR-030). Pure, so the page and the API agree
// and nothing about a free time is stored.
export const CALL_DAYS = 14;
const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
/** Minutes after midnight on the owner's clock; null is a day off. */
export type CallDay = { from: number; to: number } | null;
export type Busy = { startsAt: string; endsAt: string };
type Hours = {
  timeZone: string;
  /** Monday first. */
  days: readonly CallDay[];
  minutes: number;
  noticeHours: number;
};
/** A named zone. Fixed offsets would be wrong after the next clock change. */
export function isTimeZone(value: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+/-]{1,63}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
// How far the zone's clock is ahead of UTC at one moment.
function clock(timeZone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  return (at: number) => {
    const part: Record<string, number> = {};
    for (const { type, value } of format.formatToParts(at))
      part[type] = Number(value);
    return (
      Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) -
      Math.floor(at / MINUTE) * MINUTE
    );
  };
}
export function openTimes(
  { timeZone, days, minutes, noticeHours }: Hours,
  busy: readonly Busy[],
  now: number,
): string[] {
  const ahead = clock(timeZone),
    first = now + noticeHours * HOUR,
    last = now + CALL_DAYS * DAY,
    step = Math.min(minutes, 30),
    taken = busy.map(({ startsAt, endsAt }) => [
      Date.parse(startsAt),
      Date.parse(endsAt),
    ]),
    today = Math.floor((now + ahead(now)) / DAY) * DAY,
    times: string[] = [];
  for (let day = today; day <= today + CALL_DAYS * DAY; day += DAY) {
    const open = days[(new Date(day).getUTCDay() + 6) % 7];
    if (!open) continue;
    // The offsets either side of this day; they differ only around a change.
    const before = ahead(day - DAY),
      after = ahead(day + 2 * DAY);
    for (let at = open.from; at + minutes <= open.to; at += step) {
      const local = day + at * MINUTE;
      // The earlier of two moments that show this time; none when it is skipped.
      const start = [local - before, local - after]
        .sort((a, b) => a - b)
        .find((moment) => moment + ahead(moment) === local);
      if (start === undefined || start < first || start >= last) continue;
      const end = start + minutes * MINUTE;
      if (!taken.some(([from, to]) => start < to && end > from))
        times.push(new Date(start).toISOString());
    }
  }
  return times;
}
/** "Friday 25 December 2026 at 7:00 pm (India Standard Time)" */
export function sayTime(at: string, timeZone: string, locale?: string): string {
  const date = new Date(at),
    zone = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'long' })
      .formatToParts(date)
      .find(({ type }) => type === 'timeZoneName')?.value;
  const day = date.toLocaleDateString(locale, { timeZone, dateStyle: 'full' }),
    time = date.toLocaleTimeString(locale, { timeZone, timeStyle: 'short' });
  return `${day} at ${time} (${zone ?? timeZone})`;
}
