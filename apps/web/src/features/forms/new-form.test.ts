import { expect, it } from 'vitest';
import { blockSchema, formDefinitionSchema } from '@snapform/contracts/form';
import type { Block } from '@snapform/contracts/form';
import { compileDefinition } from '@snapform/contracts/compile';
import {
  blockNames,
  newBlock,
  changeKind,
  newBlankDefinition,
  deletedNote,
  duplicateBlock,
  questionNumbers,
  insertOption,
  removeOption,
} from './new-form';
it('adds an empty option after the one being edited and stops at twenty', () => {
  const block = newBlock('single-choice');
  if (block.type !== 'single-choice') throw new Error('Expected choices');
  const next = insertOption(block, block.options[0].id);
  if (!next) throw new Error('Expected another option');
  expect(next.block.options.map((option) => option.label)).toEqual([
    'Option 1',
    '',
    'Option 2',
  ]);
  expect(next.block.options[1].id).toBe(next.optionId);
  expect(block.options).toHaveLength(2);
  const full = {
    ...block,
    options: Array.from({ length: 20 }, () => ({
      id: crypto.randomUUID(),
      label: 'Choice',
    })),
  };
  expect(insertOption(full, full.options[0].id)).toBeNull();
});
it('starts new questions and the first page empty so authors write their own words', () => {
  const definition = newBlankDefinition();
  // The title field shows "Untitled form" as a placeholder; publishing asks
  // for a real title instead of showing respondents that placeholder.
  expect(definition.title).toBe('');
  expect(definition.pages[0].title).toBe('');
  for (const type of Object.keys(blockNames) as Block['type'][]) {
    const block = newBlock(type);
    if ('label' in block) expect(block.label).toBe('');
  }
  const question = newBlock('short-text');
  definition.pages[0].blocks.push(question);
  expect(formDefinitionSchema.safeParse(definition).success).toBe(true);
  const compiled = compileDefinition(definition);
  expect(compiled.ok).toBe(false);
  if (!compiled.ok)
    expect(compiled.issues).toContainEqual(
      expect.objectContaining({ code: 'MISSING_LABEL', targetId: question.id }),
    );
});
it('numbers questions across pages and leaves content blocks unnumbered', () => {
  const definition = newBlankDefinition();
  const [first, heading, second, third] = [
    newBlock('email'),
    newBlock('heading'),
    newBlock('date'),
    newBlock('number'),
  ];
  definition.pages[0].blocks = [first, heading];
  definition.pages.push({
    id: crypto.randomUUID(),
    title: '',
    blocks: [second, third],
  });
  expect(questionNumbers(definition)).toEqual(
    new Map([
      [first.id, 1],
      [second.id, 2],
      [third.id, 3],
    ]),
  );
});
it('creates bounded fresh definitions and every supported editable block', () => {
  const first = newBlankDefinition(),
    second = newBlankDefinition();
  expect(formDefinitionSchema.safeParse(first).success).toBe(true);
  expect(first.pages[0].id).not.toBe(second.pages[0].id);
  for (const type of Object.keys(blockNames) as Block['type'][])
    expect(blockSchema.safeParse(newBlock(type)).success).toBe(true);
});
it('duplicates choices with independent identities and preserves original meaning', () => {
  const original = newBlock('single-choice');
  const copy = duplicateBlock(original);
  expect(copy.id).not.toBe(original.id);
  if (original.type !== 'single-choice' || copy.type !== 'single-choice')
    throw new Error('Expected choices');
  expect(copy.options[0].id).not.toBe(original.options[0].id);
  copy.options[0].label = 'Changed';
  expect(original.options[0].label).toBe('Option 1');
});
it('names a deleted question in its own words, so undo says what comes back', () => {
  const block = (change: object) =>
    ({ ...newBlock('short-text'), ...change }) as Block;
  expect(deletedNote(block({ label: ' What’s your budget? ' }))).toBe(
    'Deleted “What’s your budget?”.',
  );
  expect(deletedNote(block({ label: '  ' }))).toBe('Deleted.');
  expect(
    deletedNote({ ...newBlock('heading'), text: 'About you' } as Block),
  ).toBe('Deleted “About you”.');
});
it('bounds outline captions without changing full text or splitting emoji graphemes', async () => {
  const { blockCaption } = await import('./new-form');
  const block = newBlock('help');
  if (block.type !== 'help') throw new Error('Expected help');
  block.text = '👨‍👩‍👧‍👦'.repeat(500);
  expect(blockCaption(block)).toBe('👨‍👩‍👧‍👦'.repeat(80) + '…');
  expect(block.text).toBe('👨‍👩‍👧‍👦'.repeat(500));
  expect(blockCaption({ ...block, text: '  Brief context  ' })).toBe(
    'Brief context',
  );
  expect(blockCaption({ ...block, text: '' })).toBe('Untitled question');
});

