import { callHoursInputSchema } from '@snapform/contracts/calls';
import type { CallHoursInput } from '@snapform/contracts/calls';
import { isTimeZone } from '@snapform/contracts/call-times';
/** This device's time zone, or UTC when the browser won't say. */
export function deviceZone(): string {
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  return isTimeZone(timeZone) ? timeZone : 'UTC';
}
// Some browsers still list these cities under names nobody there uses.
const renamed: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho Chi Minh',
  'Europe/Kiev': 'Europe/Kyiv',
};
/** Every zone by name, with the one in use kept exactly as it was given. */
export function zones(current: string): { value: string; name: string }[] {
  const nameOf = (zone: string) => renamed[zone] ?? zone.replaceAll('_', ' '),
    all = new Map(
      [...Intl.supportedValuesOf('timeZone'), current].map((zone) => [
        nameOf(zone),
        zone,
      ]),
    );
  return [...all]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** Open times under the day they fall on, on the reader's own clock. */
export function byDay(
  times: readonly string[],
  timeZone: string,
  locale?: string,
) {
  const key = new Intl.DateTimeFormat('en-CA', { timeZone }),
    day = new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }),
    clock = new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' }),
    days = new Map<
      string,
      { key: string; label: string; times: { at: string; label: string }[] }
    >();
  for (const at of times) {
    const date = new Date(at),
      id = key.format(date),
      found = days.get(id) ?? {
        key: id,
        label: day.format(date).replace(',', ''),
        times: [],
      };
    found.times.push({ at, label: clock.format(date) });
    days.set(id, found);
  }
  return [...days.values()];
}
export const firstHours = (timeZone: string): CallHoursInput => ({
  timeZone,
  days: Array.from({ length: 7 }, (_, day) =>
    day < 5 ? { from: 540, to: 1020 } : null,
  ),
  minutes: 30,
  noticeHours: 4,
  place: '',
});
export function problemWith(hours: CallHoursInput): string | null {
  if (!hours.days.some(Boolean)) return 'Choose at least one day.';
  const checked = callHoursInputSchema.safeParse(hours);
  return checked.success ? null : checked.error.issues[0].message;
}
/** Every half hour between two times of day, and the one already chosen. */
export function clockTimes(
  from: number,
  to: number,
  current: number,
  locale?: string,
) {
  const clock = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      timeStyle: 'short',
    }),
    values = new Set([current]);
  for (let at = Math.ceil(from / 30) * 30; at <= to; at += 30) values.add(at);
  return [...values]
    .sort((a, b) => a - b)
    .map((value) => ({
      value,
      label: value === 1440 ? 'Midnight' : clock.format(value * 60000),
    }));
}
