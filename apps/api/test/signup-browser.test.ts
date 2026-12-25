import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createEmailVerificationToken } from 'better-auth/api';
import { openDatabase } from '@snapform/database';
import type { Transaction } from '@snapform/database';
import { createAuth } from '../src/auth.ts';
import {
  forgettableSignup,
  rememberSignup,
  signedUpHere,
  signupCookie,
} from '../src/signup-browser.ts';
import type { AuthEnvironment } from '../src/environment.ts';

const settings = env as AuthEnvironment;
const secret = settings.BETTER_AUTH_SECRET;
const site = 'https://snapform.test';
const name = signupCookie(true);
const password = 'Synthetic-QA-passphrase-27';
const address = () => `${crypto.randomUUID()}@example.invalid`;

describe('remembering the browser that signed up', () => {
  // Links are minted by Better Auth on the real clock.
  const now = Date.now();
  const here = (cookies: string | undefined, token: unknown, at = now) =>
    signedUpHere({ secret, cookies, secure: true, token, now: at });
  const link = (email: string, life = 900, updateTo?: string) =>
    createEmailVerificationToken(secret, email, updateTo, life);

  it('accepts only its own address, until the link would have expired', async () => {
    const email = address();
    const cookie = `${name}=${await rememberSignup(secret, email, now)}`;
    const token = await link(email);
    expect(await here(cookie, token)).toBe(true);
    expect(await here(`theme=dark; ${cookie}; other=1`, token)).toBe(true);
    expect(await here(cookie, token, now + 899_000)).toBe(true);
    expect(await here(cookie, token, now + 900_000)).toBe(false);
    expect(await here(cookie, await link(address()))).toBe(false);
    expect(await here(undefined, token)).toBe(false);
    expect(await here('', token)).toBe(false);
  });
  it('refuses links that are forged, expired or meant for something else', async () => {
    const email = address();
    const cookie = `${name}=${await rememberSignup(secret, email, now)}`;
    const token = await link(email);
    const [head, body, signature] = token.split('.');
    const other = btoa(JSON.stringify({ email, exp: 9999999999 }))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');
    const unsigned = btoa(JSON.stringify({ alg: 'none' })).replaceAll('=', '');
    for (const forged of [
      `${head}.${other}.${signature}`,
      `${unsigned}.${body}.`,
      `${head}.${body}.${'A'.repeat(43)}`,
      `${head}.${body}`,
      `${token}.extra`,
      'x'.repeat(5000),
      '',
      undefined,
      [token],
      { token },
    ])
      expect(await here(cookie, forged)).toBe(false);
    expect(await here(cookie, await link(email, -60))).toBe(false);
    expect(
      await here(cookie, await link(email, 900, 'new@example.invalid')),
    ).toBe(false);
    const foreign = await createEmailVerificationToken(
      'another-deployment-secret-of-32-chars',
      email,
      undefined,
      900,
    );
    expect(await here(cookie, foreign)).toBe(false);
  });
  it('refuses cookies it did not issue', async () => {
    const email = address();
    const token = await link(email);
    const real = await rememberSignup(secret, email, now);
    const [expires, mac] = real.split('.');
    const elsewhere = await rememberSignup(
      'another-deployment-secret-of-32-chars',
      email,
      now,
    );
    for (const value of [
      forgettableSignup(now),
      `${Number(expires) + 600}.${mac}`,
      // The first character, because the last one carries two unused bits:
      // A to D there decode to the same signature.
      `${expires}.${mac.startsWith('A') ? 'B' : 'A'}${mac.slice(1)}`,
      `${expires}.${mac}=`,
      `${expires}`,
      elsewhere,
      'x'.repeat(5000),
    ])
      expect(await here(`${name}=${value}`, token)).toBe(false);
    // The plain-http name is never honoured on an https site, and the first
    // cookie with the name wins, as in the session cookie reader.
    expect(await here(`${signupCookie(false)}=${real}`, token)).toBe(false);
    expect(
      await here(`${name}=${forgettableSignup(now)}; ${name}=${real}`, token),
    ).toBe(false);
  });
  it('gives a duplicate sign-up a cookie that looks the same', async () => {
    const real = await rememberSignup(secret, address(), now);
    const decoy = forgettableSignup(now);
    const shape = /^\d{10}\.[A-Za-z0-9_-]{43}$/;
    expect(real).toMatch(shape);
    expect(decoy).toMatch(shape);
    expect(real.split('.')[0]).toBe(decoy.split('.')[0]);
  });
});

