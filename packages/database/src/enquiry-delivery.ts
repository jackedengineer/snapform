import { sql } from 'drizzle-orm';
import type { EmailOutcome } from '@snapform/contracts/notifications';
import type { ProviderEmailReceipt } from '@snapform/contracts/provider-receipt';
import type { Database, Transaction } from './client.ts';
type Connection = Database | Transaction;
export type ReplyClaim = {
  id: string;
  leaseToken: string;
  recipient: string;
  firstAttemptAt: string;
};
/** What the client's email shows. Never log it. */
export type ReplyContent = {
  business: string;
  replyTo: string;
  formTitle: string;
  submittedAt: string;
  body: string;
};
export async function claimEnquiryReplies(
  db: Connection,
  id?: string,
): Promise<ReplyClaim[]> {
  const { rows } = await db.execute<{
    id: string;
    lease_token: string;
    recipient: string;
    first_attempt_at: Date | string;
  }>(
    sql`select * from public.claim_enquiry_replies(${id ? 1 : 5},${id ?? null}::uuid)`,
  );
  return rows.map((row) => ({
    id: row.id,
    leaseToken: row.lease_token,
    recipient: row.recipient,
    firstAttemptAt: new Date(row.first_attempt_at).toISOString(),
  }));
}
/** Null when the send is no longer allowed; the row then says why. */
export async function prepareEnquiryReply(
  db: Connection,
  claim: ReplyClaim,
): Promise<ReplyContent | null> {
  const { rows } = await db.execute<{
    business: string;
    reply_to: string;
    form_title: string;
    submitted_at: Date | string;
    body: string;
  }>(
    sql`select * from public.prepare_enquiry_reply(${claim.id}::uuid,${claim.leaseToken}::uuid)`,
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  if (
    rows.length !== 1 ||
    ![row.business, row.reply_to, row.form_title, row.body].every(
      (value) => typeof value === 'string',
    ) ||
    !Number.isFinite(new Date(row.submitted_at).getTime())
  )
    throw Error('Invalid reply receipt');
  return {
    business: row.business,
    replyTo: row.reply_to,
    formTitle: row.form_title,
    submittedAt: new Date(row.submitted_at).toISOString(),
    body: row.body,
  };
}
export async function recordEnquiryReply(
  db: Connection,
  claim: ReplyClaim,
  outcome: EmailOutcome,
): Promise<boolean> {
  const { rows } = await db.execute<{ recorded: boolean }>(
    sql`select public.record_enquiry_reply(${claim.id}::uuid,${claim.leaseToken}::uuid,${outcome.status},${outcome.status === 'accepted' ? outcome.providerId : null}::uuid,${'reason' in outcome ? outcome.reason : null},${outcome.status === 'retry' ? outcome.delaySeconds : 0}::integer) as recorded`,
  );
  if (typeof rows[0]?.recorded !== 'boolean')
    throw Error('Invalid reply attempt receipt');
  return rows[0].recorded;
}
export async function recordReplyProviderStatus(
  db: Connection,
  receipt: ProviderEmailReceipt,
): Promise<boolean> {
  const { rows } = await db.execute<{ recorded: boolean }>(
    sql`select public.record_reply_provider_status(${receipt.deliveryId}::uuid,${receipt.providerId}::uuid,${receipt.recipient},${receipt.status}) as recorded`,
  );
  if (typeof rows[0]?.recorded !== 'boolean')
    throw Error('Invalid provider receipt');
  return rows[0].recorded;
}
