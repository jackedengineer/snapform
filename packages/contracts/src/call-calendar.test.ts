import { expect, it } from 'vitest';
import { calendarFile } from './call-calendar.ts';

const call = {
  id: '7a1f8a6e-32f1-4d59-9e53-0f1f0f7bb001',
  change: 2,
  startsAt: '2026-12-25T13:30:00.000Z',
  endsAt: '2026-12-25T14:00:00.000Z',
  title: 'Call with Studio, Pune; “Asha”',
  place: 'https://meet.example.com/asha',
};
const now = Date.parse('2026-12-24T10:00:00.000Z');

it('writes one event with exact times and the change number', () => {
  const lines = calendarFile(call, now).split('\r\n');
  expect(lines[0]).toBe('BEGIN:VCALENDAR');
  expect(lines).toContain('UID:7a1f8a6e-32f1-4d59-9e53-0f1f0f7bb001@snapform');
  expect(lines).toContain('SEQUENCE:2');
  expect(lines).toContain('DTSTAMP:20261224T100000Z');
  expect(lines).toContain('DTSTART:20261225T133000Z');
  expect(lines).toContain('DTEND:20261225T140000Z');
  expect(lines).toContain('LOCATION:https://meet.example.com/asha');
  expect(lines.slice(-2)).toEqual(['END:VCALENDAR', '']);
});
it('escapes text so nobody can add a line of their own', () => {
  const file = calendarFile(
    { ...call, title: 'A\\b;c,d\r\nATTENDEE:mailto:x@example.com' },
    now,
  );
  expect(file).toContain(
    'SUMMARY:A\\\\b\\;c\\,d\\nATTENDEE:mailto:x@example.com',
  );
  expect(file).not.toMatch(/^ATTENDEE/m);
});
it('folds long lines at 75 bytes without cutting a character', () => {
  const title = 'कॉल '.repeat(40).trim(),
    file = calendarFile({ ...call, title }, now),
    size = (line: string) => new TextEncoder().encode(line).length;
  for (const line of file.split('\r\n'))
    expect(size(line)).toBeLessThanOrEqual(75);
  expect(file.replaceAll('\r\n ', '')).toContain(`SUMMARY:${title}`);
  expect(file.isWellFormed()).toBe(true);
});