it('starts every new form one question at a time', () => {
  expect(newBlankDefinition().presentation).toBe('card');
});

it('removes an option and hands focus to the one before it', () => {
  const block = newBlock('multiple-choice');
  if (block.type !== 'multiple-choice') throw new Error('Expected choices');
  const third = insertOption(block, block.options[1].id);
  if (!third) throw new Error('Expected a third option');
  const [first, second, last] = third.block.options;
  const removed = removeOption(third.block, second.id);
  expect(removed?.block.options.map((option) => option.id)).toEqual([
    first.id,
    last.id,
  ]);
  expect(removed?.focusId).toBe(first.id);
  // Removing the first hands focus to the new first option.
  expect(removeOption(third.block, first.id)?.focusId).toBe(second.id);
});

it('keeps at least one option to type into', () => {
  const block = newBlock('single-choice');
  if (block.type !== 'single-choice') throw new Error('Expected choices');
  const one = removeOption(block, block.options[0].id);
  if (!one) throw new Error('Expected one option left');
  expect(removeOption(one.block, one.block.options[0].id)).toBeNull();
  expect(removeOption(block, 'unknown-option')).toBeNull();
});

it('keeps a question’s words when its kind changes, as a new question', () => {
  const asked = {
    ...newBlock('short-text'),
    label: 'What is your budget?',
    description: 'A rough figure is fine.',
    required: true,
  };
  const next = changeKind(asked, 'number');
  expect(next).toMatchObject({
    type: 'number',
    label: 'What is your budget?',
    description: 'A rough figure is fine.',
    required: true,
    unit: { kind: 'none' },
  });
  // Rules and saved answers that named the old question must not follow it.
  expect(next.id).not.toBe(asked.id);
  expect(changeKind(asked, 'short-text')).toBe(asked);
});
it('keeps the answers to choose from when one choice kind becomes the other', () => {
  const single = newBlock('single-choice');
  if (single.type !== 'single-choice') throw new Error('unexpected kind');
  const three = {
    ...single,
    options: [
      ...single.options,
      { id: crypto.randomUUID(), label: 'Something else' },
    ],
  };
  const many = changeKind(three, 'multiple-choice');
  if (many.type !== 'multiple-choice') throw new Error('unexpected kind');
  expect(many.options).toEqual(three.options);
  expect([many.minSelections, many.maxSelections]).toEqual([0, 3]);
  const back = changeKind(many, 'single-choice');
  expect('options' in back && back.options).toEqual(three.options);
  expect(back).not.toHaveProperty('maxSelections');
  for (const block of [many, back])
    expect(blockSchema.safeParse({ ...block, label: 'Pick' }).success).toBe(
      true,
    );
});
it('turns a question into a heading and back without losing its words', () => {
  const asked = { ...newBlock('long-text'), label: 'About your project' };
  const heading = changeKind(asked, 'heading');
  expect(heading).toEqual({
    id: heading.id,
    type: 'heading',
    text: 'About your project',
  });
  const note = { ...newBlock('help'), text: 'x'.repeat(498) + '😀😀' };
  const question = changeKind(note, 'short-text');
  // A question holds 500 characters and never half an emoji.
  expect('label' in question && question.label).toBe('x'.repeat(498) + '😀');
  expect(question).toMatchObject({ required: false, description: '' });
});
