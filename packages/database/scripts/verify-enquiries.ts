import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { openDatabase } from '../src/client.ts';
import type { Transaction } from '../src/client.ts';
import { user } from '../src/schema.ts';
import { membership } from '../src/workspace-schema.ts';
import { scheduleDeletion } from '../src/deletion.ts';
import {
  getToday,
  queueEnquiryReply,
  setEnquiryState,
  undoEnquiryReply,
} from '../src/enquiries.ts';
import {
  claimEnquiryReplies,
  prepareEnquiryReply,
  recordEnquiryReply,
  recordReplyProviderStatus,
} from '../src/enquiry-delivery.ts';
import { seedResponses } from '../test/fixtures/forms.ts';

// Operator-only verification: one transaction, always rolled back. Before
// migration 0049 is applied it runs the migration inside the same transaction,
// so the change is proven without being kept.
if (!process.env.DATABASE_MIGRATION_URL)
  throw Error('Local operator configuration required');
const { db, close } = await openDatabase(process.env.DATABASE_MIGRATION_URL);
const rollback = Error('Expected verification rollback');
const to = 'qa@example.invalid';
const passed: string[] = [];
const check = (name: string) => passed.push(name);
// A failed statement aborts the transaction, so each refusal gets a savepoint.
async function refuses(
  tx: Transaction,
  code: string,
  run: (inner: Transaction) => Promise<unknown>,
) {
  await assert.rejects(
    tx.transaction(async (inner) => {
      await run(inner);
    }),
    (error: Error) => {
      const cause = error.cause as { message?: string; code?: string };
      return (
        error.message === code ||
        cause?.message === code ||
        cause?.code === code
      );
    },
    code,
  );
}
try {
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local statement_timeout='20s'`);
    await tx.execute(sql`set local idle_in_transaction_session_timeout='30s'`);
    const [{ present }] = (
      await tx.execute<{ present: boolean }>(
        sql`select to_regclass('public.enquiry_reply') is not null as present`,
      )
    ).rows;
    if (!present)
      for (const statement of (
        await readFile(
          new URL('../migrations/0049_today-enquiries.sql', import.meta.url),
          'utf8',
        )
      ).split('--> statement-breakpoint'))
        await tx.execute(sql.raw(statement));
    console.log(
      present ? 'Migration 0049 present.' : 'Migration 0049 trial-applied.',
    );

    const f = await seedResponses(tx, 'Enquiry QA'),
      { actor, workspaceId } = f,
      [first, second] = f.ids,
      now = Date.now(),
      since = new Date(now - 6 * 3600000).toISOString();
    const today = (who = actor) => getToday(tx, who, workspaceId, { since });
    const send = (id: string, response = first, body = 'Hello', who = actor) =>
      queueEnquiryReply(tx, who, workspaceId, response, { id, to, body });
    const due = () =>
      tx.execute(
        sql`update public.enquiry_reply set available_at=now() where workspace_id=${workspaceId}::uuid and status='pending'`,
      );
    await tx.execute(
      sql`update public.response_session set submitted_at=now()-interval '3 hours' where id=${second}::uuid`,
    );

    let page = await today();
    assert.equal(page.started, true);
    assert.equal(page.waitingCount, 2);
    assert.deepEqual(
      page.waiting.map((item) => item.id),
      [second, first],
    );
    assert.equal(page.waiting[0].email, to);
    assert.equal(page.waiting[0].why, 'new');
    assert.deepEqual(page.week, {
      received: 2,
      answered: 0,
      typicalMinutes: null,
    });
    check('whoever has waited longest is first; unfinished answers never show');

    const tomorrow = new Date(now + 24 * 3600000).toISOString();
    await setEnquiryState(tx, actor, workspaceId, first, {
      state: 'later',
      until: tomorrow,
    });
    page = await today();
    assert.equal(page.waitingCount, 1);
    assert.deepEqual(
      page.later.map((item) => [item.id, item.until]),
      [[first, tomorrow]],
    );
    await tx.execute(
      sql`update public.enquiry_state set until=now()-interval '1 minute' where session_id=${first}::uuid`,
    );
    page = await today();
    assert.deepEqual(
      page.waiting.map((item) => [item.id, item.why]),
      [
        [first, 'due'],
        [second, 'new'],
      ],
    );
    check('later leaves the queue and comes back first when its time arrives');

    await setEnquiryState(tx, actor, workspaceId, second, { state: 'done' });
    page = await today();
    assert.deepEqual(
      page.done.map((item) => [item.id, item.by, item.reply]),
      [[second, null, null]],
    );
    await setEnquiryState(tx, actor, workspaceId, second, { state: 'waiting' });
    assert.equal((await today()).waitingCount, 2);
    check('done and its undo');

    const undone = crypto.randomUUID();
    assert.equal((await send(undone)).status, 'pending');
    assert.equal((await send(undone)).status, 'pending');
    await refuses(tx, 'REPLY_CONFLICT', (inner) =>
      queueEnquiryReply(inner, actor, workspaceId, first, {
        id: undone,
        to,
        body: 'Other words',
      }),
    );
    await refuses(tx, 'ALREADY_ANSWERED', (inner) =>
      queueEnquiryReply(inner, actor, workspaceId, first, {
        id: crypto.randomUUID(),
        to,
        body: 'Hello',
      }),
    );
    await refuses(tx, 'ALREADY_ANSWERED', (inner) =>
      setEnquiryState(inner, actor, workspaceId, first, { state: 'waiting' }),
    );
    await refuses(tx, 'RECIPIENT_UNAVAILABLE', (inner) =>
      queueEnquiryReply(inner, actor, workspaceId, second, {
        id: crypto.randomUUID(),
        to: 'stranger@example.invalid',
        body: 'Hello',
      }),
    );
    check('one reply each, the same press twice sends once, no other address');

    assert.deepEqual(await claimEnquiryReplies(tx, undone), []);
    check('nothing can be claimed inside the undo window');
    const undo = (id: string, response = first) =>
      undoEnquiryReply(tx, actor, workspaceId, response, id);
    assert.deepEqual(await undo(undone), { undone: true });
    assert.deepEqual(await undo(undone), { undone: true });
    await due();
    assert.deepEqual(await claimEnquiryReplies(tx, undone), []);
    assert.equal((await today()).waitingCount, 2);
    check('an undone reply is never sent and the enquiry is waiting again');

    const sent = crypto.randomUUID();
    await send(sent, first, 'Hello again');
    await due();
    const [claim] = await claimEnquiryReplies(tx, sent);
    assert.equal(claim.recipient, to);
    assert.deepEqual(await undo(sent), { undone: false });
    const content = await prepareEnquiryReply(tx, claim);
    assert.equal(content?.body, 'Hello again');
    assert.equal(content?.business, 'Enquiry QA');
    assert.equal(content?.replyTo, `${actor}@example.invalid`);
    assert.equal(
      await prepareEnquiryReply(tx, {
        ...claim,
        leaseToken: crypto.randomUUID(),
      }),
      null,
    );
    const providerId = crypto.randomUUID();
    assert.equal(
      await recordEnquiryReply(tx, claim, { status: 'accepted', providerId }),
      true,
    );
    const receipt = {
      deliveryId: sent,
      providerId,
      recipient: to,
      status: 'delivered' as const,
    };
    assert.equal(await recordReplyProviderStatus(tx, receipt), true);
    assert.equal(
      await recordReplyProviderStatus(tx, { ...receipt, status: 'accepted' }),
      false,
    );
    page = await today();
    assert.equal(page.done[0].reply?.status, 'delivered');
    assert.equal(page.week.answered, 1);
    check('a claimed reply can’t be undone, is sent once and shows delivered');

    await recordReplyProviderStatus(tx, { ...receipt, status: 'bounced' });
    page = await today();
    assert.equal(page.waiting[0].id, first);
    assert.equal(page.waiting[0].why, 'failed');
    assert.deepEqual(page.waiting[0].failed, {
      body: 'Hello again',
      certain: true,
    });
    check('a bounced reply brings the enquiry back first with its words');

    const viewer = crypto.randomUUID(),
      stranger = crypto.randomUUID();
    await tx.insert(user).values(
      [viewer, stranger].map((id) => ({
        id,
        name: 'Enquiry reader',
        email: `${id}@example.invalid`,
        emailVerified: true,
      })),
    );
    await tx
      .insert(membership)
      .values({ workspaceId, userId: viewer, role: 'viewer' });
    assert.equal((await today(viewer)).role, 'viewer');
    await refuses(tx, 'FORBIDDEN', (inner) =>
      setEnquiryState(inner, viewer, workspaceId, second, { state: 'done' }),
    );
    await refuses(tx, 'WORKSPACE_NOT_FOUND', (inner) =>
      getToday(inner, stranger, workspaceId, { since }),
    );
    check('viewers read and can’t act; other people see nothing');

    // As the application itself, where row security applies.
    const asRuntime = await tx
      .transaction(async (inner) => {
        try {
          await inner.execute(sql`set local role snapform_runtime`);
          return true;
        } catch {
          return false;
        }
      })
      .catch(() => false);
    if (asRuntime) {
      const other = await seedResponses(tx, 'Other business');
      await tx.execute(sql`set local role snapform_runtime`);
      assert.equal((await today()).waitingCount, 2);
      const foreign = await tx.execute(
        sql`select id from public.enquiry_reply where workspace_id=${other.workspaceId}::uuid`,
      );
      assert.equal(foreign.rows.length, 0);
      await refuses(tx, '42501', (inner) =>
        inner.execute(
          sql`update public.enquiry_reply set body='x' where id=${sent}::uuid`,
        ),
      );
      await refuses(tx, 'RESPONSE_NOT_FOUND', (inner) =>
        setEnquiryState(inner, actor, workspaceId, other.ids[0], {
          state: 'done',
        }),
      );
      await tx.execute(sql`reset role`);
      check('row security holds for the application role');
    } else console.log('Application role checks need test:db after applying.');

    const gone = crypto.randomUUID();
    await send(gone, second);
    await due();
    const [held] = await claimEnquiryReplies(tx, gone);
    await scheduleDeletion(
      tx,
      actor,
      workspaceId,
      { kind: 'response', targetId: second },
      {
        requestId: crypto.randomUUID(),
        confirmation: 'DELETE',
        acknowledgeDeletion: true,
      },
    );
    assert.equal(await prepareEnquiryReply(tx, held), null);
    assert.equal(
      (await today()).waiting.some((item) => item.id === second),
      false,
    );
    await tx.execute(
      sql`delete from public.response_session where id in (${first}::uuid,${second}::uuid)`,
    );
    assert.equal(
      (
        await tx.execute(
          sql`select id from public.enquiry_reply where workspace_id=${workspaceId}::uuid`,
        )
      ).rows.length,
      0,
    );
    check('a scheduled deletion stops the send, and deleting removes replies');

    const privileges = (
      await tx.execute(sql`select p.proname as name,
        has_function_privilege('snapform_runtime',p.oid,'EXECUTE') as app,
        has_function_privilege('snapform_jobs',p.oid,'EXECUTE') as jobs
        from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
        ('enquiry_recipient','queue_enquiry_reply','undo_enquiry_reply','claim_enquiry_replies','prepare_enquiry_reply','record_enquiry_reply','record_reply_provider_status')
        order by p.proname`)
    ).rows;
    assert.deepEqual(
      privileges.map(({ name, app, jobs }) => [name, app, jobs]),
      [
        ['claim_enquiry_replies', false, true],
        ['enquiry_recipient', false, false],
        ['prepare_enquiry_reply', false, true],
        ['queue_enquiry_reply', true, false],
        ['record_enquiry_reply', false, true],
        ['record_reply_provider_status', false, true],
        ['undo_enquiry_reply', true, false],
      ],
    );
    check('each function belongs to one role');
    throw rollback;
  });
} catch (error) {
  for (const name of passed) console.log(`ok  ${name}`);
  if (error !== rollback) {
    const cause = (error as Error).cause as
      { code?: string; message?: string } | undefined;
    console.error(
      error instanceof assert.AssertionError
        ? error.message
        : `Verification failed: ${cause?.code ?? ''} ${cause?.message ?? (error as Error).message.slice(0, 200)}`,
    );
    process.exitCode = 1;
  } else console.log('Everything passed; rolled back.');
} finally {
  await close();
}
