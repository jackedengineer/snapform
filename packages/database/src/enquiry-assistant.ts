import { eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Answer } from '@snapform/contracts/answers';
import {
  businessInputSchema,
  businessSchema,
} from '@snapform/contracts/business';
import type { Business } from '@snapform/contracts/business';
import { enquiryAssistantBriefSchema } from '@snapform/contracts/enquiry-assistant';
import type { AssistantBrief } from '@snapform/contracts/enquiry-assistant';
import { capabilityHashSchema } from '@snapform/contracts/intake';
import type { FormDefinition } from '@snapform/contracts/form';
import type { BusinessProfile } from '@snapform/contracts/form-context';
import { can, createWorkspaceSchema } from '@snapform/contracts/workspace';
import { businessCard } from './assistant-schema.ts';
import type { Database, Transaction } from './client.ts';
import { inWorkspace } from './workspaces.ts';
type Connection = Database | Transaction;
const identity = createWorkspaceSchema.shape.id;

export async function getBusiness(
  db: Connection,
  actor: string,
  rawWorkspace: string,
): Promise<Business> {
  const workspaceId = identity.parse(rawWorkspace);
  return inWorkspace(
    db,
    actor,
    workspaceId,
    'responses.read',
    async (tx, role) => {
      const [card] = await tx
        .select({
          profile: businessCard.profile,
          readsEnquiries: businessCard.readsEnquiries,
        })
        .from(businessCard)
        .where(eq(businessCard.workspaceId, workspaceId));
      return businessSchema.parse({
        canEdit: can(role, 'assistant.manage'),
        readsEnquiries: card?.readsEnquiries ?? false,
        profile: card?.profile ?? null,
      });
    },
  );
}
export async function saveBusiness(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  raw: unknown,
): Promise<Business> {
  const workspaceId = identity.parse(rawWorkspace),
    { profile, readsEnquiries } = businessInputSchema.parse(raw);
  return inWorkspace(db, actor, workspaceId, 'assistant.manage', async (tx) => {
    // now() stands still inside a transaction; briefs compare exact times.
    const at = sql`clock_timestamp()`,
      values = { profile, readsEnquiries, updatedBy: actor, updatedAt: at };
    await tx
      .insert(businessCard)
      .values({ workspaceId, profileAt: at, ...values })
      .onConflictDoUpdate({
        target: businessCard.workspaceId,
        set: {
          ...values,
          profileAt: sql`case when ${businessCard.profile}=excluded.profile then ${businessCard.profileAt} else excluded.profile_at end`,
        },
      });
    return { canEdit: true, readsEnquiries, profile };
  });
}

export type BriefClaim =
  | {
      state: 'claimed';
      token: string;
      definition: FormDefinition;
      answers: Record<string, Answer>;
      profile: BusinessProfile;
    }
  | { state: 'ready'; brief: AssistantBrief }
  | { state: 'reading' | 'none' | 'limit' };
type ClaimRow = {
  outcome: 'claimed' | 'ready' | 'reading' | 'limit';
  token: string;
  definition: FormDefinition;
  answers: Record<string, Answer>;
  profile: BusinessProfile;
  content: unknown;
};
async function claim(db: Connection, query: SQL): Promise<BriefClaim> {
  const [row] = (await db.execute<ClaimRow>(sql`select * from ${query}`)).rows;
  if (!row) return { state: 'none' };
  const { outcome, token, definition, answers, profile } = row;
  if (outcome === 'claimed')
    return { state: 'claimed', token, definition, answers, profile };
  if (outcome === 'reading' || outcome === 'limit') return { state: outcome };
  const brief = enquiryAssistantBriefSchema.safeParse(row.content);
  return brief.success
    ? { state: 'ready', brief: brief.data }
    : { state: 'none' };
}
/** Asked by someone who may answer this enquiry. */
export async function claimBrief(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  rawResponse: string,
) {
  const workspaceId = identity.parse(rawWorkspace),
    id = identity.parse(rawResponse);
  return inWorkspace(db, actor, workspaceId, 'enquiries.answer', (tx) =>
    claim(
      tx,
      sql`public.claim_enquiry_brief(${workspaceId}::uuid,${id}::uuid)`,
    ),
  );
}
/** Asked by the API right after a client's submission, with that session's proof. */
export async function claimSubmittedBrief(
  db: Connection,
  rawPublic: string,
  rawSession: string,
  rawHash: string,
) {
  const publicId = identity.parse(rawPublic),
    id = identity.parse(rawSession),
    hash = capabilityHashSchema.parse(rawHash);
  return claim(
    db,
    sql`public.claim_submitted_brief(${publicId}::uuid,${id}::uuid,${hash})`,
  );
}
export type BriefResult = {
  outcome: 'read' | 'refused' | 'incomplete' | 'rejected' | 'failed';
  brief: AssistantBrief | null;
  model: string | null;
  usage: { input: number; output: number } | null;
};
/** False when another reader has taken over since. */
export async function finishBrief(
  db: Connection,
  token: string,
  { outcome, brief, model, usage }: BriefResult,
) {
  const content = brief ? JSON.stringify(brief) : null;
  const [row] = (
    await db.execute<{ saved: boolean }>(
      sql`select public.finish_enquiry_brief(${token}::uuid,${outcome},${content}::jsonb,${model},${usage?.input ?? null}::integer,${usage?.output ?? null}::integer) as saved`,
    )
  ).rows;
  return row.saved;
}
