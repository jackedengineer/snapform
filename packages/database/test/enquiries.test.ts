import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { openDatabase } from '../src/client.ts';
import type { Transaction } from '../src/client.ts';
import {
  getToday,
  queueEnquiryReply,
  setEnquiryState,
  undoEnquiryReply,
} from '../src/enquiries.ts';
import { user } from '../src/schema.ts';
import { membership } from '../src/workspace-schema.ts';
import { seedForm, seedResponses } from './fixtures/forms.ts';
// The application's own login: row security and grants are really in force.
it('keeps enquiries and replies inside their workspace and the recipient fixed', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  const rollback = Error('Rollback enquiry fixtures');
  const since = new Date(Date.now() - 3600000).toISOString();
  try {
    await expect(
      db.transaction(async (tx) => {
        const { actor, workspaceId, ids } = await seedResponses(tx, 'Today QA'),
          stranger = await seedForm(tx, 'Stranger QA'),
          viewer = crypto.randomUUID(),
          [response] = ids,
          to = 'qa@example.invalid',
          reply = { id: crypto.randomUUID(), to, body: 'Hello' };
        // Also makes the owner the active member, who may add the viewer.
        await getToday(tx, actor, workspaceId, { since });
        await tx.insert(user).values({
          id: viewer,
          name: 'Viewer QA',
          email: `${viewer}@example.invalid`,
          emailVerified: true,
        });
        await tx
          .insert(membership)
          .values({ workspaceId, userId: viewer, role: 'viewer' });
        // A refusal aborts the transaction, so each one gets a savepoint.
        const refused = (run: (inner: Transaction) => Promise<unknown>) =>
          expect(
            tx.transaction(async (inner) => {
              await run(inner);
            }),
          ).rejects;
        const denied = (query: SQL) =>
          refused((inner) => inner.execute(query)).toMatchObject({
            cause: { code: '42501' },
          });

        await setEnquiryState(tx, actor, workspaceId, ids[1], {
          state: 'done',
        });
        const queued = await queueEnquiryReply(
          tx,
          actor,
          workspaceId,
          response,
          reply,
        );
        expect(queued.status).toBe('pending');
        const page = await getToday(tx, viewer, workspaceId, { since });
        expect(page.waitingCount).toBe(0);
        expect(page.done).toHaveLength(2);

        for (const who of [viewer, stranger.actor]) {
          await refused((inner) =>
            setEnquiryState(inner, who, workspaceId, response, {
              state: 'done',
            }),
          ).toThrow();
          await refused((inner) =>
            undoEnquiryReply(inner, who, workspaceId, response, reply.id),
          ).toThrow();
        }
        await refused((inner) =>
          getToday(inner, stranger.actor, workspaceId, { since }),
        ).toThrow();
        // Even inside their own workspace, nobody else's rows are visible.
        await getToday(tx, stranger.actor, stranger.workspaceId, { since });
        for (const table of ['enquiry_reply', 'enquiry_state'])
          expect(
            (await tx.execute(sql`select * from ${sql.identifier(table)}`))
              .rows,
          ).toEqual([]);

        // No request can readdress, invent, erase or send a reply directly.
        await getToday(tx, actor, workspaceId, { since });
        await denied(
          sql`update public.enquiry_reply set recipient_email='other@example.invalid'`,
        );
        await denied(sql`delete from public.enquiry_reply`);
        await denied(
          sql`insert into public.enquiry_reply select * from public.enquiry_reply`,
        );
        await denied(
          sql`select * from public.claim_enquiry_replies(1,${reply.id}::uuid)`,
        );
        expect(
          await undoEnquiryReply(tx, actor, workspaceId, response, reply.id),
        ).toBeTruthy();
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await close();
  }
}, 30000);
