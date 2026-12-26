import { expect, it } from 'vitest';
import {
  enquiryStateInputSchema,
  isDayStart,
  isLaterTime,
  replyInputSchema,
  REPLY_LENGTH,
  todayQuerySchema,
} from './enquiries.ts';
import { can } from './workspace.ts';
const reply = (body: string, extra = {}) =>
  replyInputSchema.safeParse({
    id: crypto.randomUUID(),
    to: 'client@example.invalid',
    body,
    ...extra,
  });
it('keeps the words of a reply and only tidies its edges and line endings', () => {
  expect(reply('  Hi Asha,\r\n\r\nYes, I can.\r ').data?.body).toBe(
    'Hi Asha,\n\nYes, I can.',
  );
  for (const empty of ['', ' \n\t ', '\r\n'])
    expect(reply(empty).success).toBe(false);
  expect(reply('x'.repeat(REPLY_LENGTH)).success).toBe(true);
  expect(reply('x'.repeat(REPLY_LENGTH + 1)).success).toBe(false);
  for (const unsafe of ['null \0 byte', 'half \uD83D emoji'])
    expect(reply(unsafe).success).toBe(false);
});
it('refuses a reply that carries anything the server should decide', () => {
  for (const extra of [
    { from: 'someone@example.invalid' },
    { subject: 'Hello' },
    { to: ['a@example.invalid', 'b@example.invalid'] },
    { to: '' },
    { id: 'one' },
  ])
    expect(reply('Hello', extra).success).toBe(false);
});
it('takes a time only for later', () => {
  const until = '2026-12-25T09:00:00Z',
    ok = (input: unknown) => enquiryStateInputSchema.safeParse(input).success;
  expect(ok({ state: 'later', until })).toBe(true);
  expect(ok({ state: 'done' })).toBe(true);
  expect(ok({ state: 'waiting' })).toBe(true);
  expect(ok({ state: 'later' })).toBe(false);
  expect(ok({ state: 'done', until })).toBe(false);
  expect(ok({ state: 'answered' })).toBe(false);
});
it('bounds later and the start of the day around the server’s clock', () => {
  const now = Date.parse('2026-12-24T12:00:00Z'),
    at = (hours: number) => new Date(now + hours * 3600000).toISOString();
  expect(isLaterTime(at(1), now)).toBe(true);
  expect(isLaterTime(at(60 * 24), now)).toBe(true);
  expect(isLaterTime(at(0), now)).toBe(false);
  expect(isLaterTime(at(60 * 24 + 1), now)).toBe(false);
  expect(isDayStart(at(-12), now)).toBe(true);
  expect(isDayStart(at(-49), now)).toBe(false);
  expect(isDayStart(at(1), now)).toBe(false);
});
it('asks for the day, and optionally for one person to keep in the list', () => {
  const since = '2026-12-24T00:00:00.000Z',
    person = crypto.randomUUID(),
    ok = (query: unknown) => todayQuerySchema.safeParse(query).success;
  expect(todayQuerySchema.parse({ since })).toEqual({ since });
  expect(todayQuerySchema.parse({ since, person })).toEqual({ since, person });
  expect(ok({ since, person: 'priya' })).toBe(false);
  expect(ok({ since, person: [person, person] })).toBe(false);
  expect(ok({ person })).toBe(false);
  expect(ok({ since, person, role: 'owner' })).toBe(false);
});
it('lets owners and editors answer, and viewers only read', () => {
  expect(can('owner', 'enquiries.answer')).toBe(true);
  expect(can('editor', 'enquiries.answer')).toBe(true);
  expect(can('viewer', 'enquiries.answer')).toBe(false);
  expect(can('viewer', 'responses.read')).toBe(true);
});
