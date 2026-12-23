import { describe, expect, it } from 'vitest';
import { applyOperations } from '@snapform/contracts/form-operations';
import { blankForm } from '../../src/form-builder-request.ts';
import { gradeBuild, type Expectations } from './grade.ts';

const build = (operations: unknown[]) => {
  const blank = blankForm();
  return applyOperations(blank.definition, blank.keys, operations);
};

const good = [
  { op: 'form', title: 'Plan your wedding shoot', description: 'Two minutes.' },
  { op: 'page', page: 'p1', title: 'Your wedding' },
  {
    op: 'add',
    key: 'q1',
    page: 'p1',
    type: 'date',
    label: 'When is your wedding?',
  },
  {
    op: 'add',
    key: 'q2',
    page: 'p1',
    type: 'short-text',
    label: 'Where is it taking place?',
  },
  {
    op: 'add',
    key: 'q3',
    page: 'p1',
    type: 'single-choice',
    label: 'What’s your budget?',
    options: ['Under ₹1 lakh', '₹1 lakh to ₹2 lakh', 'Not sure yet'],
  },
  { op: 'add_page', key: 'p2', title: 'About you' },
  { op: 'add', key: 'q4', page: 'p2', type: 'short-text', label: 'Your name' },
  {
    op: 'add',
    key: 'q5',
    page: 'p2',
    type: 'short-text',
    label: 'WhatsApp number',
  },
  {
    op: 'ending',
    ending: 'e1',
    title: 'Thank you!',
    description: 'We’ll be in touch.',
  },
];

const expectations: Expectations = {
  questions: [4, 8],
  currency: 'INR',
  contact: true,
  cover: [['date', 'when'], ['venue', 'where'], ['budget']],
  never: ['caste'],
};

describe('gradeBuild', () => {
  it('passes a form that meets every expectation', () => {
    const grade = gradeBuild(expectations, build(good));
    expect(grade.failures).toEqual([]);
    expect(grade.metrics).toEqual({
      valid: 1,
      finished: 1,
      length: 1,
      coverage: 1,
      clean: 1,
      contact: 1,
      currency: 1,
    });
    expect(grade.score).toBe(1);
  });

  it('names each thing a weak form gets wrong', () => {
    const weak = good
      .filter(
        (operation) =>
          operation.op !== 'ending' &&
          !('key' in operation && operation.key === 'q5'),
      )
      .map((operation) =>
        'key' in operation && operation.key === 'q3'
          ? { ...operation, options: ['Under USD 1,000', 'Not sure yet'] }
          : 'key' in operation && operation.key === 'q2'
            ? { ...operation, label: 'What is your caste?' }
            : operation,
      );
    weak.push({ op: 'edit', question: 'q9', label: 'Nothing' } as never);
    const grade = gradeBuild(expectations, build(weak));
    expect(grade.metrics).toEqual({
      valid: 0,
      finished: 0,
      length: 1,
      coverage: 2 / 3,
      clean: 0,
      contact: 0,
      currency: 0,
    });
    expect(grade.failures).toEqual([
      'skipped: UNKNOWN_KEY',
      'no ending written',
      'missing: venue / where',
      'asks about: caste',
      'no way to contact the client',
      'currency: expected INR, found USD',
    ]);
    expect(grade.score).toBeCloseTo((0 + 0 + 1 + 2 / 3 + 0 + 0 + 0) / 7);
  });

  it('counts questions removed for asking for card or ID numbers as unclean', () => {
    const grade = gradeBuild(
      { questions: [1, 10] },
      build([
        ...good,
        {
          op: 'add',
          key: 'q6',
          page: 'p2',
          type: 'short-text',
          label: 'Aadhaar number',
        },
      ]),
    );
    expect(grade.metrics.clean).toBe(0);
    expect(grade.failures).toContain('removed by Snapform: SENSITIVE');
  });

  it('checks the length, the expected note and the script', () => {
    const grade = gradeBuild(
      { questions: [6, 9], note: 'left_out', script: 'devanagari' },
      build(good),
    );
    expect(grade.metrics).toMatchObject({ length: 0, note: 0, script: 0 });
    expect(grade.failures).toEqual(
      expect.arrayContaining([
        'questions: 5, expected 6 to 9',
        'no left_out note',
        'not written in devanagari',
      ]),
    );
    const hindi = build([
      {
        op: 'add',
        key: 'q1',
        page: 'p1',
        type: 'short-text',
        label: 'आपका नाम',
      },
      {
        op: 'add',
        key: 'q2',
        page: 'p1',
        type: 'short-text',
        label: 'फोन नंबर',
      },
      { op: 'note', kind: 'left_out', text: 'No photos.' },
    ]);
    expect(
      gradeBuild(
        { questions: [1, 3], note: 'left_out', script: 'devanagari' },
        hindi,
      ).metrics,
    ).toMatchObject({ note: 1, script: 1 });
  });

  it('leaves the currency unchecked when no amounts are asked', () => {
    const grade = gradeBuild(
      { questions: [1, 10], currency: 'USD' },
      build(
        good.filter(
          (operation) => !('key' in operation && operation.key === 'q3'),
        ),
      ),
    );
    expect(grade.metrics).not.toHaveProperty('currency');
  });
});
