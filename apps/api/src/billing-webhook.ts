import { openDatabase } from '@snapform/database';
import { applyBillingEvent } from '@snapform/database/billing';
import {
  maxWebhookBody as limit,
  toBillingEvent,
  verifyRazorpaySignature,
} from '@snapform/contracts/razorpay';
import type { BillingEvent } from '@snapform/contracts/billing-server';
import { razorpayConfig } from './razorpay.ts';
import type { AuthEnvironment } from './environment.ts';

export const razorpayWebhookPath = '/api/v1/billing/razorpay/webhook';
type Apply = (
  event: BillingEvent,
) => Promise<'applied' | 'ignored' | 'duplicate'>;
type Delivery = {
  status: number;
  body: unknown;
  headers?: HeadersInit;
  /** Known only once the signature has verified. */
  type?: string;
  outcome?: Awaited<ReturnType<Apply>>;
};
const refused = (status: number, code: string, type?: string): Delivery => ({
  status,
  body: { error: { code } },
  type,
});
/** Reads at most limit bytes; null when the body is larger. */
async function readBounded(request: Request) {
  if (Number(request.headers.get('content-length') ?? 0) > limit) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done;) {
    size += part.value.byteLength;
    if (size > limit) {
      await reader?.cancel();
      return null;
    }
    chunks.push(part.value);
    part = await reader?.read();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
function persist(environment: AuthEnvironment): Apply {
  return async (event) => {
    if (!environment.DATABASE_URL) throw Error('Database unavailable');
    const { db, close } = await openDatabase(environment.DATABASE_URL);
    try {
      return await applyBillingEvent(db, event);
    } finally {
      await close();
    }
  };
}
/**
 * Razorpay webhook: read at most 1 MiB, verify X-Razorpay-Signature over those
 * raw bytes (Web Crypto, constant time), dedupe by X-Razorpay-Event-Id in the
 * database, and only then change a plan. The event ID header is not signed, so
 * apply_billing_event also keeps state monotonic: a replayed or late event
 * cannot move a plan backwards. Unknown or foreign events are recorded as
 * ignored and acknowledged; storage failures ask for a retry.
 */
async function receive(
  request: Request,
  environment: AuthEnvironment,
  apply: Apply,
): Promise<Delivery> {
  if (request.method !== 'POST')
    return {
      ...refused(405, 'METHOD_NOT_ALLOWED'),
      headers: { Allow: 'POST' },
    };
  const config = razorpayConfig(environment);
  if (!config) return refused(503, 'BILLING_NOT_CONFIGURED');
  const body = await readBounded(request);
  if (!body) return refused(413, 'INVALID_EVENT');
  if (
    !(await verifyRazorpaySignature(
      body,
      request.headers.get('x-razorpay-signature'),
      config.webhookSecret,
    ))
  )
    return refused(401, 'SIGNATURE_INVALID');
  let event: BillingEvent | null = null;
  try {
    event = toBillingEvent(
      request.headers.get('x-razorpay-event-id'),
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)),
      config.plans,
    );
  } catch {
    // A signed but unreadable body is answered below as an invalid event.
  }
  // Signed by Razorpay but not in its documented shape.
  if (!event) return refused(400, 'INVALID_EVENT');
  try {
    const outcome = await apply(event);
    return { status: 200, body: { outcome }, type: event.type, outcome };
  } catch {
    return refused(503, 'BILLING_EVENT_UNCONFIRMED', event.type);
  }
}
/**
 * Answers one delivery and leaves one log line for it, so a payment that never
 * reached a plan can be traced to a rejected, ignored or unrecorded event. The
 * line carries the verified event type and never IDs, customer or payment
 * data; nothing from an unverified body is logged.
 */
export async function handleRazorpayWebhook(
  request: Request,
  environment: AuthEnvironment,
  apply: Apply = persist(environment),
) {
  const { status, body, headers, type, outcome } = await receive(
    request,
    environment,
    apply,
  );
  console[status === 200 ? 'log' : status < 500 ? 'warn' : 'error'](
    JSON.stringify({
      event: 'billing_webhook_completed',
      status,
      type,
      outcome,
    }),
  );
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}
