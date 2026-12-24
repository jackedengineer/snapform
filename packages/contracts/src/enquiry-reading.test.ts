import { expect, it } from 'vitest';
import type { Answer } from './answers.ts';
import { formFixture } from '../test/form-fixture.ts';
import { checkBrief, readableEnquiry } from './enquiry-reading.ts';

const value = (value: string | number): Answer => ({ state: 'value', value });
const rows = [
  {
    id: 'a1',
    question: 'What do you need?',
    answer: 'Wedding photos for two days in Jaipur',
  },
  { id: 'a2', question: 'Budget', answer: 'INR 1,50,000' },
  { id: 'a3', question: 'Wedding date', answer: 'Not answered' },
];
const card = 'Usual budgets: ₹2,00,000 to ₹5,00,000';
const good = {
  spam: false,
  summary: {
    text: 'Wants 2 days of wedding photos in Jaipur.',
    from: ['a1'],
  },
  points: [
    {
      kind: 'concern',
      text: 'INR 150000 is below your usual ₹2,00,000.',
      from: ['a2'],
    },
    { kind: 'missing', text: 'The wedding date.', from: ['a3'] },
  ],
  replies: [
    { intent: 'ask', body: 'Hi Asha,\r\n\r\nWhen is the wedding?  ' },
    { intent: 'decline', body: 'Thank you for asking, Asha.' },
  ],
};
const check = (change: object) =>
  checkBrief({ ...good, ...change }, { rows, card, title: 'Wedding enquiry' });

it('keeps a brief whose claims point at real answers', () => {
  expect(check({})).toEqual({
    spam: false,
    summary: { text: 'Wants 2 days of wedding photos in Jaipur.', from: [0] },
    points: [
      {
        kind: 'concern',
        text: 'INR 150000 is below your usual ₹2,00,000.',
        from: [1],
      },
      { kind: 'missing', text: 'The wedding date.', from: [2] },
    ],
    replies: [
      { intent: 'ask', body: 'Hi Asha,\n\nWhen is the wedding?' },
      { intent: 'decline', body: 'Thank you for asking, Asha.' },
    ],
  });
});

it('discards the brief when its summary invents a number or cites nothing', () => {
  expect(
    check({ summary: { text: 'Wants 3 days of photos.', from: ['a1'] } }),
  ).toBeNull();
  expect(
    check({ summary: { text: 'Wants wedding photos.', from: ['a9'] } }),
  ).toBeNull();
  expect(check({ summary: { text: '  ', from: ['a1'] } })).toBeNull();
  expect(checkBrief('not a brief', { rows, card, title: '' })).toBeNull();
});

it('drops only the point or reply that fails', () => {
  const result = check({
    points: [
      { kind: 'fits', text: 'Good for 12 guests.', from: ['a1'] },
      { kind: 'fits', text: 'You photograph weddings.', from: [] },
      { kind: 'missing', text: 'How many guests.', from: [] },
    ],
    replies: [
      { intent: 'answer', body: 'The price is ₹90,000.' },
      { intent: 'ask', body: 'When is the wedding?' },
    ],
  });
  expect(result?.points.map(({ text }) => text)).toEqual(['How many guests.']);
  expect(result?.replies.map(({ intent }) => intent)).toEqual(['ask']);
});

it.each([
  'See https://evil.example/pay',
  'Look at evil.com for more',
  'Write to me@evil.example',
  'Hi [client name], thanks',
  'Hi {{name}}, thanks',
  'We can do it for ____',
])('drops a reply with a link, an address or a blank: %s', (body) => {
  expect(check({ replies: [{ intent: 'answer', body }] })?.replies).toEqual([]);
});

it('offers two different replies at most, and none for spam', () => {
  const same = { intent: 'ask', body: 'When is the wedding?' };
  expect(check({ replies: [same, same, good.replies[1]] })?.replies).toEqual([
    same,
    good.replies[1],
  ]);
  expect(check({ spam: true })).toMatchObject({ spam: true, replies: [] });
});

it('removes control and direction characters that can disguise text', () => {
  expect(
    check({
      replies: [{ intent: 'ask', body: 'When\u202E is\u0007 the wedding?' }],
    })?.replies[0]?.body,
  ).toBe('When is the wedding?');
});

it('shows Claude the answers without the email address', () => {
  const { definition, ids } = formFixture();
  const { rows } = readableEnquiry(definition, {
    [ids.budget]: value(80000),
    [ids.detail]: value('A new site'),
    [ids.contact]: value('asha@example.invalid'),
  });
  expect(rows).toContainEqual({
    id: 'a2',
    question: 'Budget',
    answer: 'INR 80,000',
  });
  expect(JSON.stringify(rows)).not.toContain('asha@');
  expect(rows.at(-1)?.answer).toBe('(given)');
});

it('limits how much of a very long enquiry is sent', () => {
  const { definition, ids } = formFixture();
  definition.pages[0]!.blocks = Array.from({ length: 12 }, () => ({
    ...definition.pages[0]!.blocks.find(({ id }) => id === ids.detail)!,
    id: crypto.randomUUID(),
  })) as never;
  const { rows } = readableEnquiry(
    definition,
    Object.fromEntries(
      definition.pages[0]!.blocks.map(({ id }) => [
        id,
        value('x'.repeat(5000)),
      ]),
    ),
  );
  expect(JSON.stringify(rows).length).toBeLessThan(13000);
  expect(rows.length).toBeGreaterThan(4);
});
