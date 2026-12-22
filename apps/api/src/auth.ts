import { betterAuth } from 'better-auth/minimal';
import { createAuthMiddleware, isAPIError } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { Database, Transaction } from '@snapform/database';
import * as schema from '@snapform/database/schema';
import type { AuthMessage } from './email.ts';
import {
  forgettableSignup,
  rememberSignup,
  signupCookie,
  signupMemory,
} from './signup-browser.ts';

export function createAuth(
  db: Database | Transaction,
  config: {
    baseURL: string;
    secret: string;
    sendEmail?: (message: AuthMessage) => Promise<void>;
    backgroundTask?: (promise: Promise<unknown>) => void;
    // Set per request, and only when signedUpHere() accepted the link and
    // the browser together: confirming the address then signs that browser in.
    signInOnConfirm?: boolean;
  },
) {
  const origin = new URL(config.baseURL);
  if (
    config.secret.length < 32 ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    (origin.protocol !== 'https:' &&
      !['http://localhost', 'http://127.0.0.1'].includes(
        `${origin.protocol}//${origin.hostname}`,
      ))
  ) {
    throw new Error(
      'A trusted application origin and secure auth secret are required.',
    );
  }
  const secure = origin.protocol === 'https:';
  return betterAuth({
    appName: 'Snapform',
    baseURL: origin.origin,
    secret: config.secret,
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    trustedOrigins: [origin.origin],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 900,
      revokeSessionsOnPasswordReset: true,
      ...(config.sendEmail
        ? {
            sendResetPassword: async ({
              user,
              url,
            }: {
              user: { email: string };
              url: string;
            }) => config.sendEmail?.({ kind: 'reset', to: user.email, url }),
          }
        : {}),
    },
    ...(config.sendEmail
      ? {
          emailVerification: {
            sendOnSignUp: true,
            sendOnSignIn: false,
            expiresIn: signupMemory,
            autoSignInAfterVerification: config.signInOnConfirm === true,
            sendVerificationEmail: async ({
              user,
              url,
            }: {
              user: { email: string };
              url: string;
            }) => config.sendEmail?.({ kind: 'verify', to: user.email, url }),
          },
        }
      : {}),
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    account: {
      encryptOAuthTokens: true,
      accountLinking: { disableImplicitLinking: true },
    },
    advanced: {
      cookiePrefix: 'snapform',
      ...(config.backgroundTask
        ? { backgroundTasks: { handler: config.backgroundTask } }
        : {}),
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
    },
    hooks: {
      // A browser signed in by its link goes on to its form, not to sign-in.
      before: createAuthMiddleware(async (ctx) => {
        if (config.signInOnConfirm === true && ctx.path === '/verify-email')
          return {
            context: {
              query: { ...ctx.query, callbackURL: '/app?confirmed=1' },
            },
          };
      }),
      after: createAuthMiddleware(async (ctx) => {
        const reply: unknown = ctx.context.returned;
        if (ctx.path !== '/sign-up/email' || isAPIError(reply)) return;
        const made =
          typeof reply === 'object' && reply !== null && 'user' in reply
            ? reply.user
            : null;
        const id =
          typeof made === 'object' && made !== null && 'id' in made
            ? made.id
            : null;
        // Only the request that created the account gets a real cookie: a
        // repeat sign-up for a taken address is answered with a made-up user
        // that is not stored, so the person who set the password is the only
        // one a confirmation link can sign in. A page on another site cannot
        // plant the cookie either.
        const account =
          typeof id === 'string' &&
          ctx.request?.headers.get('origin') === origin.origin
            ? await ctx.context.internalAdapter.findUserById(id)
            : null;
        const now = Date.now();
        ctx.setCookie(
          signupCookie(secure),
          account && !account.emailVerified
            ? await rememberSignup(config.secret, account.email, now)
            : forgettableSignup(now),
          {
            httpOnly: true,
            secure,
            sameSite: 'lax',
            path: '/api/auth/verify-email',
            maxAge: signupMemory,
          },
        );
      }),
    },
    logger: { disabled: true },
    telemetry: { enabled: false },
  });
}
