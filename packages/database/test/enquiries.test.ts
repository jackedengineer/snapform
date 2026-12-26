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
import { scheduleDeletion } from '../src/deletion.ts';
import { listResponses } from '../src/responses.ts';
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
async function withQueue(
  count: number,
  run: (
    tx: Transaction,
    fixture: Awaited<ReturnType<typeof seedResponses>>,
    since: string,
  ) => Promise<void>,
) {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  const rollback = Error('Rollback waiting fixtures');
  try {
    await expect(
      db.transaction(async (tx) => {
        await run(
          tx,
          await seedResponses(tx, 'Waiting QA', count),
          new Date(Date.now() - 3600000).toISOString(),
        );
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await close();
  }
}
// The answers page links a waiting person to Today, so the two must agree.
it(
  'marks who is still waiting in the answers list exactly as Today does',
  () =>
    withQueue(4, async (tx, { actor, workspaceId, formId, ids }, since) => {
      const [replied, done, later, gone] = ids;
      const agree = async () => {
        const today = await getToday(tx, actor, workspaceId, { since }),
          list = await listResponses(tx, actor, workspaceId, formId);
        const waiting = list.responses
          .filter((row) => row.waiting)
          .map((row) => row.id)
          .sort();
        expect(waiting).toEqual(today.waiting.map((item) => item.id).sort());
        return waiting;
      };
      expect(await agree()).toEqual([...ids].sort());
      const reply = {
        id: crypto.randomUUID(),
        to: 'qa@example.invalid',
        body: 'Hello',
      };
      await queueEnquiryReply(tx, actor, workspaceId, replied, reply);
      await setEnquiryState(tx, actor, workspaceId, done, { state: 'done' });
      await setEnquiryState(tx, actor, workspaceId, later, {
        state: 'later',
        until: new Date(Date.now() + 3600000).toISOString(),
      });
      await scheduleDeletion(
        tx,
        actor,
        workspaceId,
        { kind: 'response', targetId: gone },
        {
          requestId: crypto.randomUUID(),
          confirmation: 'DELETE',
          acknowledgeDeletion: true,
        },
      );
      expect(await agree()).toEqual([]);
      // An undone reply and a person put back are waiting again.
      await undoEnquiryReply(tx, actor, workspaceId, replied, reply.id);
      await setEnquiryState(tx, actor, workspaceId, done, { state: 'waiting' });
      expect(await agree()).toEqual([replied, done].sort());
    }),
  30000,
);
it(
  'keeps the person a link asked for on Today, however long the queue',
  () =>
    withQueue(22, async (tx, { actor, workspaceId, ids }, since) => {
      const page = await getToday(tx, actor, workspaceId, { since }),
        shown = page.waiting.map((item) => item.id),
        person = ids.find((id) => !shown.includes(id));
      expect(shown).toHaveLength(20);
      expect(page.waitingCount).toBe(22);
      if (!person) throw Error('Someone past the first twenty required');
      const asked = await getToday(tx, actor, workspaceId, { since, person });
      expect(asked.waiting.map((item) => item.id)).toEqual([...shown, person]);
      expect(asked.waitingCount).toBe(22);
      // Already in the list, a stranger, or no longer waiting: nobody is added.
      for (const other of [shown[3], crypto.randomUUID()])
        expect(
          (
            await getToday(tx, actor, workspaceId, { since, person: other })
          ).waiting.map((item) => item.id),
        ).toEqual(shown);
      await setEnquiryState(tx, actor, workspaceId, person, { state: 'done' });
      const after = await getToday(tx, actor, workspaceId, { since, person });
      expect(after.waiting.map((item) => item.id)).not.toContain(person);
      expect(after.waiting).toHaveLength(20);
    }),
  60000,
);
