import { expect, it, vi } from 'vitest';
import type {
  AssistantBrief,
  BriefReceipt,
} from '@snapform/contracts/enquiry-assistant';
import { moodOf, readBrief, replyChoices, saying, sourcesOf } from './brief';
import type { Draft } from './brief';
const brief: AssistantBrief = {
  spam: false,
  summary: { text: 'Three salons want one booking app.', from: [0] },
  points: [],
  replies: [
    { intent: 'ask', body: 'Hi Priya,\n\nWho writes the text?' },
    { intent: 'call', body: 'Hi Priya,\n\nShall we talk?' },
  ],
};
const ask = 'Hi Priya,\n\nWho writes the text?\n\nAnanya',
  call = 'Hi Priya,\n\nShall we talk?\n\nAnanya';
const failed = { body: 'My first try.', certain: true };

it('fills the box with the first reply, signed by whoever sends it', () => {
  const { body, options } = replyChoices(
    { brief, failed: null },
    undefined,
    'Ananya',
  );
  expect(body).toBe(ask);
  expect(options).toEqual([
    { label: 'Ask what’s missing', body: ask, offerCall: false },
    { label: 'Suggest a call', body: call, offerCall: true },
  ]);
  expect(replyChoices({ brief, failed: null }, undefined, ' ').body).toBe(
    'Hi Priya,\n\nWho writes the text?',
  );
});
it('never replaces words someone typed, including nothing at all', () => {
  const item = { brief, failed: null };
  const typed = { id: 'a', body: 'Hello', own: 'Hello' };
  expect(replyChoices(item, typed, 'Ananya').body).toBe('Hello');
  const cleared = { id: 'a', body: '', own: '' };
  expect(replyChoices(item, cleared, 'Ananya').body).toBe('');
});
it('keeps typed words one press away after trying a ready reply', () => {
  const { body, options } = replyChoices(
    { brief, failed: null },
    { id: 'a', body: call, own: 'Hello' },
    'Ananya',
  );
  expect(body).toBe(call);
  expect(options.at(-1)).toMatchObject({
    label: 'Your version',
    body: 'Hello',
  });
});
it('offers a call with the reply that suggests one, until someone decides', () => {
  const first = { brief: { ...brief, replies: [brief.replies[1]] }, failed };
  const offers = (item: Parameters<typeof replyChoices>[0], draft?: Draft) =>
    replyChoices(item, draft, 'Ananya').offerCall;
  expect(offers({ ...first, failed: null })).toBe(true);
  expect(offers({ brief, failed: null })).toBe(false);
  expect(offers({ brief: null, failed: null })).toBe(false);
  // Their own earlier words were not about this suggestion.
  expect(offers(first)).toBe(false);
  const draft = { id: 'a', body: 'Hello' };
  expect(offers({ ...first, failed: null }, draft)).toBe(false);
  expect(offers({ brief, failed: null }, { ...draft, offerCall: true })).toBe(
    true,
  );
});
it('leaves the call behind when someone goes back to their own words', () => {
  const own = (body: string) =>
    replyChoices(
      { brief, failed: null },
      { id: 'a', body, own: 'Hello', offerCall: true },
      'Ananya',
    ).options.at(-1);
  expect(own(call)).toMatchObject({ body: 'Hello', offerCall: false });
  // Their own tick, on their own words, stays.
  expect(own('Hello')).toMatchObject({ offerCall: true });
});
it('starts from the words of a reply that failed', () => {
  const start = replyChoices({ brief, failed }, undefined, 'Ananya');
  expect(start.body).toBe('My first try.');
  expect(start.options).toHaveLength(3);
  const swapped = replyChoices(
    { brief, failed },
    { id: 'a', body: ask },
    'Ananya',
  );
  expect(swapped.options.at(-1)?.body).toBe('My first try.');
});
it('offers a choice only when there is one', () => {
  const single = { ...brief, replies: brief.replies.slice(0, 1) };
  const none = { brief: null, failed: null };
  const typed = { id: 'a', body: 'Hello', own: 'Hello' };
  expect(
    replyChoices({ brief: single, failed: null }, undefined, 'Ananya').options,
  ).toEqual([]);
  expect(replyChoices(none, typed, 'Ananya').options).toEqual([]);
  expect(
    replyChoices({ brief: single, failed: null }, typed, 'Ananya').options,
  ).toHaveLength(2);
});
it('shows only the answers that have words in them', () => {
  const rows = [
    { label: 'Plan', answer: 'An app', place: 'message' as const },
    { label: 'Text', answer: '', place: 'missing' as const },
  ];
  expect(sourcesOf([0, 1, 9], rows)).toEqual([rows[0]]);
});

