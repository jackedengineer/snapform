import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { openTimes } from '@snapform/contracts/call-times';
import {
  bookClientCall,
  cancelClientCall,
  cancelWorkspaceCall,
  getCallSettings,
  readClientCall,
  saveCallHours,
} from '../src/calls.ts';
import {
  claimCallEmails,
  prepareCallEmail,
  recordCallEmail,
  replyCallHash,
} from '../src/call-delivery.ts';
import { openDatabase } from '../src/client.ts';
import { scheduleDeletion } from '../src/deletion.ts';
import {
  claimEnquiryReplies,
  recordEnquiryReply,
} from '../src/enquiry-delivery.ts';
import {
  getToday,
  queueEnquiryReply,
  undoEnquiryReply,
} from '../src/enquiries.ts';
import { seedResponses } from '../test/fixtures/forms.ts';

// Operator-only verification: one transaction, always rolled back. Before
// migration 0051 is applied it runs the migration inside the same transaction,
// so the change is proven without being kept. No email is sent.
if (!process.env.DATABASE_MIGRATION_URL)
  throw Error('Local operator configuration required');
const { db, close } = await openDatabase(process.env.DATABASE_MIGRATION_URL);
const rollback = Error('Expected verification rollback');
const passed: string[] = [];
const check = (name: string) => passed.push(name);
const hours = (place = 'https://meet.example.com/qa') => ({
  timeZone: 'Asia/Kolkata',
  days: Array.from({ length: 7 }, () => ({ from: 540, to: 1020 })),
  minutes: 30,
  noticeHours: 1,
  place,
});
const sent = () => ({
  status: 'accepted' as const,
  providerId: crypto.randomUUID(),
});
try {
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local statement_timeout='20s'`);
    await tx.execute(sql`set local idle_in_transaction_session_timeout='30s'`);
    const [{ present }] = (
      await tx.execute<{ present: boolean }>(
        sql`select to_regclass('public.client_call') is not null as present`,
      )
    ).rows;
    if (!present)
      await tx.execute(
        sql.raw(
          (
            await readFile(
              new URL('../migrations/0051_call-times.sql', import.meta.url),
              'utf8',
            )
          ).replaceAll('--> statement-breakpoint', ''),
        ),
      );
    console.log(
      present ? 'Migration 0051 present.' : 'Migration 0051 trial-applied.',
    );

    const f = await seedResponses(tx, 'Calls QA'),
      { actor, workspaceId } = f,
      [first, second] = f.ids,
      since = new Date(Date.now() - 6 * 3600000).toISOString(),
      hash = () => crypto.randomUUID().replaceAll('-', '').repeat(2);
    const refused = async (
      run: (inner: typeof tx) => Promise<unknown>,
      code: string,
    ) => {
      await assert.rejects(
        tx.transaction(async (inner) => {
          await run(inner);
        }),
        { message: code },
      );
    };
    const reply = (id: string, session: string, link: string | null) =>
      queueEnquiryReply(
        tx,
        actor,
        workspaceId,
        session,
        { id, to: 'qa@example.invalid', body: 'Hello', offerCall: !!link },
        link,
      );
    const today = () =>
      getToday(tx, actor, workspaceId, { since }, { calls: true });
    const open = async (link: string) => {
      const found = await readClientCall(tx, link);
      if (!found) throw Error('Expected a call');
      return found;
    };
    const times = async (link: string) => {
      const { hours, busy } = await open(link);
      return { all: openTimes(hours, busy, Date.now()), hours };
    };
    const book = async (link: string, startsAt: string) =>
      bookClientCall(tx, link, {
        startsAt,
        timeZone: 'Europe/London',
        revision: (await open(link)).hours.revision,
      });
    // Sends everything waiting and says who was told what.
    const deliver = async (callId?: string) => {
      const told: string[] = [];
      for (const claim of await claimCallEmails(tx, callId)) {
        const email = await prepareCallEmail(tx, claim);
        if (!email) continue;
        told.push(`${email.audience} ${email.kind}`);
        assert.equal(await recordCallEmail(tx, claim, sent()), true);
      }
      return told.sort();
    };

    const one = { id: crypto.randomUUID(), link: hash() },
      two = { id: crypto.randomUUID(), link: hash() };
    assert.deepEqual((await today()).calls, { ready: false, next: [] });
    assert.equal(
      (await getToday(tx, actor, workspaceId, { since })).calls,
      undefined,
    );
    await refused(
      (inner) =>
        queueEnquiryReply(
          inner,
          actor,
          workspaceId,
          first,
          {
            id: one.id,
            to: 'qa@example.invalid',
            body: 'Hello',
            offerCall: true,
          },
          one.link,
        ),
      'CALLS_UNAVAILABLE',
    );
    check('no times can be offered before the owner sets hours');

    assert.equal(
      (await saveCallHours(tx, actor, workspaceId, hours())).hours?.revision,
      1,
    );
    assert.equal(
      (await getCallSettings(tx, actor, workspaceId)).hours?.place,
      'https://meet.example.com/qa',
    );
    assert.equal((await today()).calls?.ready, true);
    await reply(one.id, first, one.link);
    await reply(one.id, first, one.link);
    await undoEnquiryReply(tx, actor, workspaceId, first, one.id);
    assert.equal(await readClientCall(tx, one.link), null);
    check('repeating an offer is safe, and undoing the reply undoes it');

    one.id = crypto.randomUUID();
    one.link = hash();
    await reply(one.id, first, one.link);
    await reply(two.id, second, two.link);
    await tx.execute(
      sql`update public.enquiry_reply set available_at=now() where id=${one.id}::uuid`,
    );
    const [leaving] = await claimEnquiryReplies(tx, one.id);
    assert.equal(await replyCallHash(tx, leaving), one.link);
    assert.equal(
      await replyCallHash(tx, { ...leaving, leaseToken: crypto.randomUUID() }),
      null,
    );
    await recordEnquiryReply(tx, leaving, sent());
    assert.equal(await readClientCall(tx, 'f'.repeat(64)), null);
    const offer = await open(one.link);
    assert.equal(offer.id, one.id);
    assert.equal(offer.business, 'Calls QA');
    assert.deepEqual([offer.plan, offer.accent], ['free', null]);
    assert.equal(offer.call, null);
    check('the reply carries the link, and only that link opens it');

    const { all } = await times(one.link),
      [slot, , later] = all;
    await book(one.link, slot);
    await book(one.link, slot);
    assert.equal((await open(one.link)).call?.startsAt, slot);
    assert.equal((await open(one.link)).change, 1);
    assert.deepEqual(await deliver(one.id), ['client booked', 'owner booked']);
    assert.deepEqual(await deliver(), []);
    const page = await today();
    assert.equal(page.calls?.next.length, 1);
    assert.equal(page.calls?.next[0].id, first);
    assert.equal(page.calls?.next[0].startsAt, slot);
    check('pressing twice books once and emails each person once');

    assert.equal((await times(two.link)).all.includes(slot), false);
    await refused((inner) => {
      const half = new Date(Date.parse(slot) + 15 * 60000).toISOString();
      return bookClientCall(inner, two.link, {
        startsAt: half,
        timeZone: 'UTC',
        revision: 1,
      });
    }, 'TIME_TAKEN');
    await book(two.link, new Date(Date.parse(slot) + 30 * 60000).toISOString());
    await refused(
      (inner) =>
        bookClientCall(inner, one.link, {
          startsAt: new Date(Date.parse(slot) + 30 * 60000).toISOString(),
          timeZone: 'UTC',
          revision: 1,
        }),
      'TIME_TAKEN',
    );
    check('two clients never get overlapping times, and back to back is fine');

    await cancelClientCall(tx, two.link);
    await cancelClientCall(tx, two.link);
    assert.deepEqual(await deliver(two.id), []);
    assert.equal((await open(two.link)).cancelledBy, 'client');
    check('a call cancelled before anyone heard of it is never announced');

    await saveCallHours(tx, actor, workspaceId, hours('Phone'));
    await refused(
      (inner) =>
        bookClientCall(inner, one.link, {
          startsAt: later,
          timeZone: 'UTC',
          revision: 1,
        }),
      'TIME_TAKEN',
    );
    await book(one.link, later);
    assert.equal((await open(one.link)).call?.place, 'Phone');
    await book(one.link, all[4]);
    assert.deepEqual(await deliver(one.id), ['client moved', 'owner moved']);
    check('old hours can’t be booked, and only the last move is announced');

    await cancelWorkspaceCall(tx, actor, workspaceId, first, one.id);
    assert.deepEqual(await deliver(one.id), ['client cancelled']);
    assert.equal((await today()).calls?.next.length, 0);
    assert.equal((await open(one.link)).cancelledBy, 'owner');
    await book(one.link, slot);
    assert.deepEqual(await deliver(one.id), ['client booked', 'owner moved']);
    check('the owner can cancel, and the client can pick again');

    await book(one.link, later);
    const [stale] = await claimCallEmails(tx, one.id);
    await book(one.link, slot);
    assert.equal(await prepareCallEmail(tx, stale), null);
    assert.equal((await deliver(one.id)).length, 2);
    check('an email overtaken while being sent is dropped');

    await tx.execute(
      sql`update public.client_call set change=10 where id=${one.id}::uuid`,
    );
    await refused(
      (inner) =>
        bookClientCall(inner, one.link, {
          startsAt: later,
          timeZone: 'UTC',
          revision: 2,
        }),
      'TOO_MANY_CHANGES',
    );
    await tx.execute(
      sql`update public.client_call set starts_at=now()-interval '5 minutes',ends_at=now()+interval '25 minutes' where id=${one.id}::uuid`,
    );
    assert.equal((await open(one.link)).call?.place, 'Phone');
    await refused((inner) => cancelClientCall(inner, one.link), 'CALL_STARTED');
    await tx.execute(
      sql`update public.client_call set starts_at=now()-interval '35 minutes',ends_at=now()-interval '5 minutes' where id=${one.id}::uuid`,
    );
    assert.equal(await readClientCall(tx, one.link), null);
    await tx.execute(
      sql`update public.client_call set expires_at=now() where id=${two.id}::uuid`,
    );
    assert.equal(await readClientCall(tx, two.link), null);
    await tx.execute(
      sql`update public.client_call set expires_at=now()+interval '1 day' where id=${two.id}::uuid`,
    );
    check(
      'changes are limited, and a link ends with its call or after 30 days',
    );

    const { rows: grants } = await tx.execute(sql`select p.proname as name,
      has_function_privilege('snapform_runtime',p.oid,'EXECUTE') as runtime,has_function_privilege('snapform_jobs',p.oid,'EXECUTE') as jobs
      from pg_proc p where (p.proname like '%call%' or p.proname='enquiry_name') and p.pronamespace='public'::regnamespace order by p.proname`);
    const roles = (runtime: boolean, jobs: boolean) => ({ runtime, jobs });
    assert.deepEqual(grants, [
      { name: 'book_client_call', ...roles(true, false) },
      { name: 'cancel_client_call', ...roles(true, false) },
      { name: 'cancel_workspace_call', ...roles(true, false) },
      { name: 'claim_call_emails', ...roles(false, true) },
      { name: 'end_client_call', ...roles(false, false) },
      { name: 'enquiry_name', ...roles(false, false) },
      { name: 'live_client_call', ...roles(false, false) },
      { name: 'offer_call', ...roles(true, false) },
      { name: 'prepare_call_email', ...roles(false, true) },
      { name: 'queue_call_email', ...roles(false, false) },
      { name: 'read_client_call', ...roles(true, false) },
      { name: 'record_call_email', ...roles(false, true) },
      { name: 'reply_call_hash', ...roles(false, true) },
    ]);
    const can = (role: string, table: string, what: string): SQL =>
      sql`has_table_privilege(${role},${`public.${table}`},${what})`;
    const { rows: tables } = await tx.execute(sql`select
      ${can('snapform_runtime', 'client_call', 'SELECT')} as whole,
      has_column_privilege('snapform_runtime','public.client_call','capability_hash','SELECT') as hash,
      has_column_privilege('snapform_runtime','public.client_call','starts_at','SELECT') as column,
      ${can('snapform_runtime', 'client_call', 'INSERT,UPDATE,DELETE')} as writes,
      ${can('snapform_runtime', 'call_email', 'SELECT,INSERT,UPDATE,DELETE')} as email,
      ${can('snapform_runtime', 'call_hours', 'DELETE')} as erase,
      ${can('snapform_jobs', 'client_call', 'SELECT')} or ${can('snapform_jobs', 'call_email', 'SELECT')} or ${can('snapform_jobs', 'call_hours', 'SELECT')} as jobs`);
    assert.deepEqual(tables, [
      {
        whole: false,
        hash: false,
        column: true,
        writes: false,
        email: false,
        erase: false,
        jobs: false,
      },
    ]);
    check('each role can do only its part, and no one can read a link’s hash');

    await book(two.link, (await times(two.link)).all[0]);
    const [waiting] = await claimCallEmails(tx, two.id);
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
    assert.equal(await readClientCall(tx, two.link), null);
    assert.equal(await prepareCallEmail(tx, waiting), null);
    assert.equal((await today()).calls?.next.length, 0);
    await refused(
      (inner) => cancelWorkspaceCall(inner, actor, workspaceId, second, two.id),
      'CALL_NOT_FOUND',
    );
    await tx.execute(
      sql`delete from public.response_session where id=${first}::uuid`,
    );
    const { rows: left } = await tx.execute(
      sql`select 1 from public.client_call where id=${one.id}::uuid union all select 1 from public.call_email where call_id=${one.id}::uuid`,
    );
    assert.equal(left.length, 0);
    check('deleting a response closes its link, its call and its emails');
    throw rollback;
  });
} catch (error) {
  for (const name of passed) console.log(`ok  ${name}`);
  if (error !== rollback) {
    const cause = (error as Error).cause as
      { code?: string; message?: string } | undefined;
    console.error(
      error instanceof assert.AssertionError
        ? `${error.message}\n${error.stack?.split('\n').find((line) => line.includes('verify-calls'))}`
        : `Verification failed: ${cause?.code ?? ''} ${cause?.message ?? (error as Error).message.slice(0, 200)}`,
    );
    process.exitCode = 1;
  } else console.log('Everything passed; rolled back.');
} finally {
  await close();
}
