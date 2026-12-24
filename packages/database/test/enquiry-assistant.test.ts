import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { openDatabase } from '../src/client.ts';
import type { Transaction } from '../src/client.ts';
import {
  claimBrief,
  claimSubmittedBrief,
  finishBrief,
  getBusiness,
  saveBusiness,
} from '../src/enquiry-assistant.ts';
import { getToday } from '../src/enquiries.ts';
import { user } from '../src/schema.ts';
import { membership } from '../src/workspace-schema.ts';
import { seedForm, seedResponses } from './fixtures/forms.ts';
// The application's own login: row security and grants are really in force. The
// rules inside the functions are proven by scripts/verify-enquiry-assistant.ts.
it('lets only the owner turn reading on, and nobody else see or write a brief', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  const rollback = Error('Rollback assistant fixtures');
  const since = new Date(Date.now() - 3600000).toISOString();
  const input = {
    readsEnquiries: true,
    profile: {
      version: 1,
      fields: { offer: { text: 'Websites', source: 'owner' } },
    },
  };
  try {
    await expect(
      db.transaction(async (tx) => {
        const { actor, workspaceId, publicId, ids } = await seedResponses(
            tx,
            'Assistant QA',
          ),
          stranger = await seedForm(tx, 'Stranger QA'),
          editor = crypto.randomUUID(),
          viewer = crypto.randomUUID(),
          [response] = ids;
        await getToday(tx, actor, workspaceId, { since });
        await tx.insert(user).values(
          [editor, viewer].map((id) => ({
            id,
            name: 'Member QA',
            email: `${id}@example.invalid`,
            emailVerified: true,
          })),
        );
        await tx.insert(membership).values([
          { workspaceId, userId: editor, role: 'editor' },
          { workspaceId, userId: viewer, role: 'viewer' },
        ]);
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

        for (const who of [editor, viewer, stranger.actor])
          await refused((inner) =>
            saveBusiness(inner, who, workspaceId, input),
          ).toThrow();
        await saveBusiness(tx, actor, workspaceId, input);
        expect(await getBusiness(tx, viewer, workspaceId)).toEqual({
          ...input,
          canEdit: false,
        });
        expect((await getBusiness(tx, editor, workspaceId)).canEdit).toBe(
          false,
        );
        // An editor's own SQL can't switch it either: the row is out of reach.
        const { rowCount } = await tx.execute(
          sql`update public.business_card set reads_enquiries=false`,
        );
        expect(rowCount).toBe(0);

        for (const who of [viewer, stranger.actor])
          await refused((inner) =>
            claimBrief(inner, who, workspaceId, response),
          ).toThrow();
        const claim = await claimSubmittedBrief(
          tx,
          publicId,
          response,
          response.replaceAll('-', '').repeat(2),
        );
        if (claim.state !== 'claimed') throw Error('Expected a claim');
        expect(
          (await claimBrief(tx, editor, workspaceId, response)).state,
        ).toBe('reading');
        const brief = {
          spam: false,
          summary: { text: 'Has a budget.', from: [0] },
          points: [],
          replies: [],
        };
        const usage = { input: 1, output: 1 },
          model = 'claude-haiku-5-5';
        expect(
          await finishBrief(tx, crypto.randomUUID(), {
            outcome: 'read',
            brief,
            model,
            usage,
          }),
        ).toBe(false);
        expect(
          await finishBrief(tx, claim.token, {
            outcome: 'read',
            brief,
            model,
            usage,
          }),
        ).toBe(true);
        const page = await getToday(
          tx,
          viewer,
          workspaceId,
          { since },
          { assistant: true },
        );
        expect(page.waiting.find(({ id }) => id === response)?.brief).toEqual(
          brief,
        );

        // Inside their own workspace, nobody else's card or brief is visible.
        await getToday(tx, stranger.actor, stranger.workspaceId, { since });
        for (const table of ['business_card', 'enquiry_brief'])
          expect(
            (await tx.execute(sql`select * from ${sql.identifier(table)}`))
              .rows,
          ).toEqual([]);
        await getToday(tx, actor, workspaceId, { since });
        await denied(sql`update public.enquiry_brief set content='{}'`);
        await denied(sql`delete from public.enquiry_brief`);
        await denied(sql`select * from public.ai_call`);
        await denied(sql`delete from public.ai_call`);
        await denied(
          sql`select * from public.reserve_enquiry_brief(${workspaceId}::uuid,${response}::uuid)`,
        );
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await close();
  }
}, 30000);
