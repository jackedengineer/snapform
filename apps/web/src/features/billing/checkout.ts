// Razorpay Standard Checkout for subscriptions, loaded only by the billing page.
// https://razorpay.com/docs/payments/subscriptions/integration-guide/
type Checkout = new (options: {
  key: string;
  subscription_id: string;
  /** 1 opens Razorpay's card change for a subscription instead of a payment. */
  subscription_card_change?: 0 | 1;
  name: string;
  description: string;
  handler: () => void;
  modal: { ondismiss: () => void };
}) => {
  open: () => void;
  /** Fires for each failed attempt; Razorpay's window stays open for another. */
  on: (event: 'payment.failed', listener: (response: unknown) => void) => void;
};
declare global {
  interface Window {
    Razorpay?: Checkout;
  }
}
let loading: Promise<Checkout> | undefined;
export function loadCheckout() {
  loading ??= new Promise<Checkout>((resolve, reject) => {
    const script = document.createElement('script');
    // A failed or stalled load can be retried; the page never waits forever.
    const fail = () => {
      clearTimeout(timer);
      loading = undefined;
      script.remove();
      reject(Error());
    };
    const timer = setTimeout(fail, 15000);
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => {
      clearTimeout(timer);
      if (window.Razorpay) resolve(window.Razorpay);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}
/** One plain line for Razorpay's payment.failed response, whatever shape it has. */
export function paymentFailure(response: unknown) {
  const failed = 'That payment didn’t go through.',
    description = (response as { error?: { description?: unknown } } | null)
      ?.error?.description,
    reason =
      typeof description === 'string'
        ? description.replace(/\s+/g, ' ').trim()
        : '';
  if (!reason) return `${failed} Try again or use another payment method.`;
  const line = `${failed} Razorpay said: ${reason}`;
  return line.length > 250 ? line.slice(0, 249) + '…' : line;
}
