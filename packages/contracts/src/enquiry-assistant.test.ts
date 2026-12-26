import { expect, it } from 'vitest';
import { briefReceiptSchema } from './enquiry-assistant.ts';

it('says when the month’s readings are used up, apart from having none', () => {
  expect(briefReceiptSchema.parse({ state: 'limit' })).toEqual({
    state: 'limit',
  });
  expect(
    briefReceiptSchema.safeParse({ state: 'limit', brief: {} }).success,
  ).toBe(false);
  expect(briefReceiptSchema.safeParse({ state: 'paused' }).success).toBe(false);
});
