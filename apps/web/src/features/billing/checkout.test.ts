import { expect, it } from 'vitest';
import { paymentFailure } from './checkout';

const generic =
  'That payment didn’t go through. Try again or use another payment method.';
it('passes on Razorpay’s own reason for a failed payment', () => {
  expect(
    paymentFailure({
      error: {
        code: 'BAD_REQUEST_ERROR',
        description: 'Your payment was declined by the bank.',
        reason: 'payment_failed',
      },
    }),
  ).toBe(
    'That payment didn’t go through. Razorpay said: Your payment was declined by the bank.',
  );
});
it('falls back to a plain message when Razorpay gives no usable reason', () => {
  for (const response of [
    undefined,
    null,
    'failed',
    {},
    { error: null },
    { error: {} },
    { error: { description: 7 } },
    { error: { description: '   ' } },
  ])
    expect(paymentFailure(response)).toBe(generic);
});
it('keeps a long or oddly spaced reason to one short line', () => {
  const message = paymentFailure({
    error: { description: 'Card\n\tdeclined.  ' + 'x'.repeat(400) },
  });
  expect(message).toContain('Razorpay said: Card declined. xxx');
  expect(message).not.toMatch(/[\n\t]/);
  expect(message.length).toBeLessThanOrEqual(250);
  expect(message.endsWith('…')).toBe(true);
});
