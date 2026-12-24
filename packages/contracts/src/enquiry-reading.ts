import type { Answer } from './answers.ts';
import { enquiryAssistantBriefSchema } from './enquiry-assistant.ts';
import type { AssistantBrief } from './enquiry-assistant.ts';
import type { FormDefinition } from './form.ts';
import { askedFields, emailAnswers } from './response-display.ts';
import { linkPattern } from './text.ts';

export type ReadableRow = { id: string; question: string; answer: string };
const MAX_CHARACTERS = 12000;

/**
 * The answers as Claude sees them: the same rows, in the same order, as the
 * page shows, without the client's email address (ADR-028).
 */
export function readableEnquiry(
  definition: FormDefinition,
  answers: Readonly<Record<string, Answer>>,
): { title: string; rows: ReadableRow[] } {
  const asked = askedFields(definition, answers);
  const rows: ReadableRow[] = [];
  let length = 0;
  for (const [index, row] of emailAnswers(definition, answers).rows.entries()) {
    const field = asked[index];
    const answer =
      field.type === 'email' && answers[field.id]?.state === 'value'
        ? '(given)'
        : row.answer;
    length += row.label.length + answer.length;
    if (length > MAX_CHARACTERS) break;
    rows.push({ id: `a${index + 1}`, question: row.label, answer });
  }
  return { title: definition.title, rows };
}

// Amounts, dates and counts, compared without separators or leading zeros, so
// "₹1,50,000" and "150000" are the same number.
const numbersIn = (text: string) =>
  (text.match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) ?? []).map((number) =>
    number.replaceAll(',', '').replace(/^0+(?=\d)/, ''),
  );
const words =
  'zero one two three four five six seven eight nine ten eleven twelve'.split(
    ' ',
  );
const spelledIn = (text: string) =>
  words.flatMap((word, index) =>
    new RegExp(`\\b${word}\\b`, 'i').test(text) ? [String(index)] : [],
  );
const email = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// A blank the sender would have to notice and fill in.
const blank = /\[[^\]]*\]|\{[^}]*\}|<[^>]+>|_{3,}|\bX{2,}\b/;

function clean(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .toWellFormed()
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/(?!\n)\p{Cc}|[\u202A-\u202E\u2066-\u2069]/gu, '')
    .trim();
}
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((item) => item !== null && typeof item === 'object')
    : [];

/**
 * Turns the model's reply into a brief the page may show, or null. A point or
 * reply that names a number found in neither the answers nor the business card
 * is dropped, as is a reply with a link, an email address or a blank. A wrong
 * summary discards everything, because the owner reads it first.
 */
export function checkBrief(
  raw: unknown,
  source: { rows: readonly ReadableRow[]; card: string; title: string },
): AssistantBrief | null {
  if (!raw || typeof raw !== 'object') return null;
  const reply = raw as Record<string, unknown>;
  const known = [
    source.title,
    source.card,
    ...source.rows.flatMap(({ question, answer }) => [question, answer]),
  ].join('\n');
  const numbers = new Set([...numbersIn(known), ...spelledIn(known)]);
  const grounded = (text: string) =>
    numbersIn(text).every((number) => numbers.has(number));
  const cited = (value: unknown) =>
    (Array.isArray(value) ? [...new Set<unknown>(value)] : [])
      .map((id) => source.rows.findIndex((row) => row.id === id))
      .filter((index) => index >= 0)
      .slice(0, 4);

  const shape = enquiryAssistantBriefSchema.shape;
  const summary = reply.summary as Record<string, unknown> | undefined;
  const first = shape.summary.safeParse({
    text: clean(summary?.text),
    from: cited(summary?.from),
  });
  if (
    !first.success ||
    !first.data.from.length ||
    !grounded(first.data.text) ||
    typeof reply.spam !== 'boolean'
  )
    return null;

  const points = list(reply.points).flatMap((item) => {
    const point = shape.points.safeParse([
      { kind: item.kind, text: clean(item.text), from: cited(item.from) },
    ]);
    // Something left out may have no answer to point at. Anything else must.
    return point.success &&
      grounded(point.data[0].text) &&
      (point.data[0].kind === 'missing' || point.data[0].from.length)
      ? point.data
      : [];
  });
  const intents = new Set<string>();
  const replies = list(reply.replies).flatMap((item) => {
    const parsed = shape.replies.safeParse([
      { intent: item.intent, body: clean(item.body) },
    ]);
    if (!parsed.success) return [];
    const [{ intent, body }] = parsed.data;
    if (
      intents.has(intent) ||
      !grounded(body) ||
      linkPattern.test(body) ||
      email.test(body) ||
      blank.test(body)
    )
      return [];
    intents.add(intent);
    return parsed.data;
  });
  return {
    spam: reply.spam,
    summary: first.data,
    points: points.slice(0, 3),
    replies: reply.spam ? [] : replies.slice(0, 2),
  };
}
