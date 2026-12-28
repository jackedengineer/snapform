import type { Field, FormDefinition } from './form.ts';
import type { Answer } from './answers.ts';
const states = {
  missing: 'Not answered',
  blank: 'Left blank',
  refused: 'Prefer not to answer',
  'not-applicable': 'Not applicable',
};
const numbers = new Intl.NumberFormat('en', { maximumFractionDigits: 20 });
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];
// Clock skew can place a fresh submission slightly in the future.
export function formatRelativeTime(iso: string, now: number): string {
  const seconds = Math.min(0, (Date.parse(iso) - now) / 1000);
  for (const [unit, size] of units)
    if (-seconds >= size)
      return relative.format(Math.trunc(seconds / size), unit);
  return 'just now';
}
export function formatResponseAnswer(
  field: Field,
  answer: Answer | undefined,
): string {
  if (!answer) return states.missing;
  if (answer.state !== 'value') return states[answer.state];
  const value = answer.value;
  if (field.type === 'single-choice' || field.type === 'multiple-choice') {
    const ids = Array.isArray(value) ? value : [String(value)];
    return ids
      .map(
        (id) =>
          field.options.find((option) => option.id === id)?.label ??
          'Unavailable choice',
      )
      .join('\n');
  }
  if (field.type === 'number' && typeof value === 'number') {
    const formatted = numbers.format(value);
    if (field.unit.kind === 'currency')
      return `${field.unit.code} ${formatted}`;
    if (field.unit.kind === 'percent') return `${formatted}%`;
    if (field.unit.kind === 'custom') return `${formatted} ${field.unit.label}`;
    return formatted;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return Array.isArray(value) ? value.join('\n') : String(value);
}
/** The sign written before an amount (₹, $), or the code where a currency
    has no short sign or isn't one the runtime knows. */
export function moneySign(code: string, locale?: string): string {
  try {
    return (
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: code,
        currencyDisplay: 'narrowSymbol',
      })
        .formatToParts(0)
        .find((part) => part.type === 'currency')?.value ?? code
    );
  } catch {
    return code;
  }
}
/** An answer for a person to read on a screen: a date in words, and money
    with its sign. Exports, emails and webhooks keep the stored form above. */
export function readableAnswer(
  field: Field,
  answer: Answer | undefined,
  locale?: string,
): string {
  if (answer?.state === 'value') {
    const { value } = answer;
    if (field.type === 'date' && typeof value === 'string') {
      const day = new Date(`${value}T00:00Z`);
      if (!Number.isNaN(day.getTime()))
        return day.toLocaleDateString(locale, {
          dateStyle: 'long',
          timeZone: 'UTC',
        });
    }
    if (
      field.type === 'number' &&
      typeof value === 'number' &&
      field.unit.kind === 'currency'
    )
      return value.toLocaleString(locale, {
        style: 'currency',
        currency: field.unit.code,
        maximumFractionDigits: 20,
        trailingZeroDisplay: 'stripIfInteger',
      });
  }
  return formatResponseAnswer(field, answer);
}
// Mail clients clip long messages, which would hide the link below the answers.
const EMAIL_ROWS = 60,
  EMAIL_ANSWER = 2000,
  EMAIL_TEXT = 20000;
export type EmailAnswers = {
  rows: { label: string; answer: string }[];
  /** Questions left out to keep the message short. */
  more: number;
};
/** Every question that applied, in form order. */
export function askedFields(
  definition: FormDefinition,
  answers: Readonly<Record<string, Answer>>,
): Field[] {
  return definition.pages
    .flatMap((page) => page.blocks)
    .filter((block) => 'required' in block)
    .filter((field) => answers[field.id]?.state !== 'not-applicable');
}
/** The asked questions with their answers. Files are counted, never linked. */
export function emailAnswers(
  definition: FormDefinition,
  answers: Readonly<Record<string, Answer>>,
): EmailAnswers {
  const asked = askedFields(definition, answers);
  const rows: EmailAnswers['rows'] = [];
  let length = 0;
  for (const field of asked.slice(0, EMAIL_ROWS)) {
    const stored = answers[field.id];
    let answer = formatResponseAnswer(field, stored);
    if (field.type === 'file' && stored?.state === 'value') {
      const count = Array.isArray(stored.value) ? stored.value.length : 1;
      answer = `${count} ${count === 1 ? 'file' : 'files'}. Open the response to see ${count === 1 ? 'it' : 'them'}.`;
    }
    // Cut on whole characters, so an emoji is never split.
    const characters = Array.from(answer);
    if (characters.length > EMAIL_ANSWER)
      answer = `${characters.slice(0, EMAIL_ANSWER).join('')}… (cut short, open the response for the rest)`;
    length += field.label.length + answer.length;
    if (length > EMAIL_TEXT) break;
    rows.push({ label: field.label, answer });
  }
  return { rows, more: asked.length - rows.length };
}
