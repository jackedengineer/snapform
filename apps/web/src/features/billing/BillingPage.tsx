import { useState } from 'react';
import type { BillingSummary } from '@snapform/contracts/billing';
import { cancelPlan, startCardUpdate, startCheckout } from './api';
import { loadCheckout, paymentFailure } from './checkout';
import { PlanChoices, proPrice } from './PlanChoices';
import { longDate, planStatus, resetDay } from './usage';
import { Usage, useBilling } from './UsageMeter';

function PlanActions({
  billing,
  workspaceId,
  refresh,
}: {
  billing: BillingSummary;
  workspaceId: string;
  refresh: () => Promise<{ data?: BillingSummary }>;
}) {
  const [interval, setInterval] = useState(billing.interval ?? 'monthly'),
    [currency, setCurrency] = useState(
      billing.currency && billing.currencies.includes(billing.currency)
        ? billing.currency
        : 'INR',
    ),
    [busy, setBusy] = useState(false),
    [confirming, setConfirming] = useState(false),
    [message, setMessage] = useState('');
  const pending = billing.status === 'pending';
  const renewing =
    billing.plan === 'pro' &&
    billing.status === 'active' &&
    !billing.cancelAtPeriodEnd;
  // Checkout success is not payment proof; the plan changes on Razorpay's webhook.
  async function confirmPaid() {
    setMessage('Payment received. Waiting for Razorpay to confirm it…');
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      if ((await refresh()).data?.plan === 'pro')
        return setMessage('Pro is active.');
    }
    setMessage(
      'Razorpay hasn’t confirmed the payment yet. Refresh this page in a few minutes.',
    );
  }
  async function run(action: () => Promise<void>, starting = '') {
    setBusy(true);
    setMessage(starting);
    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : 'Razorpay didn’t load. Check your connection or ad blocker, then try again.',
      );
      setBusy(false);
    }
  }
  // The page says what it is doing until Razorpay's window is up. After that
  // Razorpay shows its own progress, keeps its window open after a failed
  // attempt, and can close on an error of its own without calling back, so
  // the button never waits on a callback.
  async function openRazorpay(
    checkout: { key: string; subscriptionId: string },
    description: string,
    closed: string,
    done: () => void,
    cardChange = false,
  ) {
    const Razorpay = await loadCheckout();
    let finished = false,
      failure = '';
    const razorpay = new Razorpay({
      key: checkout.key,
      subscription_id: checkout.subscriptionId,
      ...(cardChange && { subscription_card_change: 1 }),
      name: 'Snapform',
      description,
      handler: () => {
        finished = true;
        done();
      },
      modal: {
        ondismiss: () => {
          if (!finished) setMessage(failure || closed);
        },
      },
    });
    razorpay.on('payment.failed', (response) => {
      failure = paymentFailure(response);
      setMessage(failure);
    });
    razorpay.open();
    setBusy(false);
    setMessage('');
  }
  const upgrade = () =>
    run(
      async () =>
        openRazorpay(
          await startCheckout(workspaceId, { interval, currency }),
          'Pro, ' + proPrice(interval, currency),
          'Razorpay was closed before a payment went through.',
          () => {
            setBusy(true);
            void confirmPaid().finally(() => setBusy(false));
          },
        ),
      'Opening Razorpay…',
    );
  // Razorpay's card change for the subscription it is retrying; the next
  // retry uses the new card, and the webhook confirms the payment.
  const updateCard = () =>
    run(
      async () =>
        openRazorpay(
          await startCardUpdate(workspaceId),
          'Update the card for Pro',
          'Razorpay was closed before the card was changed.',
          () => {
            setMessage('Card updated. Razorpay uses it for the next retry.');
            void refresh();
          },
          true,
        ),
      'Opening Razorpay…',
    );
  const cancel = () =>
    run(async () => {
      await cancelPlan(workspaceId);
      await refresh();
      setConfirming(false);
      setBusy(false);
      setMessage('Pro won’t renew. Live forms stay live after it ends.');
    });
  return (
    <section className="usage-meter" aria-labelledby="change-title">
      {pending ? (
        <>
          <h2 id="change-title">Update your card</h2>
          <p>
            Razorpay couldn’t take the last Pro payment and is retrying it. Add
            a card that works and the next retry uses it.
          </p>
          <button
            type="button"
            className="button primary compact-button"
            disabled={busy}
            onClick={() => void updateCard()}
          >
            Update card with Razorpay
          </button>
        </>
      ) : renewing ? (
        <>
          <h2 id="change-title">Cancel Pro</h2>
          <p>
            Pro stays until{' '}
            {longDate.format(new Date(billing.currentPeriodEnd ?? 0))}. After
            that the workspace moves to Free and nothing is deleted.
          </p>
          <CancelChoices
            confirming={confirming}
            busy={busy}
            onAsk={() => setConfirming(true)}
            onKeep={() => setConfirming(false)}
            onCancel={() => void cancel()}
          />
        </>
      ) : (
        <>
          <h2 id="change-title">Upgrade to Pro</h2>
          <PlanChoices
            interval={interval}
            currency={currency}
            currencies={billing.currencies}
            onInterval={setInterval}
            onCurrency={setCurrency}
          />
          <button
            type="button"
            className="button primary compact-button"
            disabled={busy}
            onClick={() => void upgrade()}
          >
            Pay {proPrice(interval, currency)} with Razorpay
          </button>
        </>
      )}
      {message && (
        <p role="status" className="usage-note">
          {message}
        </p>
      )}
    </section>
  );
}
export function BillingPage({ workspaceId }: { workspaceId: string }) {
  const query = useBilling(workspaceId),
    billing = query.data;
  return (
    <div className="workspace-home settings-page">
      <h1>Plan and billing</h1>
      {query.isPending ? (
        <p role="status">Loading your plan…</p>
      ) : !billing ? (
        <p role="alert" className="request-error">
          {query.error?.message}{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </p>
      ) : (
        <>
          <section className="usage-meter" aria-labelledby="plan-title">
            <h2 id="plan-title">{billing.plan === 'pro' ? 'Pro' : 'Free'}</h2>
            {planStatus(billing) && <p>{planStatus(billing)}</p>}
            <Usage billing={billing} />
            <p className="usage-note">
              Responses reset on {resetDay.format(new Date(billing.resetsAt))}.
              Seats: {billing.seatsUsed} of {billing.seatLimit}.
            </p>
          </section>
          {billing.configured && billing.role === 'owner' && (
            <PlanActions
              billing={billing}
              workspaceId={workspaceId}
              refresh={query.refetch}
            />
          )}
          <p className="usage-note">
            {!billing.configured
              ? 'Upgrading isn’t open yet. '
              : billing.role !== 'owner'
                ? 'Only the workspace owner can change the plan. '
                : ''}
            {billing.plan !== 'pro' && (
              <a href="/pricing">Compare Free and Pro</a>
            )}
          </p>
        </>
      )}
    </div>
  );
}
// Keep Pro takes the place of "Cancel Pro…" and takes over its focus, so the
// second click of a double-click, or Enter pressed twice, keeps the plan.
export function CancelChoices({
  confirming,
  busy,
  onAsk,
  onKeep,
  onCancel,
}: {
  confirming: boolean;
  busy: boolean;
  onAsk: () => void;
  onKeep: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="billing-actions">
      {confirming ? (
        <>
          <button
            type="button"
            className="button primary compact-button"
            onClick={onKeep}
          >
            Keep Pro
          </button>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel at period end
          </button>
        </>
      ) : (
        <button type="button" className="text-button" onClick={onAsk}>
          Cancel Pro…
        </button>
      )}
    </div>
  );
}
