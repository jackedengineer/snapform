import type { Answer } from './answers.ts';
import type { EnquiryBrief } from './enquiries.ts';
import { evaluateForm } from './evaluate.ts';
import type { Field, FormDefinition } from './form.ts';
import { askedFields, emailAnswers } from './response-display.ts';
import type { Condition } from './rules.ts';

const conditionFields = (condition: Condition): string[] =>
  condition.op === 'and' || condition.op === 'or'
    ? condition.conditions.flatMap(conditionFields)
    : condition.op === 'not'
      ? conditionFields(condition.condition)
      : [condition.fieldId];

// The brief an owner reads first: the answers the form's own rules qualify
// on (budget, service, timing) and other answered choices, up to four, and
// which ending the client reached when there is more than one.
export function briefOf(
  definition: FormDefinition,
  answers: Record<string, Answer>,
  limit = 4,
) {
  const fields = definition.pages
    .flatMap((page) => page.blocks)
    .filter((block): block is Field => 'required' in block)
    .filter((field) => answers[field.id]?.state === 'value');
  const qualifying = new Set(
    definition.rules.flatMap((rule) => conditionFields(rule.condition)),
  );
  // Qualifying answers claim places first; answered choices fill the rest;
  // the brief then reads in form order.
  const choices = fields.filter(
    (field) =>
      !qualifying.has(field.id) &&
      (field.type === 'single-choice' || field.type === 'multiple-choice'),
  );
  const picked = new Set(
    [...fields.filter((field) => qualifying.has(field.id)), ...choices]
      .slice(0, limit)
      .map((field) => field.id),
  );
  let outcome: string | undefined;
  if (definition.endings.length > 1) {
    const evaluation = evaluateForm(definition, answers);
    if (evaluation.ok)
      outcome = definition.endings.find(
        (ending) => ending.id === evaluation.endingId,
      )?.title;
  }
  return { fields: fields.filter((field) => picked.has(field.id)), outcome };
}

// The address a reply goes to: the first answered email question. The database
// repeats this rule (enquiry_recipient) and refuses any other address.
export function enquiryEmail(
  definition: FormDefinition,
  answers: Readonly<Record<string, Answer>>,
): string | null {
  for (const field of definition.pages.flatMap((page) => page.blocks)) {
    const answer = answers[field.id];
    if (field.type !== 'email' || answer?.state !== 'value') continue;
    const email = typeof answer.value === 'string' ? answer.value.trim() : '';
    if (email.length >= 3 && email.length <= 254) return email;
  }
  return null;
}
// Everything Today shows about one enquiry, formatted on the server so the page
// needs neither the form nor the rules: what they wrote, what matters most, the
// rest, and what they left out.
export function enquiryBrief(
  definition: FormDefinition,
  answers: Record<string, Answer>,
): EnquiryBrief {
  const asked = askedFields(definition, answers),
    { rows, more } = emailAnswers(definition, answers),
    { fields, outcome } = briefOf(definition, answers),
    matters = new Set(fields.map((field) => field.id)),
    answered = (field: Field) => answers[field.id]?.state === 'value',
    message = asked.find(
      (field) => field.type === 'long-text' && answered(field),
    );
  return {
    rows: rows.map((row, index) => {
      const field = asked[index];
      return {
        ...row,
        place: !answered(field)
          ? 'missing'
          : field === message
            ? 'message'
            : matters.has(field.id)
              ? 'key'
              : 'rest',
      };
    }),
    more,
    outcome: outcome ?? null,
  };
}
