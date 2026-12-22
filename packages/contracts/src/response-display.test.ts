import { expect, it } from 'vitest';
import {
  emailAnswers,
  formatRelativeTime,
  formatResponseAnswer,
} from './response-display.ts';
import { formFixture } from '../test/form-fixture.ts';
it('preserves zero, explicit answer states and the labels in the published version', () => {
  const { definition, ids } = formFixture();
  const fields = definition.pages.flatMap((page) => page.blocks);
  const budget = fields.find((field) => field.type === 'number'),
    choice = fields.find((field) => field.type === 'single-choice'),
    text = fields.find((field) => field.type === 'long-text');
  if (!budget || !choice || !text) throw Error('Fixture fields required');
  expect(formatResponseAnswer(budget, { state: 'value', value: 0 })).toBe(
    'INR 0',
  );
  expect(
    formatResponseAnswer(choice, { state: 'value', value: ids.agency }),
  ).toBe('Agency');
  expect(
    formatResponseAnswer(text, {
      state: 'value',
      value: '<img src=x onerror=alert(1)>',
    }),
  ).toBe('<img src=x onerror=alert(1)>');
  for (const [state, expected] of [
    ['missing', 'Not answered'],
    ['blank', 'Left blank'],
    ['refused', 'Prefer not to answer'],
    ['not-applicable', 'Not applicable'],
  ] as const)
    expect(formatResponseAnswer(text, { state })).toBe(expected);
  expect(formatResponseAnswer(text, undefined)).toBe('Not answered');
});
it('formats choice arrays, booleans and number units without losing explicit false', () => {
  const { definition } = formFixture();
  const fields = definition.pages.flatMap((page) => page.blocks);
  const number = fields.find((field) => field.type === 'number'),
    choice = fields.find((field) => field.type === 'single-choice'),
    text = fields.find((field) => field.type === 'long-text');
  if (!number || !choice || !text) throw Error('Fixture fields required');
  expect(formatResponseAnswer(text, { state: 'value', value: false })).toBe(
    'No',
  );
  expect(formatResponseAnswer(text, { state: 'value', value: true })).toBe(
    'Yes',
  );
  expect(
    formatResponseAnswer(text, { state: 'value', value: ['a', 'b'] }),
  ).toBe('a\nb');
  expect(
    formatResponseAnswer(
      { ...number, unit: { kind: 'none' } },
      { state: 'value', value: 1.25 },
    ),
  ).toBe('1.25');
  expect(
    formatResponseAnswer(
      { ...number, unit: { kind: 'percent' } },
      { state: 'value', value: 0 },
    ),
  ).toBe('0%');
  expect(
    formatResponseAnswer(
      { ...number, unit: { kind: 'custom', label: 'hours' } },
      { state: 'value', value: 2 },
    ),
  ).toBe('2 hours');
  expect(
    formatResponseAnswer(
      {
        ...choice,
        type: 'multiple-choice',
        minSelections: 0,
        maxSelections: 2,
      },
      { state: 'value', value: choice.options.map((item) => item.id) },
    ),
  ).toBe('Agency\nStartup');
  expect(
    formatResponseAnswer(choice, { state: 'value', value: 'unknown' }),
  ).toBe('Unavailable choice');
});
it('describes submission times relative to now without future drift', () => {
  const now = Date.parse('2026-11-13T12:00:00Z');
  for (const [iso, expected] of [
    ['2026-11-13T11:59:31Z', 'just now'],
    ['2026-11-13T12:03:00Z', 'just now'],
    ['2026-11-13T11:58:00Z', '2 minutes ago'],
    ['2026-11-13T09:30:00Z', '2 hours ago'],
    ['2026-11-12T08:00:00Z', 'yesterday'],
    ['2026-11-01T12:00:00Z', 'last week'],
    ['2026-08-13T12:00:00Z', '3 months ago'],
    ['2024-11-13T12:00:00Z', '2 years ago'],
  ] as const)
    expect(formatRelativeTime(iso, now)).toBe(expected);
});
it('lists every question that applied, in form order, for the owner’s email', () => {
  const { definition, ids } = formFixture();
  expect(
    emailAnswers(definition, {
      [ids.kind]: { state: 'not-applicable' },
      [ids.budget]: { state: 'value', value: 50000 },
      [ids.detail]: { state: 'refused' },
      [ids.contact]: { state: 'value', value: 'client@example.invalid' },
    }),
  ).toEqual({
    rows: [
      { label: 'Budget', answer: 'INR 50,000' },
      { label: 'Context', answer: 'Prefer not to answer' },
      { label: 'Email', answer: 'client@example.invalid' },
    ],
    more: 0,
  });
  // Nothing stored for a question still shows that it was asked.
  expect(emailAnswers(definition, {}).rows).toContainEqual({
    label: 'Context',
    answer: 'Not answered',
  });
});
it('counts uploaded files in the email instead of naming or linking them', () => {
  const { definition } = formFixture();
  const id = crypto.randomUUID(),
    files = [crypto.randomUUID(), crypto.randomUUID()];
  definition.pages[0].blocks = [
    {
      id,
      type: 'file',
      label: 'Logo',
      description: '',
      required: false,
      aiEnabled: false,
      maxFiles: 3,
    },
  ];
  definition.pages.splice(1);
  const shown = (value: string[]) =>
    emailAnswers(definition, { [id]: { state: 'value', value } }).rows[0]
      .answer;
  expect(shown(files.slice(1))).toBe('1 file. Open the response to see it.');
  expect(shown(files)).toBe('2 files. Open the response to see them.');
});
it('cuts long answers and long responses before mail clients clip the message', () => {
  const { definition, ids } = formFixture();
  const long = emailAnswers(definition, {
    [ids.detail]: { state: 'value', value: '😀'.repeat(5000) },
  }).rows.find((row) => row.label === 'Context');
  expect(long?.answer).toBe(
    `${'😀'.repeat(2000)}… (cut short, open the response for the rest)`,
  );
  const exact = 'x'.repeat(2000);
  expect(
    emailAnswers(definition, {
      [ids.detail]: { state: 'value', value: exact },
    }).rows,
  ).toContainEqual({ label: 'Context', answer: exact });
  const base = definition.pages[0].blocks.find(
    (block) => block.type === 'long-text',
  );
  if (!base) throw Error('Fixture field required');
  const blocks = Array.from({ length: 100 }, (_, index) => ({
    ...base,
    id: crypto.randomUUID(),
    label: `Question ${index + 1}`,
  }));
  definition.pages[0].blocks = blocks;
  definition.pages.splice(1);
  const few = emailAnswers(definition, {});
  expect(few.rows).toHaveLength(60);
  expect(few.more).toBe(40);
  const heavy = emailAnswers(
    definition,
    Object.fromEntries(
      blocks.map((block) => [block.id, { state: 'value', value: exact }]),
    ),
  );
  expect(heavy.rows.length + heavy.more).toBe(100);
  expect(heavy.rows[0].answer).toBe(exact);
  expect(
    heavy.rows.reduce(
      (sum, row) => sum + row.label.length + row.answer.length,
      0,
    ),
  ).toBeLessThanOrEqual(20000);
});
