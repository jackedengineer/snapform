import { describe, expect, it } from 'vitest';
import { applyOperations, keysFor, parseOperation } from './form-operations.ts';
import type { FormOperation } from './form-operations.ts';
import { compileDefinition } from './compile.ts';
import { formFixture } from '../test/form-fixture.ts';

const ops = (...lines: string[]) =>
  lines.map((line) => {
    const parsed = parseOperation(line);
    if (!parsed.ok) throw new Error(`${parsed.reason}: ${line}`);
    return parsed.operation;
  });
const apply = (operations: FormOperation[]) => {
  const { definition, ids } = formFixture();
  const keys = keysFor(definition);
  return { ids, keys, result: applyOperations(definition, keys, operations) };
};

describe('parseOperation', () => {
  it('reads one operation per line', () => {
    const parsed = parseOperation(
      '{"op":"add","key":"q9","page":"p1","type":"email","label":"Email"}',
    );
    expect(parsed).toEqual({
      ok: true,
      operation: {
        op: 'add',
        key: 'q9',
        page: 'p1',
        type: 'email',
        label: 'Email',
      },
    });
  });

  it('rejects text that is not JSON, unknown operations and extra fields', () => {
    expect(parseOperation('Sure! Here is your form:')).toEqual({
      ok: false,
      reason: 'NOT_JSON',
    });
    expect(parseOperation('{"op":"publish"}')).toEqual({
      ok: false,
      reason: 'UNKNOWN_SHAPE',
    });
    expect(
      parseOperation('{"op":"remove","question":"q1","url":"https://x.io"}'),
    ).toEqual({ ok: false, reason: 'UNKNOWN_SHAPE' });
  });

  it('refuses file questions and keys that are not short keys', () => {
    expect(
      parseOperation(
        '{"op":"add","key":"q9","page":"p1","type":"file","label":"Brief"}',
      ).ok,
    ).toBe(false);
    expect(parseOperation('{"op":"remove","question":"../q1"}').ok).toBe(false);
  });

  it('ignores blank lines and over-long lines', () => {
    expect(parseOperation('   ')).toEqual({ ok: false, reason: 'EMPTY' });
    expect(parseOperation('x'.repeat(5000))).toEqual({
      ok: false,
      reason: 'TOO_LONG',
    });
  });
});

describe('keysFor', () => {
  it('names pages, questions and endings in reading order', () => {
    const { definition, ids } = formFixture();
    expect(keysFor(definition)).toEqual({
      p1: ids.first,
      q1: ids.kind,
      q2: ids.budget,
      q3: ids.detail,
      p2: ids.second,
      q4: ids.contact,
      e1: ids.ending,
    });
  });
});

