import { describe, expect, it } from 'vitest';
import type { Field, FormDefinition } from '@snapform/contracts/form';
import { compileDefinition } from '@snapform/contracts/compile';
import { evaluateForm } from '@snapform/contracts/evaluate';
import { localCurrency, newStarterDefinition, starters } from './starters';

const fields = (form: FormDefinition) =>
  form.pages.flatMap((page) =>
    page.blocks.filter((block): block is Field => 'required' in block),
  );
const field = (form: FormDefinition, label: string) => {
  const match = fields(form).find((item) => item.label === label);
  if (!match) throw new Error(`Missing question: ${label}`);
  return match;
};
const choices = (form: FormDefinition, label: string) => {
  const question = field(form, label);
  if (question.type !== 'single-choice') throw new Error('Expected choices');
  return question.options.map((option) => option.label);
};

describe('editable starter forms', () => {
  it('keeps the audience identities and order stable', () => {
    expect(starters.map((starter) => starter.id)).toEqual([
      'agency',
      'coach',
      'consultant',
      'startup',
    ]);
  });

  for (const starter of starters)
    describe(starter.title, () => {
      const form = newStarterDefinition(starter.id);
      it('compiles with the real contract and asks for a reachable contact', () => {
        expect(compileDefinition(form)).toMatchObject({ ok: true });
        const email = fields(form).find((item) => item.type === 'email');
        expect(email?.required).toBe(true);
        expect(fields(form).length).toBeGreaterThanOrEqual(6);
      });
      // Clients read these words as the owner's own, so a starter never turns
      // anyone away or promises a reply time the owner has not chosen.
      it('thanks every client the same way, whatever they answer', () => {
        expect(form.rules).toEqual([]);
        expect(form.endings.map((ending) => ending.id)).toEqual([
          form.defaultEndingId,
        ]);
        for (const pick of [0, -1]) {
          const answers = Object.fromEntries(
            fields(form).map((item) => [
              item.id,
              {
                state: 'value',
                value:
                  item.type === 'email'
                    ? 'synthetic@example.com'
                    : item.type === 'single-choice'
                      ? item.options.at(pick)!.id
                      : 'Synthetic answer',
              },
            ]),
          );
          expect(evaluateForm(form, answers)).toMatchObject({
            ok: true,
            complete: true,
            endingId: form.defaultEndingId,
          });
        }
        const { title, description } = form.endings[0];
        expect(title).toMatch(/^Thanks/);
        expect(title + description).not.toMatch(
          /\bday|week|hour|fit\b|early|USD|₹|freelancer/i,
        );
      });
      it('keeps labels short and copy free of em dashes', () => {
        for (const item of fields(form))
          expect(item.label.length).toBeLessThanOrEqual(48);
        expect(JSON.stringify(form)).not.toContain('—');
      });
    });

  it('qualifies agency enquiries by service, budget, start and decision role', () => {
    const form = newStarterDefinition('agency');
    expect(
      fields(form).map((item) => [item.type, item.label, item.required]),
    ).toEqual([
      ['single-choice', 'What do you need help with?', true],
      ['single-choice', 'What’s your budget?', true],
      ['single-choice', 'When would you like to start?', true],
      ['single-choice', 'What’s your role in the decision?', true],
      ['long-text', 'What problem are you trying to solve?', true],
      ['short-text', 'Your name', true],
      ['email', 'Work email', true],
      ['short-text', 'Company', true],
      ['short-text', 'Website', false],
    ]);
    expect(choices(form, 'What do you need help with?')).toEqual([
      'A new website',
      'A website redesign',
      'Brand identity',
      'Ongoing support',
      'Something else',
    ]);
    expect(choices(form, 'What’s your role in the decision?')).toEqual([
      'I decide',
      'I recommend',
      'I’m gathering options',
    ]);
  });

  it('asks about budget in the owner’s own currency', () => {
    expect(localCurrency('Asia/Kolkata')).toBe('INR');
    expect(localCurrency('Asia/Calcutta')).toBe('INR');
    expect(localCurrency('Europe/London')).toBe('USD');
    for (const [id, label] of [
      ['agency', 'What’s your budget?'],
      ['coach', 'What monthly investment feels comfortable?'],
      ['consultant', 'What budget is set aside?'],
    ] as const) {
      const rupees = choices(newStarterDefinition(id, 'INR'), label);
      const dollars = choices(newStarterDefinition(id, 'USD'), label);
      expect(rupees).toHaveLength(dollars.length);
      expect(rupees.join()).toContain('₹');
      expect(rupees.join()).not.toContain('USD');
      expect(dollars.join()).toContain('USD');
      expect(dollars.join()).not.toContain('₹');
      // The way out for anyone without a number stays the same.
      expect(rupees.at(-1)).toBe(dollars.at(-1));
    }
  });

  it('makes independent identities and editable copies on every creation', () => {
    const first = newStarterDefinition('agency');
    const second = newStarterDefinition('agency');
    const ids = (form: typeof first) => [
      ...form.pages.flatMap((page) => [
        page.id,
        ...page.blocks.flatMap((block) => [
          block.id,
          ...('options' in block
            ? block.options.map((choice) => choice.id)
            : []),
        ]),
      ]),
      ...form.endings.map((ending) => ending.id),
      ...form.rules.map((rule) => rule.id),
    ];
    expect(ids(first).some((id) => ids(second).includes(id))).toBe(false);
    first.pages[0].blocks.length = 0;
    expect(second.pages[0].blocks.length).toBeGreaterThan(0);
  });
});

it('opens every starter one question at a time', () => {
  for (const starter of starters)
    expect(newStarterDefinition(starter.id).presentation).toBe('card');
});
