import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { openTimes } from '@snapform/contracts/call-times';
import {
  bookClientCall,
  cancelWorkspaceCall,
  getCallSettings,
  readClientCall,
  saveCallHours,
} from '../src/calls.ts';
import { openDatabase } from '../src/client.ts';
import type { Transaction } from '../src/client.ts';
import { getToday, queueEnquiryReply } from '../src/enquiries.ts';
import { user } from '../src/schema.ts';
import { membership } from '../src/workspace-schema.ts';
import { seedForm, seedResponses } from './fixtures/forms.ts';
// The application's own login: row security and grants are really in force.
it('keeps hours, links and calls inside their workspace', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  const rollback = Error('Rollback call fixtures');
  const since = new Date(Date.now() - 3600000).toISOString();
  const hours = {
    timeZone: 'Asia/Kolkata',
    days: Array.from({ length: 7 }, () => ({ from: 540, to: 1020 })),
    minutes: 30,
    noticeHours: 1,
    place: 'Phone',
  };
  try {
    await expect(
      db.transaction(async (tx) => {
        const { actor, workspaceId, ids } = await seedResponses(tx, 'Calls QA'),
          stranger = await seedForm(tx, 'Stranger QA'),
          editor = crypto.randomUUID(),
          [response] = ids,
          link = crypto.randomUUID().replaceAll('-', '').repeat(2),
          reply = {
            id: crypto.randomUUID(),
            to: 'qa@example.invalid',
            body: 'Hello',
            offerCall: true,
          };
        await getToday(tx, actor, workspaceId, { since });
        await tx.insert(user).values({
          id: editor,
          name: 'Editor QA',
          email: `${editor}@example.invalid`,
          emailVerified: true,
        });
        await tx
          .insert(membership)
          .values({ workspaceId, userId: editor, role: 'editor' });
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

        // Only the owner decides when the workspace can talk.
        await refused((inner) =>
          saveCallHours(inner, editor, workspaceId, hours),
        ).toThrow('FORBIDDEN');
        await saveCallHours(tx, actor, workspaceId, hours);
        const seen = await getCallSettings(tx, editor, workspaceId);
        expect(seen).toMatchObject({ canEdit: false, hours: { revision: 1 } });
        await refused((inner) =>
          getCallSettings(inner, stranger.actor, workspaceId),
        ).toThrow();

        await queueEnquiryReply(tx, editor, workspaceId, response, reply, link);
        const offer = await readClientCall(tx, link);
        if (!offer) throw Error('Expected a call');
        const [startsAt] = openTimes(offer.hours, offer.busy, Date.now());
        await bookClientCall(tx, link, {
          startsAt,
          timeZone: 'UTC',
          revision: 1,
        });
        const page = await getToday(
          tx,
          actor,
          workspaceId,
          { since },
          { calls: true },
        );
        expect(page.calls?.next).toMatchObject([
          { id: response, callId: reply.id, startsAt, place: 'Phone' },
        ]);

        // Someone else's workspace sees and changes nothing.
        await getToday(tx, stranger.actor, stranger.workspaceId, { since });
        for (const query of [
          sql`select id from public.client_call`,
          sql`select * from public.call_hours`,
        ])
          expect((await tx.execute(query)).rows).toEqual([]);
        await refused((inner) =>
          cancelWorkspaceCall(
            inner,
            stranger.actor,
            stranger.workspaceId,
            response,
            reply.id,
          ),
        ).toThrow('CALL_NOT_FOUND');

        // No request can read a link, move a call or see an email directly.
        await getToday(tx, actor, workspaceId, { since });
        await denied(sql`select capability_hash from public.client_call`);
        await denied(sql`update public.client_call set starts_at=now()`);
        await denied(sql`select * from public.call_email`);
        await denied(sql`delete from public.call_hours`);
        await denied(sql`select * from public.live_client_call(${link})`);
        await denied(sql`select * from public.claim_call_emails(1)`);
        await cancelWorkspaceCall(tx, editor, workspaceId, response, reply.id);
        expect((await readClientCall(tx, link))?.cancelledBy).toBe('owner');
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await close();
  }
}, 30000);
