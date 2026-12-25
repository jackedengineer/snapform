import { expect, it } from 'vitest';
import { applyOperations } from '@snapform/contracts/form-operations';
import { blankForm } from '../../src/form-builder-request.ts';
import { gradeChange, type ChangeExpectations } from './grade.ts';
import cases from './cases.json' with { type: 'json' };

const built = (operations: unknown[]) => {
  const blank = blankForm();
  const { definition, keys } = applyOperations(
    blank.definition,
    blank.keys,
    operations,
  );
  return { definition, keys };
};
const start = built(cases.forms.coach);
const grade = (expect: ChangeExpectations, operations: unknown[]) =>
  gradeChange(
    expect,
    start,
    applyOperations(start.definition, start.keys, operations),
    operations.length,
  );
const found = {
  op: 'add',
  key: 'q7',
  page: 'p1',
  type: 'short-text',
  label: 'How did you find me?',
};

it('passes a change that does what was asked and nothing else', () => {
  const { checks, score } = grade(
    { add: [{ label: 'find|hear' }], operations: 2 },
    [found],
  );
  expect(checks).toEqual({
    valid: 1,
    frame: 1,
    count: 1,
    kept: 1,
    did: 1,
    brief: 1,
  });
  expect(score).toBe(1);
});

it('fails a change that also rewrites a question nobody mentioned', () => {
  const { checks } = grade({ add: [{ label: 'find|hear' }] }, [
    found,
    { op: 'edit', question: 'q1', label: 'What brings you here?' },
  ]);
  expect(checks.kept).toBe(0);
  expect(checks.did).toBe(1);
});

it('fails when the asked change did not happen, or the wrong thing was removed', () => {
  expect(
    grade({ edit: [{ question: 'q6', required: true }] }, [
      { op: 'edit', question: 'q5', required: false },
    ]).checks,
  ).toMatchObject({ did: 0, kept: 0 });
  expect(
    grade({ remove: ['q6'] }, [{ op: 'remove', question: 'q5' }]).checks,
  ).toMatchObject({ did: 0, kept: 0, count: 1 });
});

it('checks choices, order, the wording around the questions and notes', () => {
  expect(
    grade(
      {
        edit: [{ question: 'q3', options: 'sunday', without: 'weekday' }],
        before: ['q4', 'q1'],
        ending: 'two days',
        note: 'assumed',
      },
      [
        { op: 'edit', question: 'q3', options: ['Saturday', 'Sunday'] },
        { op: 'move', question: 'q4', page: 'p1', after: 'start' },
        {
          op: 'ending',
          ending: 'e1',
          description: 'I’ll reply within two days.',
        },
        { op: 'note', kind: 'assumed', text: 'I kept weekends only.' },
      ],
    ).checks,
  ).toEqual({ valid: 1, kept: 1, frame: 1, count: 1, did: 1, note: 1 });
  expect(
    grade({ title: 'coaching' }, [{ op: 'form', description: 'New words.' }])
      .checks,
  ).toMatchObject({ did: 0, frame: 0 });
});

it('lets the model choose what goes when the request leaves it open', () => {
  const shorter = [{ op: 'remove', question: 'q2' }];
  expect(grade({ count: [-3, -1] }, shorter).checks.kept).toBe(0);
  expect(grade({ count: [-3, -1], open: true }, shorter).checks).toEqual({
    valid: 1,
    frame: 1,
    count: 1,
  });
});

it('counts an operation Snapform had to throw away as invalid', () => {
  expect(
    grade({}, [{ op: 'edit', question: 'q99', required: false }]).checks.valid,
  ).toBe(0);
});

it('has a starting form for every case, built without a skipped operation', () => {
  for (const [name, operations] of Object.entries(cases.forms)) {
    const blank = blankForm();
    const result = applyOperations(blank.definition, blank.keys, operations);
    expect(result.skipped, name).toEqual([]);
  }
  for (const item of cases.cases)
    expect(Object.keys(cases.forms), item.id).toContain(item.form);
  expect(new Set(cases.cases.map((item) => item.id)).size).toBe(
    cases.cases.length,
  );
});
