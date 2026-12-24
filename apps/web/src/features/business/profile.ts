import {
  cardFields,
  maxCardCharacters,
} from '@snapform/contracts/form-context';
import type {
  BusinessProfile,
  CardField,
} from '@snapform/contracts/form-context';
/** The lines that shape a reply. The others belong to building forms. */
export const lines = [
  'offer',
  'fit',
  'budgets',
  'nextStep',
  'tone',
  'location',
  'currency',
  'timelines',
  'mustKnow',
] as const satisfies readonly CardField[];
export type Line = (typeof lines)[number];
export type Values = Partial<Record<Line, string>>;
export const limitOf = (line: Line) => cardFields[line].max;
export const valuesOf = (profile: BusinessProfile | null): Values =>
  Object.fromEntries(
    lines.map((line) => [line, profile?.fields[line]?.text ?? '']),
  );
// Saving is the owner's approval, so every line becomes their own words.
export function toProfile(
  values: Values,
  before: BusinessProfile | null,
): BusinessProfile {
  const fields = { ...before?.fields };
  for (const line of lines) {
    const text = values[line]?.trim();
    if (text) fields[line] = { text, source: 'owner' };
    else delete fields[line];
  }
  return { version: 1, fields };
}
export function problemWith(
  { fields }: BusinessProfile,
  turningOn: boolean,
): string | null {
  if (turningOn && !fields.offer) return 'Say what you do first.';
  const over =
    Object.values(fields).reduce((total, line) => total + line.text.length, 0) -
    maxCardCharacters;
  return over > 0
    ? `That’s ${over} ${over === 1 ? 'character' : 'characters'} too long in total. Shorten any line.`
    : null;
}
