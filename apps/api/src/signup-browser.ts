// The browser that creates an account is remembered for as long as its
// confirmation link lasts, so opening the link there can sign it in. The
// cookie says one thing: this browser chose the password for this address.
// It is worthless without the emailed link, and the link signs in no other
// browser, so neither a forwarded email nor a mail scanner gets a session.

// Seconds; the life of a confirmation link (emailVerification.expiresIn).
export const signupMemory = 900;
export const signupCookie = (secure: boolean) =>
  `${secure ? '__Secure-' : ''}snapform.signup`;

const text = new TextEncoder();
const hmac = { name: 'HMAC', hash: 'SHA-256' };
const key = (bytes: BufferSource, usage: 'sign' | 'verify') =>
  crypto.subtle.importKey('raw', bytes, hmac, false, [usage]);
// A key of its own, so this cookie can never stand in for anything else the
// auth secret signs.
const ownKey = async (secret: string, usage: 'sign' | 'verify') =>
  key(
    await crypto.subtle.sign(
      hmac,
      await key(text.encode(secret), 'sign'),
      text.encode('snapform signup browser v1'),
    ),
    usage,
  );
const claim = (email: string, expires: number) =>
  text.encode(`${email.toLowerCase()}\n${expires}`);
const encode = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
function decode(value: string) {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function rememberSignup(
  secret: string,
  email: string,
  now: number,
) {
  const expires = Math.floor(now / 1000) + signupMemory;
  const mac = await crypto.subtle.sign(
    hmac,
    await ownKey(secret, 'sign'),
    claim(email, expires),
  );
  return `${expires}.${encode(mac)}`;
}
// Sent when no account was created, so a sign-up reply never shows whether
// the address was already registered. It matches nothing.
export const forgettableSignup = (now: number) =>
  `${Math.floor(now / 1000) + signupMemory}.${encode(crypto.getRandomValues(new Uint8Array(32)))}`;

const remembered = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;
const part = '[A-Za-z0-9_-]';
const signedLink = new RegExp(
  `^(${part}{1,128})\\.(${part}{1,1024})\\.(${part}{43})$`,
);

// True only for a genuine, unexpired confirmation link opened in the browser
// this server remembered for the same address. Better Auth checks the link
// again before it changes anything; this decides only whether to sign in.
export async function signedUpHere(input: {
  secret: string;
  cookies: string | undefined;
  secure: boolean;
  token: unknown;
  now: number;
}): Promise<boolean> {
  const seconds = input.now / 1000;
  const name = signupCookie(input.secure);
  // The first cookie with the name wins, as in the session cookie reader.
  const cookie = input.cookies
    ?.split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`));
  const memory = remembered.exec(cookie?.slice(name.length + 1) ?? '');
  const link =
    typeof input.token === 'string' ? signedLink.exec(input.token) : null;
  if (!memory || !link || Number(memory[1]) <= seconds) return false;
  try {
    const [, head, body, signature] = link;
    const header: unknown = JSON.parse(new TextDecoder().decode(decode(head)));
    if (
      typeof header !== 'object' ||
      header === null ||
      !('alg' in header) ||
      header.alg !== 'HS256' ||
      !(await crypto.subtle.verify(
        hmac,
        await key(text.encode(input.secret), 'verify'),
        decode(signature),
        text.encode(`${head}.${body}`),
      ))
    )
      return false;
    const payload: unknown = JSON.parse(new TextDecoder().decode(decode(body)));
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('email' in payload) ||
      typeof payload.email !== 'string' ||
      !('exp' in payload) ||
      typeof payload.exp !== 'number' ||
      payload.exp <= seconds ||
      // A link that changes an address is never a sign-up confirmation.
      'updateTo' in payload ||
      'requestType' in payload
    )
      return false;
    return await crypto.subtle.verify(
      hmac,
      await ownKey(input.secret, 'verify'),
      decode(memory[2]),
      claim(payload.email, Number(memory[1])),
    );
  } catch {
    return false;
  }
}
