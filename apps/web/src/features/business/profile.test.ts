import { expect, it } from 'vitest';
import { businessInputSchema } from '@snapform/contracts/business';
import { problemWith, toProfile, valuesOf } from './profile';
const owner = (text: string) => ({ text, source: 'owner' as const });
it('saves what was written and leaves empty lines out', () => {
  const profile = toProfile(
    { offer: '  Websites for cafés ', tone: '  ' },
    null,
  );
  expect(profile).toEqual({
    version: 1,
    fields: { offer: owner('Websites for cafés') },
  });
  expect(
    businessInputSchema.safeParse({ readsEnquiries: true, profile }).success,
  ).toBe(true);
});
it('keeps lines this page doesn’t show, and removes cleared ones', () => {
  const before = {
    version: 1 as const,
    fields: {
      offer: owner('Logos'),
      tone: owner('Warm'),
      neverAsk: owner('Age'),
    },
  };
  expect(valuesOf(before)).toMatchObject({ offer: 'Logos', tone: 'Warm' });
  expect(toProfile({ ...valuesOf(before), tone: '' }, before).fields).toEqual({
    offer: owner('Logos'),
    neverAsk: owner('Age'),
  });
});
it('explains what stops it from being saved', () => {
  const empty = toProfile({}, null);
  expect(problemWith(empty, true)).toMatch(/what you do/);
  expect(problemWith(empty, false)).toBeNull();
  const long = toProfile(
    {
      offer: 'a'.repeat(240),
      fit: 'b'.repeat(240),
      mustKnow: 'c'.repeat(300),
      budgets: 'd'.repeat(160),
      timelines: 'e'.repeat(160),
      tone: 'f'.repeat(110),
    },
    null,
  );
  expect(problemWith(long, true)).toBe(
    'That’s 10 characters too long in total. Shorten any line.',
  );
});
