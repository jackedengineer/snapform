import { sql } from 'drizzle-orm';
import { createWorkspaceSchema } from '@snapform/contracts/workspace';
import type { Database, Transaction } from './client.ts';
import { inWorkspace } from './workspaces.ts';
type Connection = Database | Transaction;
const identity = createWorkspaceSchema.shape.id;

/**
 * Counts one form build before Claude is called. Returns the claim to settle
 * afterwards, or null when the workspace, the person or the site has used the
 * day's builds. Throws as any workspace write does when the actor may not
 * edit forms here.
 */
export async function claimFormBuild(
  db: Connection,
  actor: string,
  rawWorkspace: string,
) {
  const workspaceId = identity.parse(rawWorkspace);
  return inWorkspace(db, actor, workspaceId, 'forms.write', async (tx) => {
    const [row] = (
      await tx.execute<{ outcome: 'claimed' | 'limit'; token: string | null }>(
        sql`select * from public.claim_form_build(${workspaceId}::uuid)`,
      )
    ).rows;
    return row?.outcome === 'claimed' ? row.token : null;
  });
}
export type FormBuildResult = {
  outcome: 'built' | 'refused' | 'incomplete' | 'rejected' | 'failed';
  model: string | null;
  usage: { input: number; output: number } | null;
};
/** Records what a claimed build used. False when it was already recorded. */
export async function finishFormBuild(
  db: Connection,
  token: string,
  { outcome, model, usage }: FormBuildResult,
) {
  const [row] = (
    await db.execute<{ saved: boolean }>(
      sql`select public.finish_form_build(${token}::uuid,${outcome},${model},${usage?.input ?? null}::integer,${usage?.output ?? null}::integer) as saved`,
    )
  ).rows;
  return row.saved;
}