describe('applyOperations', () => {
  it('adds questions with real identities and leaves the input untouched', () => {
    const { definition } = formFixture();
    const before = structuredClone(definition);
    const keys = keysFor(definition);
    const result = applyOperations(
      definition,
      keys,
      ops(
        '{"op":"add","key":"q5","page":"p1","after":"q1","type":"single-choice","label":"Timeline","options":["This month","Next quarter"]}',
        '{"op":"add","key":"q6","page":"p2","type":"short-text","label":"Your name","required":false}',
      ),
    );
    expect(definition).toEqual(before);
    const [first, second] = result.definition.pages;
    expect(first.blocks.map((block) => block.id)).toEqual([
      keys.q1,
      result.keys.q5,
      keys.q2,
      keys.q3,
    ]);
    const timeline = first.blocks[1];
    expect(timeline).toMatchObject({
      type: 'single-choice',
      label: 'Timeline',
      required: true,
      aiEnabled: false,
    });
    if (timeline.type === 'single-choice')
      expect(timeline.options.map((option) => option.label)).toEqual([
        'This month',
        'Next quarter',
      ]);
    expect(second.blocks.at(-1)).toMatchObject({
      type: 'short-text',
      required: false,
      minLength: 0,
      maxLength: 500,
    });
    expect(result.changed).toEqual([result.keys.q5, result.keys.q6]);
    expect(compileDefinition(result.definition).ok).toBe(true);
  });

  it('edits in place and keeps the identity of choices that stay', () => {
    const { ids, result } = apply(
      ops(
        '{"op":"edit","question":"q1","label":"What kind of business?","options":["Startup","Agency","Consultancy"]}',
      ),
    );
    const block = result.definition.pages[0].blocks[0];
    expect(block.id).toBe(ids.kind);
    if (block.type !== 'single-choice') throw new Error('type changed');
    expect(block.label).toBe('What kind of business?');
    expect(block.options.map((option) => option.id).slice(0, 2)).toEqual([
      ids.startup,
      ids.agency,
    ]);
    expect(result.changed).toEqual([ids.kind]);
  });

  it('changes a question type with sensible defaults', () => {
    const { ids, result } = apply(
      ops(
        '{"op":"edit","question":"q2","type":"single-choice","options":["Under ₹50,000","₹50,000–2 lakh","Over 2 lakh"]}',
      ),
    );
    const block = result.definition.pages[0].blocks[1];
    expect(block).toMatchObject({
      id: ids.budget,
      type: 'single-choice',
      label: 'Budget',
      required: true,
    });
    expect(compileDefinition(result.definition).ok).toBe(true);
  });

  it('sets a currency on number questions', () => {
    const { result } = apply(
      ops('{"op":"edit","question":"q2","currency":"USD"}'),
    );
    expect(result.definition.pages[0].blocks[1]).toMatchObject({
      unit: { kind: 'currency', code: 'USD' },
    });
  });

  it('moves questions across pages and removes them with their rules', () => {
    const { definition, ids } = formFixture();
    definition.rules = [
      {
        id: crypto.randomUUID(),
        priority: 0,
        condition: { op: 'answered', fieldId: ids.detail },
        action: { type: 'show', fieldId: ids.budget },
      },
    ];
    const result = applyOperations(
      definition,
      keysFor(definition),
      ops(
        '{"op":"move","question":"q4","page":"p1","after":"start"}',
        '{"op":"remove","question":"q3"}',
      ),
    );
    expect(result.definition.pages[0].blocks.map((block) => block.id)).toEqual([
      ids.contact,
      ids.kind,
      ids.budget,
    ]);
    expect(result.definition.rules).toEqual([]);
    expect(result.droppedRules).toBe(1);
    expect(compileDefinition(result.definition).ok).toBe(true);
  });

  it('adds, renames and removes pages but never the last one', () => {
    const { result } = apply(
      ops(
        '{"op":"add_page","key":"p3","title":"Timing","after":"p1"}',
        '{"op":"page","page":"p2","title":"About you"}',
        '{"op":"remove_page","page":"p1"}',
        '{"op":"remove_page","page":"p3"}',
        '{"op":"remove_page","page":"p2"}',
      ),
    );
    expect(result.definition.pages.map((page) => page.title)).toEqual([
      'About you',
    ]);
    expect(result.skipped).toEqual([{ index: 4, reason: 'LIMIT' }]);
  });

  it('rewrites the form title and the ending without a button', () => {
    const { ids, result } = apply(
      ops(
        '{"op":"form","title":"Wedding enquiry","description":"A few details first."}',
        '{"op":"ending","ending":"e1","title":"Thank you","description":"Your details are with us."}',
      ),
    );
    expect(result.definition.title).toBe('Wedding enquiry');
    expect(result.definition.endings[0]).toEqual({
      id: ids.ending,
      title: 'Thank you',
      description: 'Your details are with us.',
    });
  });

  it('collects notes without changing the form', () => {
    const { result } = apply(
      ops('{"op":"note","kind":"left_out","text":"Online payment"}'),
    );
    expect(result.notes).toEqual([
      { kind: 'left_out', text: 'Online payment' },
    ]);
    expect(result.changed).toEqual([]);
  });
});

