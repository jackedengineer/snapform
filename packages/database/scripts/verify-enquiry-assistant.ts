import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { openDatabase } from '../src/client.ts';
import {
  claimBrief,
  claimSubmittedBrief,
  finishBrief,
  getBusiness,
  saveBusiness,
} from '../src/enquiry-assistant.ts';
import type { BriefResult } from '../src/enquiry-assistant.ts';
import { getToday, setEnquiryState } from '../src/enquiries.ts';
import { scheduleDeletion } from '../src/deletion.ts';
import { seedForm, seedResponses } from '../test/fixtures/forms.ts';

// Operator-only verification: one transaction, always rolled back. Before
// migration 0050 is applied it runs the migration inside the same transaction,
// so the change is proven without being kept. No call to Claude is made.
if (!process.env.DATABASE_MIGRATION_URL)
  throw Error('Local operator configuration required');
const { db, close } = await openDatabase(process.env.DATABASE_MIGRATION_URL);
const rollback = Error('Expected verification rollback');
const passed: string[] = [];
const check = (name: string) => passed.push(name);
const profile = (offer: string) => ({
  version: 1 as const,
  fields: { offer: { text: offer, source: 'owner' as const } },
});
const read = (spam = false): BriefResult => ({
  outcome: 'read',
  brief: {
    spam,
    summary: { text: 'Wants a website.', from: [0] },
    points: [],
    replies: [],
  },
  model: 'claude-haiku-5-5',
  usage: { input: 900, output: 200 },
});
const failed: BriefResult = {
  outcome: 'failed',
  brief: null,
  model: null,
  usage: null,
};
try {
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local statement_timeout='20s'`);
    await tx.execute(sql`set local idle_in_transaction_session_timeout='30s'`);
    const [{ present }] = (
      await tx.execute<{ present: boolean }>(
        sql`select to_regclass('public.enquiry_brief') is not null as present`,
      )
    ).rows;
    if (!present)
      for (const statement of (
        await readFile(
          new URL('../migrations/0050_enquiry-assistant.sql', import.meta.url),
          'utf8',
        )
      ).split('--> statement-breakpoint'))
        await tx.execute(sql.raw(statement));
    console.log(
      present ? 'Migration 0050 present.' : 'Migration 0050 trial-applied.',
    );

    const f = await seedResponses(tx, 'Assistant QA'),
      { actor, workspaceId, publicId } = f,
      [first, second] = f.ids,
      since = new Date(Date.now() - 6 * 3600000).toISOString(),
      hash = (id: string) => id.replaceAll('-', '').repeat(2);
    const today = () =>
      getToday(tx, actor, workspaceId, { since }, { assistant: true });
    const ask = (id = first) => claimBrief(tx, actor, workspaceId, id);
    const arrive = (id = first, proof = hash(id)) =>
      claimSubmittedBrief(tx, publicId, id, proof);
    const claimed = async (from: ReturnType<typeof ask>) => {
      const claim = await from;
      if (claim.state !== 'claimed') throw Error(`Expected a claim`);
      return claim;
    };
    const save = (readsEnquiries: boolean, offer = 'Websites for cafés') =>
      saveBusiness(tx, actor, workspaceId, {
        readsEnquiries,
        profile: profile(offer),
      });

    assert.equal((await ask()).state, 'none');
    assert.equal((await arrive()).state, 'none');
    assert.equal((await today()).assistant, 'available');
    await save(false);
    assert.equal((await arrive()).state, 'none');
    check('nothing is read until the owner turns it on');

    await save(true);
    assert.deepEqual(await getBusiness(tx, actor, workspaceId), {
      canEdit: true,
      readsEnquiries: true,
      profile: profile('Websites for cafés'),
    });
    assert.equal((await arrive(first, 'f'.repeat(64))).state, 'none');
    assert.equal(
      (await arrive(f.partial, 'e'.repeat(64))).state,
      'none',
      'unfinished',
    );
    const arrival = await claimed(arrive());
    assert.equal(arrival.profile.fields.offer?.text, 'Websites for cafés');
    assert.equal(arrival.answers[f.fieldIds.budget]?.state, 'value');
    assert.equal(arrival.definition.title.length > 0, true);
    check('a submission proves itself once, and gets the answers and card');

    assert.equal((await arrive()).state, 'none');
    assert.equal((await ask()).state, 'reading');
    assert.equal(await finishBrief(tx, arrival.token, read()), true);
    assert.equal(await finishBrief(tx, arrival.token, read()), false);
    assert.equal((await ask()).state, 'ready');
    assert.equal((await arrive()).state, 'none');
    let page = await today();
    assert.equal(page.assistant, 'on');
    assert.equal(
      page.waiting.find((item) => item.id === first)?.brief?.summary.text,
      'Wants a website.',
    );
    assert.equal(page.waiting.find((item) => item.id === second)?.brief, null);
    const off = await getToday(tx, actor, workspaceId, { since });
    assert.equal(off.assistant, 'off');
    assert.ok(off.waiting.every((item) => item.brief === null));
    check('one reader at a time, saved once, then shown on Today');

    const slow = await claimed(ask(second));
    await tx.execute(
      sql`update public.enquiry_brief set lease_until=now()-interval '1 second' where session_id=${second}::uuid`,
    );
    const next = await claimed(ask(second));
    assert.equal(await finishBrief(tx, slow.token, read()), false);
    assert.equal(await finishBrief(tx, next.token, failed), true);
    const last = await claimed(ask(second));
    await finishBrief(tx, last.token, failed);
    assert.equal((await ask(second)).state, 'none');
    check('a lost reader is replaced, and three tries are the end');

    await save(true);
    assert.equal((await ask()).state, 'ready');
    await save(true, 'Websites for hotels');
    page = await today();
    assert.ok(page.waiting.every((item) => item.brief === null));
    const spam = await claimed(ask(page.waiting[0].id));
    await finishBrief(tx, spam.token, read(true));
    const after = await today();
    assert.equal(after.waiting.at(-1)?.id, page.waiting[0].id);
    assert.equal(after.waiting.at(-1)?.brief?.spam, true);
    assert.equal(after.waitingCount, 2);
    check('a changed card starts again, and suspected spam goes last');

    await save(false, 'Websites for hotels');
    page = await today();
    assert.equal(page.assistant, 'available');
    assert.ok(page.waiting.every((item) => item.brief === null));
    assert.equal((await ask()).state, 'none');
    await save(true, 'Websites for hotels');
    check('turning it off hides briefs and stops reading');

    const open = after.waiting[0].id;
    await setEnquiryState(tx, actor, workspaceId, open, { state: 'done' });
    assert.equal((await ask(open)).state, 'none');
    await setEnquiryState(tx, actor, workspaceId, open, { state: 'waiting' });
    check('an answered enquiry is not read');

    const fill = (count: number, workspace: string) =>
      tx.execute(
        sql`insert into public.ai_call(id,workspace_id,purpose) select gen_random_uuid(),${workspace}::uuid,'enquiry-brief' from generate_series(1,${count}::integer)`,
      );
    await fill(200, workspaceId);
    assert.equal((await ask(open)).state, 'none');
    await tx.execute(
      sql`update public.ai_call set created_at=now()-interval '25 hours' where workspace_id=${workspaceId}::uuid`,
    );
    await finishBrief(tx, (await claimed(ask(open))).token, failed);
    check('a workspace stops at 200 calls a day, then starts again');
    const other = await seedForm(tx, 'Other QA');
    await fill(2000, other.workspaceId);
    assert.equal((await ask(open)).state, 'none');
    await tx.execute(
      sql`delete from public.ai_call where workspace_id=${other.workspaceId}::uuid`,
    );
    await finishBrief(tx, (await claimed(ask(open))).token, failed);
    check('Snapform stops at 2,000 calls a day');

    const { rows: calls } = await tx.execute(
      sql`select model,input_tokens,output_tokens,outcome from public.ai_call where id=${arrival.token}::uuid`,
    );
    assert.deepEqual(calls, [
      {
        model: 'claude-haiku-5-5',
        input_tokens: 900,
        output_tokens: 200,
        outcome: 'read',
      },
    ]);
    check('each call is recorded with its size and no words');

    const { rows: grants } = await tx.execute(sql`select p.proname as name,
      has_function_privilege('snapform_runtime',p.oid,'EXECUTE') as runtime,has_function_privilege('snapform_jobs',p.oid,'EXECUTE') as jobs
      from pg_proc p where p.proname like '%_brief' and p.pronamespace='public'::regnamespace order by p.proname`);
    assert.deepEqual(grants, [
      { name: 'claim_enquiry_brief', runtime: true, jobs: false },
      { name: 'claim_submitted_brief', runtime: true, jobs: false },
      { name: 'finish_enquiry_brief', runtime: true, jobs: false },
      { name: 'reserve_enquiry_brief', runtime: false, jobs: false },
    ]);
    const { rows: tables } = await tx.execute(sql`select t.name,
      has_table_privilege('snapform_runtime','public.'||t.name,'SELECT') as reads,has_table_privilege('snapform_runtime','public.'||t.name,'INSERT,UPDATE,DELETE') as writes,
      has_table_privilege('snapform_jobs','public.'||t.name,'SELECT,INSERT,UPDATE,DELETE') as jobs
      from unnest(array['ai_call','business_card','enquiry_brief']) as t(name) order by t.name`);
    assert.deepEqual(tables, [
      { name: 'ai_call', reads: false, writes: false, jobs: false },
      { name: 'business_card', reads: true, writes: true, jobs: false },
      { name: 'enquiry_brief', reads: true, writes: false, jobs: false },
    ]);
    check('each role can do only its part');

    await save(true, 'Websites for schools');
    await scheduleDeletion(
      tx,
      actor,
      workspaceId,
      { kind: 'response', targetId: open },
      {
        requestId: crypto.randomUUID(),
        confirmation: 'DELETE',
        acknowledgeDeletion: true,
      },
    );
    assert.equal((await ask(open)).state, 'none');
    check('an enquiry being deleted is not read');
    await tx.execute(
      sql`delete from public.response_session where id=${first}::uuid`,
    );
    const { rows: left } = await tx.execute(
      sql`select 1 from public.enquiry_brief where session_id=${first}::uuid`,
    );
    assert.equal(left.length, 0);
    check('deleting a response deletes its brief');
    throw rollback;
  });
} catch (error) {
  for (const name of passed) console.log(`ok  ${name}`);
  if (error !== rollback) {
    const cause = (error as Error).cause as
      { code?: string; message?: string } | undefined;
    console.error(
      error instanceof assert.AssertionError
        ? `${error.message}\n${error.stack?.split('\n').find((line) => line.includes('verify-enquiry-assistant'))}`
        : `Verification failed: ${cause?.code ?? ''} ${cause?.message ?? (error as Error).message.slice(0, 200)}`,
    );
    process.exitCode = 1;
  } else console.log('Everything passed; rolled back.');
} finally {
  await close();
}