// Real Better Auth and Neon inside workerd; every write is rolled back.
async function rolledBack(run: (tx: Transaction) => Promise<void>) {
  const { db, close } = await openDatabase(settings.DATABASE_URL);
  const rollback = new Error('Rollback the sign-up fixture');
  try {
    await db
      .transaction(async (tx) => {
        await run(tx);
        throw rollback;
      })
      .catch((error: unknown) => {
        if (error !== rollback) throw error;
      });
  } finally {
    await close();
  }
}
function browser(tx: Transaction) {
  const sent: string[] = [];
  const auth = (signInOnConfirm = false) =>
    createAuth(tx, {
      baseURL: site,
      secret,
      sendEmail: async (message) => void sent.push(message.url),
      signInOnConfirm,
    });
  const cookieFrom = (response: Response, cookie: string) =>
    response.headers
      .getSetCookie()
      .find((line) => line.startsWith(`${cookie}=`));
  const pair = (line: string | undefined) => line?.split(';')[0] ?? '';
  return {
    sent,
    auth,
    cookieFrom,
    pair,
    signUp: (email: string, headers: Record<string, string> = {}) =>
      auth().handler(
        new Request(`${site}/api/auth/sign-up/email`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: site,
            ...headers,
          },
          body: JSON.stringify({
            name: 'Worker QA',
            email,
            password,
            callbackURL: '/login',
          }),
        }),
      ),
    // What the Express bridge does with an emailed link.
    open: async (url: string, cookies: string) => {
      const signInOnConfirm = await signedUpHere({
        secret,
        cookies,
        secure: true,
        token: new URL(url).searchParams.get('token'),
        now: Date.now(),
      });
      const response = await auth(signInOnConfirm).handler(
        new Request(url, { headers: cookies ? { Cookie: cookies } : {} }),
      );
      return { signInOnConfirm, response };
    },
  };
}
const session = '__Secure-snapform.session_token';

describe('confirming an email address', () => {
  it('signs in the browser that created the account and sends it to its form', async () => {
    await rolledBack(async (tx) => {
      const { sent, auth, cookieFrom, pair, signUp, open } = browser(tx);
      const email = address();
      const created = await signUp(email);
      expect(created.status).toBe(200);
      expect(cookieFrom(created, session)).toBeUndefined();
      const remembered = cookieFrom(created, name);
      expect(remembered).toMatch(
        /^__Secure-snapform\.signup=\d{10}\.[A-Za-z0-9_-]{43}; Max-Age=900; Path=\/api\/auth\/verify-email; HttpOnly; Secure; SameSite=Lax$/,
      );
      expect(sent).toHaveLength(1);

      const { signInOnConfirm, response } = await open(
        sent[0],
        pair(remembered),
      );
      expect(signInOnConfirm).toBe(true);
      expect(response.status).toBe(302);
      expect(response.headers.get('Location')).toBe('/app?confirmed=1');
      const signedIn = cookieFrom(response, session);
      expect(signedIn).toMatch(/; HttpOnly; Secure; SameSite=Lax$/i);
      const current = await auth().api.getSession({
        headers: new Headers({ Cookie: pair(signedIn) }),
      });
      expect(current?.user).toMatchObject({ email, emailVerified: true });

      // The link works once: opened again, it mints no second session.
      const again = await open(sent[0], pair(remembered));
      expect(again.response.status).toBe(302);
      expect(cookieFrom(again.response, session)).toBeUndefined();
    });
  }, 60000);

  it('confirms the address in any other browser but leaves it at sign-in', async () => {
    await rolledBack(async (tx) => {
      const { sent, auth, cookieFrom, signUp, open } = browser(tx);
      const email = address();
      await signUp(email);
      const { signInOnConfirm, response } = await open(sent[0], '');
      expect(signInOnConfirm).toBe(false);
      expect(response.status).toBe(302);
      expect(response.headers.get('Location')).toBe('/login');
      expect(cookieFrom(response, session)).toBeUndefined();
      const signedIn = await auth().api.signInEmail({
        body: { email, password },
        headers: new Headers({ Origin: site }),
      });
      expect(signedIn.user.emailVerified).toBe(true);
    });
  }, 60000);

  it('never signs anyone in to an account whose password someone else chose', async () => {
    await rolledBack(async (tx) => {
      const { sent, cookieFrom, pair, signUp, open } = browser(tx);
      const email = address();
      // Someone registers the owner's address first, with their own password.
      await signUp(email);
      // The owner then signs up in their own browser and opens the link.
      const second = await signUp(email);
      expect(second.status).toBe(200);
      expect(sent).toHaveLength(1);
      const decoy = cookieFrom(second, name);
      expect(decoy).toMatch(
        /^__Secure-snapform\.signup=\d{10}\.[A-Za-z0-9_-]{43}; Max-Age=900; Path=\/api\/auth\/verify-email; HttpOnly; Secure; SameSite=Lax$/,
      );
      const { signInOnConfirm, response } = await open(sent[0], pair(decoy));
      expect(signInOnConfirm).toBe(false);
      expect(response.headers.get('Location')).toBe('/login');
      expect(cookieFrom(response, session)).toBeUndefined();
    });
  }, 60000);

  it('remembers no browser for a cross-site or scripted sign-up', async () => {
    await rolledBack(async (tx) => {
      const { sent, cookieFrom, pair, signUp, open } = browser(tx);
      const crossSite = await signUp(address(), {
        Origin: 'https://evil.example',
      });
      expect(crossSite.status).toBe(403);
      expect(cookieFrom(crossSite, name)).toBeUndefined();
      expect(sent).toHaveLength(0);

      // No Origin: not a browser on this site, so there is no browser to remember.
      const scripted = await signUp(address(), { Origin: '' });
      expect(scripted.status).toBe(200);
      const { signInOnConfirm } = await open(
        sent[0],
        pair(cookieFrom(scripted, name)),
      );
      expect(signInOnConfirm).toBe(false);
    });
  }, 60000);
});
