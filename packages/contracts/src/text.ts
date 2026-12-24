// PostgreSQL text/JSONB require well-formed Unicode without a null character.
export function isStorableText(value: string): boolean {
  return value.isWellFormed() && !value.includes('\0');
}
// Links are typed by people, never written by a model, so generated text can't
// send a client somewhere the owner didn't choose.
export const linkPattern =
  /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|io|co|net|org|app|dev|ai|me|xyz|link|ly|site|shop|store)\b)/i;
