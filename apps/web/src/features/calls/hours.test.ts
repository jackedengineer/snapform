import { expect, it } from 'vitest';
import { callHoursInputSchema } from '@snapform/contracts/calls';
import { byDay, clockTimes, firstHours, problemWith, zones } from './hours';
const plain = (text: string) => text.replace(/\s/g, ' ');
it('puts open times under the day they fall on for the reader', () => {
  const times = [
    '2026-12-25T04:30:00.000Z',
    '2026-12-25T20:00:00.000Z',
    '2026-12-26T04:30:00.000Z',
  ];
  const days = (zone: string) =>
    byDay(times, zone, 'en-GB').map(({ label, times }) => [
      plain(label),
      ...times.map((time) => plain(time.label)),
    ]);
  expect(days('Europe/London')).toEqual([
    ['Fri 25 Dec', '04:30', '20:00'],
    ['Sat 26 Dec', '04:30'],
  ]);
  // The same moments, a day later or earlier elsewhere.
  expect(days('Asia/Kolkata')).toEqual([
    ['Fri 25 Dec', '10:00'],
    ['Sat 26 Dec', '01:30', '10:00'],
  ]);
  expect(days('America/Los_Angeles')).toEqual([
    ['Thu 24 Dec', '20:30'],
    ['Fri 25 Dec', '12:00', '20:30'],
  ]);
  expect(byDay([], 'UTC')).toEqual([]);
});
it('starts from an ordinary week that only needs a place', () => {
  const hours = firstHours('Asia/Kolkata');
  expect(problemWith(hours)).toBe('Say where the call happens.');
  expect(problemWith({ ...hours, place: 'Phone' })).toBeNull();
  expect(
    callHoursInputSchema.safeParse({ ...hours, place: 'Phone' }).success,
  ).toBe(true);
  expect(hours.days.map(Boolean)).toEqual([
    true,
    true,
    true,
    true,
    true,
    false,
    false,
  ]);
});
it('says what is wrong with hours that offer nothing', () => {
  const hours = { ...firstHours('UTC'), place: 'Phone' };
  expect(problemWith({ ...hours, days: hours.days.map(() => null) })).toBe(
    'Choose at least one day.',
  );
  expect(
    problemWith({
      ...hours,
      minutes: 60,
      days: [{ from: 540, to: 570 }, ...hours.days.slice(1)],
    }),
  ).toBe('Each day needs room for at least one call.');
});
it('lists clock times, keeping a saved one that is off the half hour', () => {
  expect(clockTimes(0, 90, 45, 'en-GB')).toEqual([
    { value: 0, label: '00:00' },
    { value: 30, label: '00:30' },
    { value: 45, label: '00:45' },
    { value: 60, label: '01:00' },
    { value: 90, label: '01:30' },
  ]);
  expect(clockTimes(1410, 1440, 1440, 'en-GB').at(-1)).toEqual({
    value: 1440,
    label: 'Midnight',
  });
});
it('lists the zone in use once, under the name people use now', () => {
  const names = (zone: string) => zones(zone).map(({ name }) => name);
  for (const zone of ['Asia/Kolkata', 'Asia/Calcutta']) {
    expect(zones(zone).some(({ value }) => value === zone)).toBe(true);
    expect(names(zone).filter((name) => name === 'Asia/Kolkata')).toHaveLength(
      1,
    );
    expect(names(zone)).not.toContain('Asia/Calcutta');
  }
  expect(names('UTC')).toContain('America/New York');
});
it('always lists the zone in use', () => {
  const values = (zone: string) => zones(zone).map(({ value }) => value);
  expect(values('Etc/GMT+5')).toContain('Etc/GMT+5');
  expect(new Set(values('UTC')).size).toBe(values('UTC').length);
});