describe('applyOperations refuses', () => {
  it.each([
    ['https://pay.example.com', 'Pay at https://pay.example.com'],
    ['www.', 'See www.example.in first'],
    ['bare domain', 'Book at studio-name.com'],
  ])('links (%s)', (_name, label) => {
    const { result } = apply([
      { op: 'add', key: 'q9', page: 'p1', type: 'short-text', label },
    ]);
    expect(result.skipped).toEqual([{ index: 0, reason: 'LINK' }]);
    expect(result.definition.pages[0].blocks).toHaveLength(3);
  });

  it.each([
    'Your password',
    'Enter the OTP we sent you',
    'Card number',
    'CVV',
    'Bank account number and IFSC',
    'Aadhaar number',
    'PAN number',
    'UPI PIN',
    'Passport number',
  ])('sensitive questions: %s', (label) => {
    const { result } = apply([
      { op: 'add', key: 'q9', page: 'p1', type: 'short-text', label },
    ]);
    expect(result.skipped).toEqual([{ index: 0, reason: 'SENSITIVE' }]);
  });

  it('but keeps ordinary questions that look close', () => {
    const { result } = apply(
      ops(
        '{"op":"add","key":"q9","page":"p2","type":"short-text","label":"PIN code"}',
        '{"op":"add","key":"q10","page":"p2","type":"short-text","label":"Which bank do you work with?"}',
      ),
    );
    expect(result.skipped).toEqual([]);
  });

  it('unknown keys, taken keys and limits', () => {
    const { result } = apply([
      { op: 'remove', question: 'q42' },
      { op: 'add', key: 'q1', page: 'p1', type: 'email', label: 'Email' },
      {
        op: 'add',
        key: 'q9',
        page: 'p1',
        type: 'single-choice',
        label: 'Pick one',
      },
      { op: 'add', key: 'p1', page: 'p1', type: 'email', label: 'Email' },
    ]);
    expect(result.skipped).toEqual([
      { index: 0, reason: 'UNKNOWN_KEY' },
      { index: 1, reason: 'KEY_TAKEN' },
      { index: 2, reason: 'LIMIT' },
      { index: 3, reason: 'UNKNOWN_SHAPE' },
    ]);
  });

  it('more than 60 operations in one change', () => {
    const many: FormOperation[] = Array.from({ length: 61 }, () => ({
      op: 'note',
      kind: 'assumed',
      text: 'x',
    }));
    expect(apply(many).result.skipped).toEqual([
      { index: 60, reason: 'LIMIT' },
    ]);
  });
});

describe('applyOperations covers every question type', () => {
  it('adds headings, help text, multiple choice, dates, numbers and acknowledgments', () => {
    const { result } = apply(
      ops(
        '{"op":"add","key":"q5","page":"p2","type":"heading","label":"About you"}',
        '{"op":"add","key":"q6","page":"p2","type":"help","label":"Help","description":"Takes two minutes."}',
        '{"op":"add","key":"q7","page":"p2","type":"multiple-choice","label":"Which events?","options":["Haldi","Wedding","Reception"]}',
        '{"op":"add","key":"q8","page":"p2","type":"date","label":"Wedding date"}',
        '{"op":"add","key":"q9","page":"p2","type":"number","label":"Guests","currency":"INR"}',
        '{"op":"add","key":"q10","page":"p2","type":"acknowledgment","label":"I agree to be contacted"}',
        '{"op":"add","key":"q11","page":"p2","type":"long-text","label":"Anything else?","required":false}',
      ),
    );
    const blocks = result.definition.pages[1].blocks.slice(1);
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'help',
      'multiple-choice',
      'date',
      'number',
      'acknowledgment',
      'long-text',
    ]);
    expect(blocks[0]).toMatchObject({ text: 'About you' });
    expect(blocks[1]).toMatchObject({ text: 'Takes two minutes.' });
    expect(blocks[2]).toMatchObject({ minSelections: 0, maxSelections: 3 });
    expect(blocks[6]).toMatchObject({ maxLength: 5000, required: false });
    expect(compileDefinition(result.definition).ok).toBe(true);
  });

  it('keeps settings that an edit does not touch', () => {
    const { definition } = formFixture();
    const keys = keysFor(definition);
    const first = applyOperations(
      definition,
      keys,
      ops('{"op":"add","key":"q5","page":"p1","type":"date","label":"Start"}'),
    );
    const second = applyOperations(
      first.definition,
      first.keys,
      ops(
        '{"op":"edit","question":"q2","label":"Budget in rupees"}',
        '{"op":"edit","question":"q3","required":true}',
        '{"op":"edit","question":"q5","description":"Roughly is fine."}',
        '{"op":"edit","question":"q1","type":"multiple-choice"}',
      ),
    );
    const [kind, budget, detail, start] = second.definition.pages[0].blocks;
    expect(budget).toMatchObject({
      label: 'Budget in rupees',
      unit: { kind: 'currency', code: 'INR' },
      min: 0,
    });
    expect(detail).toMatchObject({ required: true, maxLength: 10000 });
    expect(start).toMatchObject({
      type: 'date',
      description: 'Roughly is fine.',
    });
    expect(kind).toMatchObject({ type: 'multiple-choice', maxSelections: 2 });
  });

  it('turns a heading into a question and back', () => {
    const { result } = apply(
      ops(
        '{"op":"add","key":"q5","page":"p1","after":"start","type":"heading","label":"Your project"}',
        '{"op":"edit","question":"q5","type":"short-text"}',
        '{"op":"edit","question":"q4","type":"help"}',
      ),
    );
    expect(result.definition.pages[0].blocks[0]).toMatchObject({
      type: 'short-text',
      label: 'Your project',
    });
    expect(result.definition.pages[1].blocks[0]).toMatchObject({
      type: 'help',
    });
  });
});

