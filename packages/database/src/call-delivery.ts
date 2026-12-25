import { sql } from 'drizzle-orm';
import type { EmailOutcome } from '@snapform/contracts/notifications';
import type { Database, Transaction } from './client.ts';
import type { ReplyClaim } from './enquiry-delivery.ts';
type Connection = Database | Transaction;
/** One email about a call. Never log it. */
export type CallEmailContent = {
  callId: string;
  capabilityHash: string;
  workspaceId: string;
  audience: 'client' | 'owner';
  kind: 'booked' | 'moved' | 'cancelled';
  change: number;
  startsAt: string;
  endsAt: string;
  /** The reader's own zone, and the other person's. */
  timeZone: string;
  otherZone: string;
  /** Null once the call is cancelled. */
  place: string | null;
  business: string;
  formTitle: string;
  clientName: string | null;
  clientEmail: string;
  senderEmail: string;
};
export async function claimCallEmails(
  db: Connection,
  callId?: string,
): Promise<ReplyClaim[]> {
  const { rows } = await db.execute<{
    id: string;
    lease_token: string;
    recipient: string;
    first_attempt_at: Date | string;
  }>(
    sql`select * from public.claim_call_emails(${callId ? 2 : 5},${callId ?? null}::uuid)`,
  );
  return rows.map((row) => ({
    id: row.id,
    leaseToken: row.lease_token,
    recipient: row.recipient,
    firstAttemptAt: new Date(row.first_attempt_at).toISOString(),
  }));
}
/** Null when the call has changed again since, or its response is going. */
export async function prepareCallEmail(
  db: Connection,
  claim: ReplyClaim,
): Promise<CallEmailContent | null> {
  const { rows } = await db.execute<{
    call_id: string;
    capability_hash: string;
    workspace_id: string;
    audience: CallEmailContent['audience'];
    kind: CallEmailContent['kind'];
    change: number;
    starts_at: Date | string;
    ends_at: Date | string;
    time_zone: string;
    other_zone: string;
    place: string | null;
    business: string;
    form_title: string;
    client_name: string | null;
    client_email: string;
    sender_email: string;
  }>(
    sql`select * from public.prepare_call_email(${claim.id}::uuid,${claim.leaseToken}::uuid)`,
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    callId: row.call_id,
    capabilityHash: row.capability_hash,
    workspaceId: row.workspace_id,
    audience: row.audience,
    kind: row.kind,
    change: row.change,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    timeZone: row.time_zone,
    otherZone: row.other_zone,
    place: row.place,
    business: row.business,
    formTitle: row.form_title,
    clientName: row.client_name,
    clientEmail: row.client_email,
    senderEmail: row.sender_email,
  };
}
export async function recordCallEmail(
  db: Connection,
  claim: ReplyClaim,
  outcome: EmailOutcome,
): Promise<boolean> {
  const { rows } = await db.execute<{ recorded: boolean }>(
    sql`select public.record_call_email(${claim.id}::uuid,${claim.leaseToken}::uuid,${outcome.status},${outcome.status === 'accepted' ? outcome.providerId : null}::uuid,${'reason' in outcome ? outcome.reason : null},${outcome.status === 'retry' ? outcome.delaySeconds : 0}::integer) as recorded`,
  );
  if (typeof rows[0]?.recorded !== 'boolean')
    throw Error('Invalid call email receipt');
  return rows[0].recorded;
}
/** The hash of the link a reply being sent must carry, if it offers times. */
export async function replyCallHash(
  db: Connection,
  claim: ReplyClaim,
): Promise<string | null> {
  const { rows } = await db.execute<{ hash: string | null }>(
    sql`select public.reply_call_hash(${claim.id}::uuid,${claim.leaseToken}::uuid) as hash`,
  );
  return rows[0]?.hash ?? null;
}
