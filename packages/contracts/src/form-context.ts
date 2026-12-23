import { z } from './zod.ts';
import { isStorableText } from './text.ts';
import { supportedCurrencyCodes } from './currency.ts';

/**
 * What the AI form builder knows about a business (ADR-026). The card is the
 * owner's own words, approved line by line: a line the model suggested is kept
 * as 'suggested' and never sent to a model until the owner confirms it. The
 * whole card stays under 1,200 characters, and everything assembled for one
 * request stays under a fixed ceiling however long the owner has used
 * Snapform. All of it is untrusted text to the model, never instructions.
 */
const source = z.enum(['owner', 'suggested']);
const line = (max: number) =>
  z.strictObject({
    text: z
      .string()
      .check(
        z.minLength(1),
        z.maxLength(max),
        z.refine(isStorableText, 'Use valid text.'),
      ),
    source,
  });

const cardFields = {
  offer: { label: 'What we do', max: 240 },
  location: { label: 'Where', max: 80 },
  currency: { label: 'Currency', max: 3 },
  language: { label: 'Language', max: 40 },
  budgets: { label: 'Usual budgets', max: 160 },
  timelines: { label: 'Usual timelines', max: 160 },
  mustKnow: { label: 'Must know before quoting', max: 300 },
  fit: { label: 'Good and poor fit', max: 240 },
  tone: { label: 'Tone', max: 160 },
  alwaysAsk: { label: 'Always ask', max: 200 },
  neverAsk: { label: 'Never ask', max: 200 },
  nextStep: { label: 'Usual next step', max: 120 },
} as const;
type CardField = keyof typeof cardFields;
const fieldOrder = Object.keys(cardFields) as CardField[];
/** The fields named in the "Used:" line an owner sees after a build. */
const shownAsUsed: readonly CardField[] = [
  'offer',
  'location',
  'currency',
  'tone',
];

export const maxCardCharacters = 1200;

export const businessProfileSchema = z
  .strictObject({
    version: z.literal(1),
    fields: z.strictObject({
      offer: z.optional(line(cardFields.offer.max)),
      location: z.optional(line(cardFields.location.max)),
      currency: z.optional(
        z.strictObject({ text: z.enum(supportedCurrencyCodes), source }),
      ),
      language: z.optional(line(cardFields.language.max)),
      budgets: z.optional(line(cardFields.budgets.max)),
      timelines: z.optional(line(cardFields.timelines.max)),
      mustKnow: z.optional(line(cardFields.mustKnow.max)),
      fit: z.optional(line(cardFields.fit.max)),
      tone: z.optional(line(cardFields.tone.max)),
      alwaysAsk: z.optional(line(cardFields.alwaysAsk.max)),
      neverAsk: z.optional(line(cardFields.neverAsk.max)),
      nextStep: z.optional(line(cardFields.nextStep.max)),
    }),
  })
  .check(
    z.refine(
      (card) =>
        Object.values(card.fields).reduce(
          (total, entry) => total + (entry?.text.length ?? 0),
          0,
        ) <= maxCardCharacters,
      'Keep the business card under 1,200 characters.',
    ),
  );
export type BusinessProfile = z.infer<typeof businessProfileSchema>;

export interface OwnQuestion {
  label: string;
  /** ISO date of the form version the label was published in. */
  publishedAt: string;
}

export interface ContextInput {
  request: string;
  profile?: BusinessProfile | null;
  /** False when the owner switched off "use my business details". */
  useProfile?: boolean;
  ownQuestions?: readonly OwnQuestion[];
  /** This sitting's earlier change requests, oldest first. */
  recent?: readonly string[];
}

export interface AssembledContext {
  /** Confirmed card lines in a fixed order, so the provider can cache it. */
  business: string;
  /** What the owner is told was used, in their own words. */
  used: string[];
  /** The owner's own published questions most like this request. */
  examples: string[];
  recent: string[];
}

const maxExamples = 8;
const maxExampleCharacters = 1500;
const maxRecent = 3;
const maxRecentCharacters = 300;

export function assembleContext(input: ContextInput): AssembledContext {
  const card =
    input.useProfile === false
      ? undefined
      : (input.profile?.fields ?? undefined);
  const confirmed = fieldOrder.flatMap((field) => {
    const entry = card?.[field];
    return entry?.source === 'owner' ? [{ field, text: entry.text }] : [];
  });
  return {
    business: confirmed
      .map(({ field, text }) => `${cardFields[field].label}: ${text}`)
      .join('\n'),
    used: confirmed
      .filter(({ field }) => shownAsUsed.includes(field))
      .map(({ text }) => text),
    examples: chooseExamples(input.request, input.ownQuestions ?? []),
    recent: (input.recent ?? [])
      .slice(-maxRecent)
      .map((text) => text.slice(0, maxRecentCharacters)),
  };
}

function chooseExamples(request: string, questions: readonly OwnQuestion[]) {
  const wanted = new Set(words(request));
  const byLabel = new Map<
    string,
    { label: string; uses: number; latest: string }
  >();
  for (const { label, publishedAt } of questions) {
    const clean = label.trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    const key = clean.toLowerCase();
    const seen = byLabel.get(key);
    if (seen) {
      seen.uses += 1;
      if (publishedAt > seen.latest) seen.latest = publishedAt;
    } else {
      byLabel.set(key, { label: clean, uses: 1, latest: publishedAt });
    }
  }
  const ranked = [...byLabel.values()]
    .map((entry) => ({
      ...entry,
      score:
        words(entry.label).filter((word) => wanted.has(word)).length * 10 +
        entry.uses,
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.latest.localeCompare(a.latest) ||
        a.label.localeCompare(b.label),
    );
  const chosen: string[] = [];
  let length = 0;
  for (const { label } of ranked) {
    if (chosen.length === maxExamples) break;
    if (length + label.length > maxExampleCharacters) continue;
    chosen.push(label);
    length += label.length;
  }
  return chosen;
}

/**
 * Whether a fact the model wants to remember is backed by what the owner
 * actually typed or said: at least half of its meaningful words must appear
 * there. A cheap guard against the model inventing things about a business.
 */
export function isGrounded(fact: string, said: string) {
  const factWords = words(fact);
  if (factWords.length === 0) return false;
  const saidWords = new Set(words(said));
  const found = factWords.filter((word) => saidWords.has(word)).length;
  return found * 2 >= factWords.length;
}

const ignored = new Set(
  'about after also and any are before but can for form forms from has have how its more most not our that the their them they this was what when which who will with you your'.split(
    ' ',
  ),
);

function words(text: string) {
  return (text.toLowerCase().match(/\p{L}[\p{L}\p{N}]*/gu) ?? [])
    .filter((word) => word.length >= 3 && !ignored.has(word))
    .map((word) => word.replace(/s$/, ''));
}

/** What the owner sends to have a form built: their description, typed or dictated. */
export const buildRequestSchema = z.strictObject({
  request: z.string().check(z.minLength(3), z.maxLength(4000)),
});
