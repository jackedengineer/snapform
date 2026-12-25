import { describe, expect, it } from 'vitest';
import { callHoursInputSchema, callTimeSchema } from './calls.ts';
import { isTimeZone, openTimes, sayTime } from './call-times.ts';
import type { CallDay } from './call-times.ts';

const nine = 9 * 60,
  five = 17 * 60;
const week = (day: CallDay = { from: nine, to: five }): CallDay[] =>
  Array.from({ length: 7 }, (_, index) => (index < 5 ? day : null));
const every = (day: CallDay): CallDay[] => Array.from({ length: 7 }, () => day);
const hours = {
  timeZone: 'Asia/Kolkata',
  days: week(),
  minutes: 30,
  noticeHours: 4,
};
// Thursday 24 December 2026, 5:30 am in India.
const now = Date.parse('2026-12-24T00:00:00.000Z');

describe('open times', () => {
  it('offers each half hour the owner works, in their own time zone', () => {
    const times = openTimes(hours, [], now);
    // 9:30 am is the first half hour four hours after 5:30 am.
    expect(times[0]).toBe('2026-12-24T04:00:00.000Z');
    const friday = times.filter((time) => time.startsWith('2026-12-25'));
    expect(friday[0]).toBe('2026-12-25T03:30:00.000Z');
    // The last call ends when the day does.
    expect(friday.at(-1)).toBe('2026-12-25T11:00:00.000Z');
    expect(friday).toHaveLength(16);
  });
  it('leaves out days off and stops after two weeks', () => {
    const times = openTimes(hours, [], now);
    expect(times.some((time) => time.startsWith('2026-12-26'))).toBe(false);
    expect(times.some((time) => time.startsWith('2026-12-27'))).toBe(false);
    expect(Date.parse(times.at(-1) ?? '')).toBeLessThan(now + 14 * 86400000);
    expect(times.at(-1)?.slice(0, 10)).toBe('2027-01-06');
    expect(openTimes({ ...hours, days: every(null) }, [], now)).toEqual([]);
  });
  it('leaves out every time that would touch another call', () => {
    const booked = {
      startsAt: '2026-12-25T04:30:00.000Z',
      endsAt: '2026-12-25T05:15:00.000Z',
    };
    const friday = openTimes(hours, [booked], now).filter((time) =>
      time.startsWith('2026-12-25'),
    );
    expect(friday).toContain('2026-12-25T04:00:00.000Z');
    expect(friday).not.toContain('2026-12-25T04:30:00.000Z');
    expect(friday).not.toContain('2026-12-25T05:00:00.000Z');
    expect(friday).toContain('2026-12-25T05:30:00.000Z');
  });
  it('fits short calls closer together and long ones inside the day', () => {
    const day = every({ from: nine, to: nine + 60 });
    const on = (minutes: number) =>
      openTimes({ ...hours, days: day, minutes }, [], now)
        .filter((time) => time.startsWith('2026-12-25'))
        .map((time) => time.slice(11, 16));
    expect(on(15)).toEqual(['03:30', '03:45', '04:00', '04:15']);
    expect(on(20)).toEqual(['03:30', '03:50', '04:10']);
    expect(on(45)).toEqual(['03:30']);
    expect(on(60)).toEqual(['03:30']);
  });
  it('never offers a time the clocks skip', () => {
    // New York jumps from 2 am to 3 am on Sunday 14 March 2027.
    const night = {
      timeZone: 'America/New_York',
      days: every({ from: 60, to: 240 }),
      minutes: 30,
      noticeHours: 0,
    };
    const times = openTimes(night, [], Date.parse('2027-03-14T04:00:00.000Z'));
    expect(times.slice(0, 4)).toEqual([
      '2027-03-14T06:00:00.000Z',
      '2027-03-14T06:30:00.000Z',
      '2027-03-14T07:00:00.000Z',
      '2027-03-14T07:30:00.000Z',
    ]);
    expect(times[4]).toBe('2027-03-15T05:00:00.000Z');
  });
  it('offers a time that happens twice once, the first time round', () => {
    // New York repeats 1 am to 2 am on Sunday 7 November 2027.
    const night = {
      timeZone: 'America/New_York',
      days: every({ from: 60, to: 120 }),
      minutes: 30,
      noticeHours: 0,
    };
    const times = openTimes(night, [], Date.parse('2027-11-07T04:00:00.000Z'));
    expect(times.slice(0, 3)).toEqual([
      '2027-11-07T05:00:00.000Z',
      '2027-11-07T05:30:00.000Z',
      '2027-11-08T06:00:00.000Z',
    ]);
  });
  it('keeps the owner’s wall clock when the clocks change', () => {
    const london = { ...hours, timeZone: 'Europe/London', days: week() };
    const times = openTimes(london, [], Date.parse('2027-03-25T00:00:00.000Z'));
    expect(times).toContain('2027-03-26T09:00:00.000Z');
    expect(times).not.toContain('2027-03-29T16:30:00.000Z');
    expect(times).toContain('2027-03-29T08:00:00.000Z');
  });
  it('works up to midnight, and where the date is already tomorrow', () => {
    const late = { from: 23 * 60, to: 1440 };
    const times = openTimes(
      { ...hours, timeZone: 'Pacific/Auckland', days: every(late) },
      [],
      Date.parse('2026-12-24T12:00:00.000Z'),
    );
    // It is 1 am on the 25th there, so tonight means the 25th.
    expect(times.slice(0, 2)).toEqual([
      '2026-12-25T10:00:00.000Z',
      '2026-12-25T10:30:00.000Z',
    ]);
  });
});

