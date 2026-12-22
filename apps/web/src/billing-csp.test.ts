import { expect, it } from 'vitest';
import { contentSecurityPolicy, samePolicy } from './content-security';

const nonce = '9f5c1c50-3c1e-4c55-8a39-4d6f0a3f2f11';
const directive = (policy: string, name: string) =>
  policy
    .split('; ')
    .find((part) => part.startsWith(name + ' '))
    ?.split(' ')
    .slice(1);

it('keeps every page to its own origin by default', () => {
  const policy = contentSecurityPolicy('/workspaces/abc', nonce);
  expect(directive(policy, 'script-src')).toEqual([
    "'self'",
    `'nonce-${nonce}'`,
  ]);
  expect(directive(policy, 'frame-src')).toEqual(["'self'"]);
  expect(directive(policy, 'connect-src')).toEqual(["'self'"]);
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain('razorpay');
});

it('allows Turnstile only on public forms', () => {
  const policy = contentSecurityPolicy('/f/some-form', nonce);
  for (const name of ['script-src', 'connect-src', 'frame-src'])
    expect(directive(policy, name)).toContain(
      'https://challenges.cloudflare.com',
    );
  expect(policy).not.toContain('razorpay');
});

it('allows Razorpay Checkout scripts and frames only on the billing page', () => {
  const billing = contentSecurityPolicy(
    '/workspaces/28765529-6337-4512-b148-f735ad07d28b/billing',
    nonce,
  );
  expect(directive(billing, 'script-src')).toEqual([
    "'self'",
    `'nonce-${nonce}'`,
    'https://checkout.razorpay.com',
  ]);
  expect(directive(billing, 'frame-src')).toEqual([
    "'self'",
    'https://api.razorpay.com',
    'https://checkout.razorpay.com',
  ]);
  expect(directive(billing, 'connect-src')).toEqual(["'self'"]);
  expect(billing).not.toContain('challenges.cloudflare.com');
  for (const path of [
    '/pricing',
    '/workspaces/x/billing/extra',
    '/workspaces/billing',
    '/f/workspaces/x/billing',
  ])
    expect(contentSecurityPolicy(path, nonce)).not.toContain('razorpay');
});

it('tells pages apart when the document they arrive in has another policy', () => {
  const billing = '/workspaces/28765529-6337-4512-b148-f735ad07d28b/billing';
  // A document keeps the policy it was served with: reaching billing from the
  // workspace, sign-in or pricing by in-app navigation would block Razorpay.
  for (const served of [
    '/workspaces/28765529-6337-4512-b148-f735ad07d28b',
    '/app',
    '/login',
    '/pricing',
    '/f/some-form',
  ])
    expect(samePolicy(served, billing)).toBe(false);
  // Leaving billing or a form drops what only that page may load or allow.
  expect(samePolicy(billing, '/app')).toBe(false);
  expect(samePolicy('/f/some-form', '/')).toBe(false);
  expect(samePolicy('/f/some-form', '/f/some-form/x')).toBe(false);
  // Pages under one policy keep navigating without a reload.
  expect(samePolicy(billing, billing + '/')).toBe(true);
  expect(samePolicy('/app', '/workspaces/abc/forms/def')).toBe(true);
  expect(samePolicy('/', '/pricing')).toBe(true);
  expect(samePolicy('/f/one', '/f/two')).toBe(true);
});
