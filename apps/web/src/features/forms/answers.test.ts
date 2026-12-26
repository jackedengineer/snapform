import { expect, it } from 'vitest';
import type { Answer } from '@snapform/contracts/answers';
import type { Block, FormDefinition } from '@snapform/contracts/form';
import { clipSummaryText } from '@snapform/contracts/responses';
import { newBlankDefinition, newBlock } from './new-form';
import { readAnswers, wholeWords } from './answers';

const ask = (type: Block['type'], label: string) =>
  ({ ...newBlock(type), label }) as Extract<Block, { label: string }>;
const name = ask('short-text', 'Your name'),
  email = ask('email', 'Email'),
  need = ask('long-text', 'What do you need?'),
  budget = ask('single-choice', 'Budget'),
  timing = ask('single-choice', 'When do you want to start?'),
  phone = ask('short-text', 'Phone'),
  logo = ask('file', 'Your logo'),
  team = ask('number', 'Team size');
const form = (...blocks: Block[]): FormDefinition => {
  const blank = newBlankDefinition();
  return { ...blank, pages: [{ ...blank.pages[0]!, blocks }] };
};
const value = (answer: string | string[] | number): Answer => ({
  state: 'value',
  value: answer,
});
const first = (block: typeof budget) =>
  value('options' in block ? block.options[0]!.id : '');
const priya = {
  [name.id]: value('Priya Sharma'),
  [email.id]: value('priya@example.com'),
  [need.id]: value('A new website for my bakery.'),
  [budget.id]: first(budget),
  [timing.id]: first(timing),
  [phone.id]: value('98765 43210'),
};
const ids = (fields: readonly { id: string }[]) => fields.map(({ id }) => id);

it('puts their words first, then what decides the reply, and keeps the rest behind', () => {
  const read = readAnswers(
    form(name, email, need, budget, timing, phone),
    priya,
  );
  expect(read.name).toBe('Priya Sharma');
  expect(read.quote).toBe('A new website for my bakery.');
  // The choices they made, filled up to three with how to reach them.
  expect(ids(read.top)).toEqual([email.id, budget.id, timing.id]);
  expect(ids(read.rest)).toEqual([name.id, phone.id]);
});

it('ends a long message on a whole word and keeps all of it behind', () => {
  const long = Array.from({ length: 60 }, () => 'bakery').join(' ');
  const read = readAnswers(form(name, need), {
    ...priya,
    [need.id]: value(long),
  });
  expect(read.quote).toMatch(/^(bakery )+bakery…$/);
  expect(read.quote!.length).toBeLessThanOrEqual(120);
  expect(ids(read.rest)).toContain(need.id);
});

it('says exactly what the list said before the answers arrived', () => {
  for (const message of [
    'Short and sweet.',
    'Two\n\nparagraphs   with gaps.',
    Array.from({ length: 40 }, (_, index) => `word${index}`).join(' '),
    'x'.repeat(400),
  ]) {
    const read = readAnswers(form(need), { [need.id]: value(message) });
    expect(read.quote).toBe(wholeWords(clipSummaryText(message)));
  }
  expect(wholeWords(null)).toBeNull();
  // One unbroken word has no earlier place to stop.
  expect(wholeWords(clipSummaryText('x'.repeat(400)))).toHaveLength(120);
});

it('has no quote without a message, and no name without one to go by', () => {
  const read = readAnswers(form(name, budget, team), {
    [budget.id]: first(budget),
    [team.id]: value(12),
  });
  expect(read).toMatchObject({ name: null, quote: null });
  expect(ids(read.top)).toEqual([budget.id, team.id]);
  expect(ids(read.rest)).toEqual([name.id]);
  expect(
    readAnswers(form(email), { [email.id]: value('sam@example.com') }).name,
  ).toBe('sam@example.com');
});

it('never promotes a file, a skipped question or their own name', () => {
  const read = readAnswers(form(name, logo, phone, email), {
    [name.id]: value('Priya Sharma'),
    [logo.id]: value(['3b0e7c1e-7d4e-4d4e-9d4e-7d4e4d4e9d4e']),
    [phone.id]: { state: 'blank' },
    [email.id]: value('priya@example.com'),
  });
  expect(ids(read.top)).toEqual([email.id]);
  expect(ids(read.rest)).toEqual([name.id, logo.id, phone.id]);
});
