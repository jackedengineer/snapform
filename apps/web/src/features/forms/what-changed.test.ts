import { expect, it } from 'vitest';
import type { Block, FormDefinition } from '@snapform/contracts/form';
import { newBlankDefinition, newBlock } from './new-form';
import { whatChanged } from './what-changed';

const question = (label: string) =>
  ({ ...newBlock('short-text'), label }) as Block;
const [name, email, budget] = ['Your name', 'Email', 'Budget'].map(question);
const form = (...blocks: Block[]): FormDefinition => {
  const blank = newBlankDefinition();
  return { ...blank, pages: [{ ...blank.pages[0]!, blocks }] };
};
const before = form(name!, email!);
const same = (blocks: Block[]) => ({
  ...before,
  pages: [{ ...before.pages[0]!, blocks }],
});

it('says what was added, changed and removed, and marks what to look at', () => {
  const reworded = { ...name!, label: 'What should we call you?' };
  expect(whatChanged(before, same([reworded, budget!]))).toEqual({
    // One question is named, so the owner knows which without hunting.
    text: 'Added “Budget”, changed “What should we call you?”, removed “Email”.',
    ids: [reworded.id, budget!.id],
  });
  const two = [question('City'), question('Phone')];
  expect(whatChanged(before, same([name!, email!, ...two])).text).toBe(
    'Added 2 questions.',
  );
});

it('says so when only the wording around the questions or their order changed', () => {
  expect(whatChanged(before, { ...before, title: 'Start a project' })).toEqual({
    text: 'Updated the form.',
    ids: [],
  });
  expect(whatChanged(before, same([email!, name!])).text).toBe(
    'Updated the form.',
  );
});

it('says nothing when the form is exactly as it was', () => {
  expect(whatChanged(before, structuredClone(before))).toEqual({
    text: '',
    ids: [],
  });
});

it('does not call a question changed because its fields came back in another order', () => {
  const reordered = (value: object) =>
    Object.fromEntries(Object.entries(value).reverse());
  const back = {
    ...(reordered(before) as FormDefinition),
    pages: before.pages.map((page) => ({
      ...page,
      blocks: page.blocks.map((block) => reordered(block) as Block),
    })),
  };
  expect(whatChanged({ ...before, accent: undefined }, back)).toEqual({
    text: '',
    ids: [],
  });
});

it('warns when a rule went with a question', () => {
  const rule = {
    id: crypto.randomUUID(),
    priority: 1,
    action: { type: 'show', fieldId: email!.id },
  } as unknown as FormDefinition['rules'][number];
  expect(whatChanged({ ...before, rules: [rule] }, same([name!])).text).toBe(
    'Removed “Email”. 1 rule that used it was removed too.',
  );
});

it('counts questions when several changed, or one has no name to give', () => {
  const blank = question('');
  expect(whatChanged(before, same([name!, email!, blank])).text).toBe(
    'Added 1 question.',
  );
  const long = question('x'.repeat(61));
  expect(whatChanged(before, same([name!, email!, long])).text).toBe(
    'Added 1 question.',
  );
  expect(whatChanged(before, same([])).text).toBe('Removed 2 questions.');
});