const soon = () => Promise.resolve();
it('asks again while someone else is reading, then gives the brief', async () => {
  const answers: BriefReceipt[] = [
    { state: 'reading' },
    { state: 'reading' },
    { state: 'ready', brief },
  ];
  const wait = vi.fn((ms: number) =>
    ms > 5000 ? new Promise<void>(() => {}) : soon(),
  );
  expect(await readBrief(async () => answers.shift()!, wait)).toEqual(brief);
});
it('carries on without a brief when there is none, or the request fails', async () => {
  const wait = (ms: number) =>
    ms > 5000 ? new Promise<void>(() => {}) : soon();
  expect(await readBrief(async () => ({ state: 'none' }), wait)).toBeNull();
  expect(
    await readBrief(() => Promise.reject(new Error('offline')), wait),
  ).toBeNull();
});
it('says when the month’s readings are used up', async () => {
  const wait = (ms: number) =>
    ms > 5000 ? new Promise<void>(() => {}) : soon();
  expect(await readBrief(async () => ({ state: 'limit' }), wait)).toBe('limit');
});
it('stops waiting, and stops asking, when it takes too long', async () => {
  let release = () => {};
  const asked = vi.fn(async (): Promise<BriefReceipt> => ({
    state: 'reading',
  }));
  const wait = (ms: number) =>
    ms > 5000 ? soon() : new Promise<void>((done) => (release = done));
  expect(await readBrief(asked, wait)).toBeNull();
  release();
  await new Promise((done) => setTimeout(done));
  expect(asked).toHaveBeenCalledTimes(1);
});
it('gives Vicky the mood the brief calls for', () => {
  const brief = (kinds: AssistantBrief['points'][number]['kind'][]) => ({
    spam: false,
    summary: { text: 'A shop by May.', from: [0] },
    points: kinds.map((kind) => ({ kind, text: 'One point.', from: [0] })),
    replies: [],
  });
  expect(moodOf(null)).toBe('reading');
  expect(moodOf(brief(['fits', 'asks']))).toBe('ready');
  expect(moodOf(brief(['fits', 'missing']))).toBe('unsure');
  expect(moodOf(brief(['missing', 'concern']))).toBe('found');
  expect(moodOf({ ...brief(['fits']), spam: true })).toBe('found');
});

const person = {
  respondent: 'Priya',
  formTitle: 'Website enquiry',
  submittedAt: '2026-12-25T08:00:00.000Z',
  email: 'priya@example.invalid',
  failed: null,
  brief: null,
};
const noon = Date.parse('2026-12-25T10:00:00.000Z');
it('names the button after the reply it sends', () => {
  const send = (draft?: Draft) =>
    replyChoices({ brief, failed: null }, draft, 'Ananya').send;
  expect(send()).toBe('Ask what’s missing');
  expect(send({ id: 'a', body: call })).toBe('Suggest a call');
  expect(send({ id: 'a', body: 'My words.', own: 'My words.' })).toBe(
    'Send reply',
  );
  const answer = { ...brief, replies: [{ intent: 'answer', body: 'Yes.' }] };
  expect(
    replyChoices(
      { brief: answer as AssistantBrief, failed: null },
      undefined,
      '',
    ).send,
  ).toBe('Send answer');
  expect(replyChoices({ brief: null, failed: null }, undefined, '').send).toBe(
    'Send reply',
  );
});
it('leads with what Vicky found, and with the name when nothing was read', () => {
  const read = {
    ...brief,
    points: [
      {
        kind: 'concern' as const,
        text: 'Monday is sooner than you work.',
        from: [],
      },
      { kind: 'fits' as const, text: 'Shops are your work.', from: [] },
    ],
  };
  expect(saying({ ...person, brief: read }, false, noon)).toEqual({
    over: 'Priya · 2 hours ago',
    title: 'Three salons want one booking app.',
    sub: 'Monday is sooner than you work.',
    warn: false,
  });
  expect(saying(person, false, noon)).toEqual({
    title: 'Priya',
    sub: 'Website enquiry · 2 hours ago',
    warn: false,
  });
  expect(saying(person, true, noon).sub).toBe(
    'Vicky is reading their answers…',
  );
  expect(saying({ ...person, respondent: null }, false, noon).title).toBe(
    'No name given',
  );
});
it('puts a reply that failed, or spam, ahead of everything else', () => {
  const spam = { ...brief, spam: true };
  expect(saying({ ...person, brief: spam }, false, noon)).toMatchObject({
    // The headline already says what it looks like.
    sub: 'If this is a real client, reply as usual.',
    warn: true,
  });
  expect(saying({ ...person, brief: spam, failed }, false, noon)).toMatchObject(
    {
      sub: 'Your last reply didn’t reach priya@example.invalid. Check the address, or try another way to reach them.',
      warn: true,
    },
  );
  expect(
    saying({ ...person, failed: { body: '', certain: false } }, true, noon).sub,
  ).toBe(
    'We couldn’t confirm that your last reply was sent, so it may have arrived.',
  );
});
