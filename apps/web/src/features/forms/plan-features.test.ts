import { expect, it } from 'vitest';
import { badgeRequired, uploadsAllowed } from './plan-features';

it('reads only the uploads flag from a billing response', () => {
  expect(uploadsAllowed({ billing: { features: { uploads: true } } })).toBe(
    true,
  );
  expect(uploadsAllowed({ billing: { features: { uploads: false } } })).toBe(
    false,
  );
});

it('refuses a billing response without a boolean uploads flag', () => {
  for (const value of [
    null,
    {},
    { billing: {} },
    { billing: { features: {} } },
    { billing: { features: { uploads: 'yes' } } },
  ])
    expect(() => uploadsAllowed(value)).toThrow('Invalid billing response');
});

it('reads whether clients see the Snapform badge', () => {
  const plan = (badge: unknown) => ({
    billing: { features: { badgeRequired: badge } },
  });
  expect(badgeRequired(plan(true))).toBe(true);
  expect(badgeRequired(plan(false))).toBe(false);
  expect(() => badgeRequired(plan(undefined))).toThrow(
    'Invalid billing response',
  );
});
