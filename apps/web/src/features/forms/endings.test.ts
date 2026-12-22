import { expect, it } from 'vitest';
import { newBlankDefinition } from './new-form';
import {
  addEnding,
  canRemoveEnding,
  readButton,
  removeEnding,
  setButton,
} from './endings';
it('adds independent endings while preserving the default and a ten-ending cap', () => {
  const original = newBlankDefinition();
  let current = original;
  for (let count = 1; count < 10; count++) current = addEnding(current)!;
  expect(original.endings).toHaveLength(1);
  expect(current.endings).toHaveLength(10);
  expect(new Set(current.endings.map((ending) => ending.id)).size).toBe(10);
  expect(current.defaultEndingId).toBe(original.defaultEndingId);
  expect(addEnding(current)).toBeNull();
});
it('protects the default, final, unknown and rule-referenced endings', () => {
  const original = newBlankDefinition();
  expect(removeEnding(original, original.defaultEndingId)).toBeNull();
  const next = addEnding(original)!;
  const endingId = next.endings[1].id;
  expect(canRemoveEnding(next, endingId)).toBe(true);
  expect(removeEnding(next, endingId)?.endings).toEqual(original.endings);
  expect(removeEnding(next, crypto.randomUUID())).toBeNull();
  next.rules = [
    {
      id: crypto.randomUUID(),
      priority: 0,
      condition: { op: 'answered', fieldId: crypto.randomUUID() },
      action: { type: 'end', fromPageId: next.pages[0].id, endingId },
    },
  ];
  expect(removeEnding(next, endingId)).toBeNull();
  expect(next.endings).toHaveLength(2);
});
it('allows default changes without rewriting or removing another ending', () => {
  const original = addEnding(newBlankDefinition())!;
  const next = { ...original, defaultEndingId: original.endings[1].id };
  const removed = removeEnding(next, original.defaultEndingId)!;
  expect(removed.defaultEndingId).toBe(next.defaultEndingId);
  expect(removed.endings).toEqual([next.endings[1]]);
  expect(original.endings).toHaveLength(2);
});

it('reads what an owner typed into a button the form can keep', () => {
  expect(readButton('Book a call', 'https://cal.com/priya')).toEqual({
    button: { label: 'Book a call', url: 'https://cal.com/priya' },
    problem: '',
  });
  // A link pasted without its scheme, with stray spaces, is completed.
  expect(readButton('  Book a call ', ' cal.com/priya  ')).toEqual({
    button: { label: 'Book a call', url: 'https://cal.com/priya' },
    problem: '',
  });
  expect(readButton('See our work', 'HTTPS://Northwind.Studio').button).toEqual(
    { label: 'See our work', url: 'https://northwind.studio/' },
  );
});
it('keeps no button when both fields are empty, and says nothing', () => {
  expect(readButton('', '')).toEqual({ button: undefined, problem: '' });
  expect(readButton('  ', ' ')).toEqual({ button: undefined, problem: '' });
});
it('says what is missing or wrong, and keeps no button until it is fixed', () => {
  const problem = (label: string, link: string) => {
    const read = readButton(label, link);
    expect(read.button).toBeUndefined();
    return read.problem;
  };
  expect(problem('', 'https://cal.com/priya')).toBe(
    'Add a label, like “Book a call”.',
  );
  expect(problem('Book a call', '')).toBe('Add the link the button opens.');
  expect(problem('Book a call', 'http://cal.com/priya')).toBe(
    'Use a link that starts with https://.',
  );
  for (const link of [
    'javascript:alert(1)',
    'mailto:priya@example.com',
    'https://203.0.113.7/pay',
    'https://user:pass@cal.com',
    'cal',
    'not a link',
  ])
    expect(problem('Book a call', link)).toBe(
      'Enter a full web address, like https://cal.com/you.',
    );
});
it('sets and clears one message’s button without touching the others', () => {
  const original = addEnding(newBlankDefinition())!;
  const [first, second] = original.endings;
  const button = { label: 'Book a call', url: 'https://cal.com/priya' };
  const withButton = setButton(original, second.id, button);
  expect(withButton.endings).toEqual([first, { ...second, button }]);
  expect(original.endings[1]).toEqual(second);
  const cleared = setButton(withButton, second.id, undefined);
  expect(cleared.endings).toEqual([first, second]);
  expect('button' in cleared.endings[1]).toBe(false);
});
