import { expect, it } from 'vitest';
import type { Today, WaitingEnquiry } from '@snapform/contracts/enquiries';
import {
  apply,
  dayStart,
  dayTime,
  pick,
  replyTime,
  statusOf,
  tomorrowMorning,
} from './today';
const person = (id: string): WaitingEnquiry => ({
  id,
  formId: 'form',
  formTitle: 'Website enquiry',
  submittedAt: '2026-12-24T08:00:00.000Z',
  respondent: id,
  rows: [],
  more: 0,
  outcome: null,
  email: `${id}@example.invalid`,
  why: 'new',
  failed: null,
  brief: null,
});
const [asha, ben, cy] = ['asha', 'ben', 'cy'].map(person);
const today = (extra: Partial<Today> = {}): Today => ({
  role: 'owner',
  started: true,
  assistant: 'off',
  waitingCount: 3,
  waiting: [asha, ben, cy],
  later: [],
  done: [],
  week: { received: 3, answered: 0, typicalMinutes: null },
  ...extra,
});
const ids = (list: { id: string }[]) => list.map((item) => item.id);
const at = '2026-12-24T10:00:00.000Z';
it('moves a person to Done the moment a reply is sent', () => {
  const view = apply(today(), [
    { to: 'done', item: ben, index: 1, at, reply: { id: 'r', body: 'Hi' } },
  ]);
  expect(ids(view.waiting)).toEqual(['asha', 'cy']);
  expect(view.waitingCount).toBe(2);
  expect(view.done[0]).toMatchObject({
    id: 'ben',
    reply: { id: 'r', status: 'pending', body: 'Hi' },
  });
});
it('looks the same once the server agrees, so nothing jumps', () => {
  const act = {
    to: 'done' as const,
    item: ben,
    index: 1,
    at,
    reply: { id: 'r', body: 'Hi' },
  };
  const { id, formId, formTitle, submittedAt, respondent } = ben;
  const fresh = today({
    waiting: [asha, cy],
    waitingCount: 2,
    done: [
      {
        ...{ id, formId, formTitle, submittedAt, respondent },
        at,
        by: null,
        reply: { id: 'r', status: 'delivered', body: 'Hi' },
      },
    ],
  });
  // Newer news about the same reply wins over the optimistic copy.
  expect(apply(fresh, [act])).toEqual(fresh);
});
it('puts an undone person back where they were, before or after a refresh', () => {
  const undo = { to: 'waiting' as const, item: ben, index: 1 };
  expect(ids(apply(today(), [undo]).waiting)).toEqual(['asha', 'ben', 'cy']);
  const refreshed = today({ waiting: [asha, cy], waitingCount: 2 });
  const view = apply(refreshed, [undo]);
  expect(ids(view.waiting)).toEqual(['asha', 'ben', 'cy']);
  expect(view.waitingCount).toBe(3);
});
it('keeps Later in the order people come back', () => {
  const view = apply(today(), [
    { to: 'later', item: asha, index: 0, until: '2026-12-26T09:00:00.000Z' },
    { to: 'later', item: cy, index: 2, until: '2026-12-25T09:00:00.000Z' },
  ]);
  expect(ids(view.later)).toEqual(['cy', 'asha']);
  expect(ids(view.waiting)).toEqual(['ben']);
});
it('moves on to whoever takes the place of the person who left', () => {
  const list = [asha, ben, cy];
  expect(pick(list, { id: 'cy', index: 0 })).toEqual({ person: cy, index: 2 });
  expect(pick([asha, cy], { id: 'ben', index: 1 }).person).toBe(cy);
  expect(pick([asha, ben], { id: 'cy', index: 2 }).person).toBe(ben);
  expect(pick([], { id: 'asha', index: 0 })).toEqual({
    person: undefined,
    index: 0,
  });
});
it('starts with the person a link asked for, when they are still waiting', () => {
  const list = [asha, ben, cy],
    first = { id: null, index: 0 };
  expect(pick(list, first, 'cy')).toEqual({ person: cy, index: 2 });
  expect(pick(list, { id: 'cy', index: 2 }, 'asha').person).toBe(asha);
  // Answered since, or never in this list: carry on as usual, with no gap.
  expect(pick([asha, ben], first, 'cy')).toEqual({ person: asha, index: 0 });
  expect(pick(list, { id: 'ben', index: 1 }, 'nobody').person).toBe(ben);
  expect(pick([], first, 'cy')).toEqual({ person: undefined, index: 0 });
});
it('uses the reader’s own morning and midnight', () => {
  const evening = new Date(2026, 11, 31, 23, 30);
  expect(tomorrowMorning(evening)).toBe(
    new Date(2027, 0, 1, 9, 0).toISOString(),
  );
  expect(dayStart(evening)).toBe(new Date(2026, 11, 31).toISOString());
});
it('names a moment without a date when a day will do', () => {
  const now = new Date(2026, 11, 24, 15, 0);
  const until = (day: number, hour: number) =>
    dayTime(new Date(2026, 11, day, hour, 0).toISOString(), now, 'en-GB');
  expect(until(24, 18)).toBe('today at 18:00');
  expect(until(25, 9)).toBe('tomorrow at 09:00');
  expect(until(29, 9)).toBe('Tue 29 Dec at 09:00');
});
it('describes a reply only as far as is known', () => {
  const done = (status: 'pending' | 'accepted' | 'delivered' | 'complained') =>
    statusOf({ by: null, reply: { id: 'r', status, body: '' } });
  expect(done('pending')).toBe('Sending…');
  expect(done('accepted')).toBe('Sent');
  expect(done('delivered')).toBe('Delivered');
  expect(done('complained')).toBe('Marked as spam');
  expect(statusOf({ by: 'Mira', reply: null })).toBe('Done by Mira');
});
it('rounds the usual reply time to something a person would say', () => {
  expect(replyTime(0)).toBe('a minute');
  expect(replyTime(42)).toBe('42 minutes');
  expect(replyTime(61)).toBe('1 hour');
  expect(replyTime(60 * 5 + 40)).toBe('6 hours');
  expect(replyTime(60 * 50)).toBe('2 days');
});
