import { expect, it } from 'vitest';
import { blockSchema, nextStepLink } from '@snapform/contracts/form';
import { saveDraftSchema } from '@snapform/contracts/draft';
import { decodeAnswer } from '@snapform/contracts/answers';
import { conditionSchema } from '@snapform/contracts/rules';
import { compileDefinition } from '@snapform/contracts/compile';
import { evaluateForm } from '@snapform/contracts/evaluate';
import { formFixture } from '../../../packages/contracts/test/form-fixture.ts';

it('validates native currency and Unicode contracts inside workerd', () => {
  const value = {
    id: crypto.randomUUID(),
    type: 'number',
    label: 'Budget',
    description: '',
    required: true,
    aiEnabled: false,
    unit: { kind: 'currency', code: 'INR' },
    min: 0,
  };
  expect(blockSchema.safeParse(value).success).toBe(true);
  const field = blockSchema.parse(value);
  if (field.type !== 'number') throw new Error('Expected a number field');
  expect(decodeAnswer(field, { state: 'value', value: '0' })).toEqual({
    ok: true,
    answer: { state: 'value', value: 0 },
  });
  expect(decodeAnswer(field, { state: 'not-applicable' }).ok).toBe(false);
  expect(
    blockSchema.safeParse({ ...value, unit: { kind: 'currency', code: 'ZZZ' } })
      .success,
  ).toBe(false);
  expect(blockSchema.safeParse({ ...value, label: '\ud800' }).success).toBe(
    false,
  );
});
it('rejects deep condition input without overflowing the Worker stack', () => {
  let condition: unknown = { op: 'answered', fieldId: crypto.randomUUID() };
  for (let i = 0; i < 10000; i++) condition = { op: 'not', condition };
  expect(conditionSchema.safeParse(condition).success).toBe(false);
});
it('compiles the same bounded definition fixture inside the Worker runtime', () => {
  const { definition, ids } = formFixture();
  expect(compileDefinition(definition).ok).toBe(true);
  const result = evaluateForm(definition, {
    [ids.budget]: { state: 'value', value: 0 },
    [ids.contact]: { state: 'value', value: 'qa@example.com' },
  });
  expect(result.ok && result.complete).toBe(true);
  if (result.ok) expect(result.values[ids.budget]).toBe(0);
});
it('holds a completion button to a checked https link inside workerd', () => {
  // The rule leans on the runtime's URL parser, so it is proven in this one.
  const safe: [string, string][] = [
    ['https://cal.com/priya', 'https://cal.com/priya'],
    ['https://Cal.COM', 'https://cal.com/'],
    [
      'https://bücher.example/bestellen',
      'https://xn--bcher-kva.example/bestellen',
    ],
  ];
  for (const [typed, kept] of safe) expect(nextStepLink(typed)).toBe(kept);
  for (const refused of [
    'http://cal.com/priya',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://cal.com@evil.example/',
    'https://203.0.113.7/pay',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://[2001:db8::1]/pay',
    'https://intranet/pay',
    'https:\\\\evil.example\\@cal.com',
    'https://cal.com/\npriya',
  ])
    expect(nextStepLink(refused)).toBeNull();
  const { definition } = formFixture();
  const withButton = (button: unknown) => ({
    operationId: crypto.randomUUID(),
    expectedRevision: 1,
    definition: {
      ...definition,
      endings: [{ ...definition.endings[0], button }],
    },
  });
  const book = { label: 'Book a call', url: 'https://cal.com/priya' };
  // Saving and publishing both read the button through the same contract.
  expect(saveDraftSchema.safeParse(withButton(book)).success).toBe(true);
  expect(compileDefinition(withButton(book).definition).ok).toBe(true);
  for (const button of [
    { ...book, url: 'javascript:alert(1)' },
    { ...book, url: 'https://Cal.COM' },
    { ...book, label: '' },
    { ...book, onclick: 'alert(1)' },
  ]) {
    expect(saveDraftSchema.safeParse(withButton(button)).success).toBe(false);
    expect(compileDefinition(withButton(button).definition).ok).toBe(false);
  }
});
it('saves and publishes only a brand colour clients can read, inside workerd', () => {
  const { definition } = formFixture();
  const coloured = (accent: unknown) => ({
    operationId: crypto.randomUUID(),
    expectedRevision: 1,
    definition: { ...definition, accent },
  });
  expect(saveDraftSchema.safeParse(coloured('#0f766e')).success).toBe(true);
  expect(compileDefinition(coloured('#0f766e').definition).ok).toBe(true);
  for (const accent of ['#ffd400', '#0F766E', 'teal', 'url(//evil.example)']) {
    expect(saveDraftSchema.safeParse(coloured(accent)).success).toBe(false);
    expect(compileDefinition(coloured(accent).definition).ok).toBe(false);
  }
});
