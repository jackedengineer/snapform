import { expect, it } from 'vitest';
import { businessInputSchema } from './enquiry-assistant.ts';

const offer = { text: 'Wedding photography in Jaipur', source: 'owner' };
const save = (readsEnquiries: boolean, fields: object) =>
  businessInputSchema.safeParse({
    readsEnquiries,
    profile: { version: 1, fields },
  }).success;

it('starts reading only when Claude knows what the business does', () => {
  expect(save(true, { offer })).toBe(true);
  expect(save(true, {})).toBe(false);
  expect(save(false, {})).toBe(true);
});

it('refuses unknown fields and an oversized card', () => {
  expect(save(true, { offer, website: offer })).toBe(false);
  expect(
    save(true, { offer: { text: 'x'.repeat(241), source: 'owner' } }),
  ).toBe(false);
});
