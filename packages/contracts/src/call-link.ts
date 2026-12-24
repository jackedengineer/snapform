import { responseEventMessageSchema } from './response-event.ts';
import { invitationTokenPattern } from './invitation-token.ts';
const identity = responseEventMessageSchema.shape.eventId;
const bytes = new TextEncoder();
/**
 * The secret in a client's call link, worked out from the reply it travels
 * with and a server key (ADR-030), so it is never stored. Null without a key.
 */
export async function callToken(
  master: string,
  replyId: string,
): Promise<string | null> {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(master)) return null;
  const id = identity.parse(replyId).toLowerCase(),
    key = await crypto.subtle.importKey(
      'raw',
      Uint8Array.from(atob(master), (character) => character.charCodeAt(0)),
      'HKDF',
      false,
      ['deriveBits'],
    ),
    bits = await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(),
        info: bytes.encode(`snapform-call-link-v1|${id}`),
      },
      key,
      256,
    );
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace('=', '');
}
/** What the database keeps. Null for anything that can't be a token. */
export async function callHash(token: string | null): Promise<string | null> {
  if (!token || !invitationTokenPattern.test(token)) return null;
  const digest = await crypto.subtle.digest('SHA-256', bytes.encode(token));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