describe('applyOperations skips', () => {
  it('references that do not resolve', () => {
    const { result } = apply([
      { op: 'add_page', key: 'p1', title: 'Again' },
      { op: 'add_page', key: 'p5', title: 'Late', after: 'p9' },
      { op: 'page', page: 'p9', title: 'Nowhere' },
      { op: 'remove_page', page: 'p9' },
      { op: 'add', key: 'q9', page: 'p9', type: 'email', label: 'Email' },
      {
        op: 'add',
        key: 'q9',
        page: 'p1',
        after: 'q42',
        type: 'email',
        label: 'Email',
      },
      { op: 'edit', question: 'q42', label: 'Nothing' },
      { op: 'move', question: 'q42' },
      { op: 'move', question: 'q1', page: 'p9' },
      { op: 'move', question: 'q1', after: 'q42' },
      { op: 'ending', ending: 'e9', title: 'Bye' },
      { op: 'edit', question: 'q1', options: [] },
    ]);
    expect(result.skipped.map((item) => item.reason)).toEqual([
      'KEY_TAKEN',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'UNKNOWN_KEY',
      'LIMIT',
    ]);
  });

  it('pages and questions past the form limits', () => {
    const pages: FormOperation[] = Array.from({ length: 9 }, (_, i) => ({
      op: 'add_page',
      key: `p${i + 3}`,
      title: 'More',
    }));
    const questions: FormOperation[] = Array.from({ length: 47 }, (_, i) => ({
      op: 'add',
      key: `q${i + 5}`,
      page: 'p1',
      type: 'email',
      label: 'Email',
    }));
    const { result } = apply([...pages, ...questions]);
    expect(result.definition.pages).toHaveLength(10);
    expect(result.skipped).toEqual([
      { index: 8, reason: 'LIMIT' },
      { index: 55, reason: 'LIMIT' },
    ]);
  });
});

describe('rules after a change', () => {
  it('keep rules whose targets survive and drop the rest', () => {
    const { definition, ids } = formFixture();
    const rule = (
      condition: import('./rules.ts').Condition,
      action: import('./rules.ts').Rule['action'],
    ) => ({ id: crypto.randomUUID(), priority: 0, condition, action });
    definition.rules = [
      rule(
        { op: 'eq', fieldId: ids.kind, value: ids.agency },
        { type: 'go-to', fromPageId: ids.first, pageId: ids.second },
      ),
      rule(
        {
          op: 'and',
          conditions: [
            { op: 'not', condition: { op: 'unanswered', fieldId: ids.budget } },
            { op: 'gte', fieldId: ids.budget, value: 1000 },
          ],
        },
        { type: 'end', fromPageId: ids.first, endingId: ids.ending },
      ),
      rule(
        { op: 'eq', fieldId: ids.kind, value: ids.startup },
        { type: 'show', fieldId: ids.detail },
      ),
      rule(
        { op: 'eq', fieldId: ids.detail, value: 'urgent' },
        { type: 'show', fieldId: ids.contact },
      ),
    ];
    const result = applyOperations(
      definition,
      keysFor(definition),
      ops('{"op":"edit","question":"q1","options":["Agency","Freelancer"]}'),
    );
    expect(result.definition.rules.map((item) => item.id)).toEqual([
      definition.rules[0].id,
      definition.rules[1].id,
      definition.rules[3].id,
    ]);
    expect(result.droppedRules).toBe(1);
  });

  it('drop rules on a question whose type changed', () => {
    const { definition, ids } = formFixture();
    definition.rules = [
      {
        id: crypto.randomUUID(),
        priority: 0,
        condition: { op: 'gte', fieldId: ids.budget, value: 1 },
        action: { type: 'show', fieldId: ids.detail },
      },
    ];
    const result = applyOperations(
      definition,
      keysFor(definition),
      ops(
        '{"op":"edit","question":"q2","type":"single-choice","options":["Low","High"]}',
      ),
    );
    expect(result.definition.rules).toEqual([]);
  });
});