describe('saying a time', () => {
  it('gives the day, the time and the zone it is in', () => {
    const at = '2026-12-25T13:30:00.000Z';
    expect(sayTime(at, 'Asia/Kolkata', 'en-GB')).toMatch(
      /^Friday,? 25 December 2026,? at 7:00\spm \(India Standard Time\)$|^Friday,? 25 December 2026 at 19:00 \(India Standard Time\)$/,
    );
    expect(sayTime(at, 'America/New_York', 'en-US')).toContain('8:30');
  });
});

describe('call hours input', () => {
  const input = {
    timeZone: 'Asia/Kolkata',
    days: week(),
    minutes: 30,
    noticeHours: 4,
    place: ' https://meet.example.com/asha ',
  };
  const check = (change: object) =>
    callHoursInputSchema.safeParse({ ...input, ...change }).success;
  it('accepts ordinary hours and trims the place', () => {
    expect(callHoursInputSchema.parse(input).place).toBe(
      'https://meet.example.com/asha',
    );
  });
  it('refuses hours nobody could use', () => {
    expect(check({ days: week({ from: five, to: nine }) })).toBe(false);
    expect(check({ days: week({ from: nine, to: nine + 15 }) })).toBe(false);
    expect(check({ days: week({ from: nine + 1, to: five }) })).toBe(false);
    expect(check({ days: week({ from: nine, to: 1500 }) })).toBe(false);
    expect(check({ days: week().slice(1) })).toBe(false);
  });
  it('refuses unknown zones, lengths, notice, places and fields', () => {
    expect(check({ timeZone: 'Mars/Olympus' })).toBe(false);
    expect(check({ timeZone: '+05:30' })).toBe(false);
    expect(check({ minutes: 31 })).toBe(false);
    expect(check({ noticeHours: 5 })).toBe(false);
    expect(check({ place: '  ' })).toBe(false);
    expect(check({ place: 'x'.repeat(301) })).toBe(false);
    expect(check({ place: 'Line\nbreak' })).toBe(false);
    expect(check({ workspaceId: 'x' })).toBe(false);
  });
  it('allows a week with every day off, which offers nothing', () => {
    expect(check({ days: every(null) })).toBe(true);
  });
  it('knows a real time zone', () => {
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('America/Argentina/Buenos_Aires')).toBe(true);
    expect(isTimeZone('')).toBe(false);
    expect(isTimeZone('Asia/Kolkata; drop')).toBe(false);
  });
});

describe('a client’s choice', () => {
  it('needs an exact time and a real zone', () => {
    const choice = {
      startsAt: '2026-12-25T04:00:00.000Z',
      timeZone: 'Europe/London',
      revision: 1,
    };
    expect(callTimeSchema.safeParse(choice).success).toBe(true);
    expect(
      callTimeSchema.safeParse({ ...choice, startsAt: 'tomorrow' }).success,
    ).toBe(false);
    expect(
      callTimeSchema.safeParse({ ...choice, timeZone: 'Nowhere' }).success,
    ).toBe(false);
    expect(callTimeSchema.safeParse({ ...choice, place: 'x' }).success).toBe(
      false,
    );
  });
});
