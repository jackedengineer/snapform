import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Answer } from '@snapform/contracts/answers';
import {
  enquiryStateInputSchema,
  isDayStart,
  isLaterTime,
  replyInputSchema,
  todayQuerySchema,
  todaySchema,
  WAITING_DAYS,
} from '@snapform/contracts/enquiries';
import type { ReplyState, Today } from '@snapform/contracts/enquiries';
import { enquiryBrief, enquiryEmail } from '@snapform/contracts/enquiry-brief';
import { enquiryAssistantBriefSchema } from '@snapform/contracts/enquiry-assistant';
import type { FormDefinition } from '@snapform/contracts/form';
import { summarizeResponse } from '@snapform/contracts/responses';
import { createWorkspaceSchema } from '@snapform/contracts/workspace';
import type { Database, Transaction } from './client.ts';
import { enquiryState } from './enquiry-schema.ts';
import { responseSession } from './intake-schema.ts';
import { inWorkspace } from './workspaces.ts';
type Connection = Database | Transaction;
const identity = createWorkspaceSchema.shape.id;
// Raised by the migration 0049 functions; anything else stays a 500.
const codes = new Set([
  'FORBIDDEN',
  'RESPONSE_NOT_FOUND',
  'REPLY_CONFLICT',
  'RECIPIENT_UNAVAILABLE',
  'ALREADY_ANSWERED',
  'REPLY_LIMIT_REACHED',
  'CALLS_UNAVAILABLE',
]);
async function call<T extends Record<string, unknown>>(
  tx: Transaction,
  query: SQL,
) {
  try {
    return (await tx.execute<T>(query)).rows;
  } catch (error) {
    const code =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : '';
    if (codes.has(code)) throw Error(code, { cause: error });
    throw error;
  }
}
type Row = {
  id: string;
  formId: string;
  versionId: string;
  submittedAt: string;
  answers: Record<string, Answer>;
};
type TodayRows = {
  started: boolean;
  reads: boolean | null;
  waiting_count: number;
  received: number;
  answered: number;
  typical: number | null;
  waiting:
    | (Row & {
        why: 'failed' | 'due' | 'new';
        brief: unknown;
        reply: { body: string | null; reason: string | null };
      })[]
    | null;
  later: (Row & { until: string })[] | null;
  done:
    | (Row & {
        at: string;
        by: string | null;
        reply: { id: string; status: ReplyState; body: string } | null;
      })[]
    | null;
  calls_ready: boolean | null;
  calls:
    | (Row & {
        callId: string;
        startsAt: string;
        endsAt: string;
        place: string;
      })[]
    | null;
  definitions: Record<string, FormDefinition> | null;
};
const iso = (column: SQL) =>
  sql`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const working = sql`('pending','sending','accepted','delivered','complained')`;
// Long answers are cut in the database: the brief shows 2,000 characters.
const answers = sql`(select coalesce(jsonb_object_agg(a.key,case when jsonb_typeof(a.value->'value')='string'
  then jsonb_set(a.value,'{value}',to_jsonb(left(a.value->>'value',2001))) else a.value end),'{}'::jsonb)
  from jsonb_each(r.answers) a)`;
// Where one enquiry stands: `r` is the response, `s` its state and `l` its
// latest reply that was not cancelled.
const latest = (workspaceId: string, only = sql``) =>
  sql`select distinct on (e.session_id) e.* from public.enquiry_reply e
    where e.workspace_id=${workspaceId}::uuid and e.status<>'cancelled' ${only}
    order by e.session_id,e.created_at desc,e.id`;
const bucket = sql`case when l.status in ${working} then 'done'
  when s.state='done' then 'done'
  when s.state='later' and s.until>now() then 'later'
  when s.state='later' then 'due'
  when l.id is not null then 'failed'
  when r.submitted_at>now()-make_interval(days=>${WAITING_DAYS}) then 'new'
  else 'old' end`;
const unanswered = sql`('failed','due','new')`;
/**
 * Which of these responses Today counts as waiting, deletion aside. The
 * answers page uses it to link a person to Today, so it reads the same rule.
 */
export async function waitingAmong(
  tx: Transaction,
  workspaceId: string,
  ids: readonly string[],
) {
  if (!ids.length) return new Set<string>();
  const among = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`,`,
  );
  const { rows } = await tx.execute<{ id: string }>(sql`
    with latest as (${latest(workspaceId, sql`and e.session_id in (${among})`)})
    select r.id from public.response_session r
    left join public.enquiry_state s on s.session_id=r.id
    left join latest l on l.session_id=r.id
    where r.workspace_id=${workspaceId}::uuid and r.status='submitted'
      and r.id in (${among}) and ${bucket} in ${unanswered}`);
  return new Set(rows.map((row) => row.id));
}
const enquiry = sql`'id',i.id,'formId',i.form_id,'versionId',i.version_id,'submittedAt',${iso(sql`i.submitted_at`)},'answers',i.answers`;
// One statement, so opening the page is one trip to the database. Each enquiry
// falls into one bucket; the order of waiting is the rule in ADR-027, with
// suspected spam last (ADR-028). A feature that is off has no tables read.
export async function getToday(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  rawQuery: unknown,
  { assistant = false, calls = false } = {},
): Promise<Today> {
  const workspaceId = identity.parse(rawWorkspace),
    { since, person = null } = todayQuerySchema.parse(rawQuery);
  if (!isDayStart(since, Date.now())) throw Error('INVALID_DAY');
  const reads = assistant
      ? sql`(select c.reads_enquiries from public.business_card c where c.workspace_id=${workspaceId}::uuid)`
      : sql`null::boolean`,
    briefs = assistant
      ? sql`select b.session_id,b.content from public.enquiry_brief b
          join public.business_card c on c.workspace_id=b.workspace_id and c.reads_enquiries and c.profile_at=b.card_at
          where b.workspace_id=${workspaceId}::uuid and b.status='ready'`
      : sql`select null::uuid as session_id,null::jsonb as content where false`,
    ready = calls
      ? sql`exists(select 1 from public.call_hours h where h.workspace_id=${workspaceId}::uuid and jsonb_path_exists(h.days,'$[*] ? (@ != null)'))`
      : sql`null::boolean`,
    // Started calls stay until they end: that is when their link is needed.
    booked = calls
      ? sql`select r.id,r.form_id,r.version_id,r.submitted_at,${answers} as answers,c.id as call_id,c.starts_at,c.ends_at,c.place
          from public.client_call c join public.response_session r on r.id=c.session_id and r.workspace_id=c.workspace_id
          where c.workspace_id=${workspaceId}::uuid and c.ends_at>now()
            and not public.response_deletion_pending(${workspaceId}::uuid,r.id)
          order by c.starts_at,c.id limit 50`
      : sql`select null::uuid as version_id where false`;
  return inWorkspace(
    db,
    actor,
    workspaceId,
    'responses.read',
    async (tx, role) => {
      const { rows } = await tx.execute<TodayRows>(sql`
        with latest as (${latest(workspaceId)}), sorted as (
          select r.id,r.form_id,r.version_id,r.submitted_at,s.until,
            l.id as reply_id,l.status as reply_status,l.reason as reply_reason,l.body as reply_body,l.created_at as replied_at,
            coalesce(l.created_at,s.updated_at) as at,
            case when l.status in ${working} then l.created_by else s.updated_by end as actor,
            ${bucket} as bucket
          from public.response_session r
          left join public.enquiry_state s on s.session_id=r.id
          left join latest l on l.session_id=r.id
          where r.workspace_id=${workspaceId}::uuid and r.status='submitted'
        ), open as (
          select *,case when bucket='done' and reply_status in ${working} then replied_at else at end as acted_at
          from sorted where bucket<>'old' and not (bucket='done' and coalesce(at,now())<${since}::timestamptz)
            and not public.response_deletion_pending(${workspaceId}::uuid,id)
        ), briefs as (${briefs}), waiting as (
          select open.*,briefs.content as brief,row_number() over (order by coalesce((briefs.content->>'spam')::boolean,false),case bucket when 'failed' then 0 when 'due' then 1 else 2 end,
            case when bucket='due' then until end,submitted_at,id) as place
          from open left join briefs on briefs.session_id=open.id where bucket in ${unanswered}
        ), shown as (
          select * from (select id,bucket,place from waiting where place<=20 or id=${person}::uuid) w
          union all select * from (select id,bucket,row_number() over (order by until,id) from open where bucket='later' limit 50) l
          union all select * from (select id,bucket,row_number() over (order by acted_at desc,id) from open where bucket='done' limit 50) d
        ), items as (
          select o.*,shown.place,briefs.content as brief,${answers} as answers from shown join open o on o.id=shown.id
          left join briefs on briefs.session_id=o.id
          join public.response_session r on r.id=o.id
        ), booked as (${booked})
        select exists(select 1 from sorted) as started,${reads} as reads,
          (select count(*)::integer from waiting) as waiting_count,
          (select count(*)::integer from sorted where submitted_at>now()-interval '7 days') as received,
          (select count(*)::integer from sorted where submitted_at>now()-interval '7 days' and reply_status in ${working}) as answered,
          (select case when count(*)>=5 then round(percentile_cont(0.5) within group (order by extract(epoch from replied_at-submitted_at)/60))::integer end
            from sorted where reply_status in ${working} and replied_at>now()-interval '30 days') as typical,
          (select jsonb_agg(jsonb_build_object(${enquiry},'why',i.bucket,'brief',i.brief,'reply',jsonb_build_object('body',i.reply_body,'reason',i.reply_reason)) order by i.place)
            from items i where i.bucket in ${unanswered}) as waiting,
          (select jsonb_agg(jsonb_build_object(${enquiry},'until',${iso(sql`i.until`)}) order by i.place) from items i where i.bucket='later') as later,
          (select jsonb_agg(jsonb_build_object(${enquiry},'at',${iso(sql`i.acted_at`)},'by',case when i.actor<>${actor} then u.name end,
              'reply',case when i.reply_status in ${working} then jsonb_build_object('id',i.reply_id,'status',i.reply_status,'body',i.reply_body) end) order by i.place)
            from items i left join public."user" u on u.id=i.actor where i.bucket='done') as done,
          ${ready} as calls_ready,
          ${
            calls
              ? sql`(select jsonb_agg(jsonb_build_object(${enquiry},'callId',i.call_id,'startsAt',${iso(sql`i.starts_at`)},'endsAt',${iso(sql`i.ends_at`)},'place',i.place) order by i.starts_at,i.call_id) from booked i)`
              : sql`null::jsonb`
          } as calls,
          (select jsonb_object_agg(v.id,v.definition) from public.form_version v
            where v.workspace_id=${workspaceId}::uuid and v.id in (select version_id from items union all select version_id from booked)) as definitions`);
      const data = rows[0];
      const definitions = data.definitions ?? {};
      const read = (row: Row) => {
        const definition = definitions[row.versionId];
        if (!definition) throw Error('VERSION_NOT_FOUND');
        const text = Object.fromEntries(
          Object.entries(row.answers).flatMap(([id, answer]) =>
            answer.state === 'value' && typeof answer.value === 'string'
              ? [[id, answer.value]]
              : [],
          ),
        );
        return {
          definition,
          enquiry: {
            id: row.id,
            formId: row.formId,
            formTitle: definition.title,
            submittedAt: row.submittedAt,
            respondent: summarizeResponse(definition, text).respondent,
          },
        };
      };
      return todaySchema.parse({
        role,
        started: data.started,
        assistant: !assistant ? 'off' : data.reads ? 'on' : 'available',
        waitingCount: data.waiting_count,
        waiting: (data.waiting ?? []).map((row) => {
          const { definition, enquiry } = read(row);
          return {
            ...enquiry,
            ...enquiryBrief(definition, row.answers),
            email: enquiryEmail(definition, row.answers),
            why: row.why,
            // One written by an older release may no longer fit; leave it out.
            brief:
              enquiryAssistantBriefSchema.safeParse(row.brief).data ?? null,
            failed: row.reply.body
              ? {
                  body: row.reply.body,
                  certain: ![
                    'idempotency-expired',
                    'attempts-exhausted',
                  ].includes(row.reply.reason ?? ''),
                }
              : null,
          };
        }),
        later: (data.later ?? []).map((row) => ({
          ...read(row).enquiry,
          until: row.until,
        })),
        done: (data.done ?? []).map((row) => ({
          ...read(row).enquiry,
          at: row.at,
          by: row.by,
          reply: row.reply,
        })),
        ...(data.calls_ready !== null && {
          calls: {
            ready: data.calls_ready,
            next: (data.calls ?? []).map((row) => ({
              ...read(row).enquiry,
              callId: row.callId,
              startsAt: row.startsAt,
              endsAt: row.endsAt,
              place: row.place,
            })),
          },
        }),
        week: {
          received: data.received,
          answered: data.answered,
          typicalMinutes: data.typical,
        },
      });
    },
  );
}
export async function setEnquiryState(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  rawResponse: string,
  raw: unknown,
) {
  const workspaceId = identity.parse(rawWorkspace),
    id = identity.parse(rawResponse),
    input = enquiryStateInputSchema.parse(raw);
  const until =
    input.state === 'later' && isLaterTime(input.until, Date.now())
      ? new Date(input.until)
      : null;
  if (input.state === 'later' && !until) throw Error('INVALID_TIME');
  return inWorkspace(db, actor, workspaceId, 'enquiries.answer', async (tx) => {
    const [target] = await tx
      .select({
        sessionId: responseSession.id,
        workspaceId: responseSession.workspaceId,
        formId: responseSession.formId,
        versionId: responseSession.versionId,
        deleting: sql<boolean>`public.response_deletion_pending(${workspaceId}::uuid,${id}::uuid)`,
        answered: sql<boolean>`exists(select 1 from public.enquiry_reply e where e.session_id=${id}::uuid and e.status in ${working})`,
      })
      .from(responseSession)
      .where(
        and(
          eq(responseSession.id, id),
          eq(responseSession.workspaceId, workspaceId),
          eq(responseSession.status, 'submitted'),
        ),
      );
    if (!target || target.deleting) throw Error('RESPONSE_NOT_FOUND');
    if (target.answered) throw Error('ALREADY_ANSWERED');
    if (input.state === 'waiting') {
      await tx.delete(enquiryState).where(eq(enquiryState.sessionId, id));
      return { state: input.state };
    }
    const values = {
      state: input.state,
      until,
      updatedBy: actor,
      updatedAt: sql`now()`,
    };
    const { sessionId, formId, versionId } = target;
    await tx
      .insert(enquiryState)
      .values({ sessionId, workspaceId, formId, versionId, ...values })
      .onConflictDoUpdate({ target: enquiryState.sessionId, set: values });
    return { state: input.state };
  });
}
export async function queueEnquiryReply(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  rawResponse: string,
  raw: unknown,
  /** The hash of the link this reply carries, when it offers a call. */
  callHash: string | null = null,
) {
  const workspaceId = identity.parse(rawWorkspace),
    id = identity.parse(rawResponse),
    input = replyInputSchema.parse(raw);
  if (input.offerCall && !callHash) throw Error('CALLS_UNAVAILABLE');
  return inWorkspace(db, actor, workspaceId, 'enquiries.answer', async (tx) => {
    await call(
      tx,
      sql`select public.queue_enquiry_reply(${workspaceId}::uuid,${id}::uuid,${input.id}::uuid,${input.to},${input.body})`,
    );
    if (input.offerCall)
      await call(
        tx,
        sql`select public.offer_call(${workspaceId}::uuid,${input.id}::uuid,${callHash})`,
      );
    // The reply now says what happened, so an older "later" must not.
    await tx.delete(enquiryState).where(eq(enquiryState.sessionId, id));
    const [reply] = await call<{ status: ReplyState }>(
      tx,
      sql`select status from public.enquiry_reply where id=${input.id}::uuid`,
    );
    return { id: input.id, status: reply.status };
  });
}
export async function undoEnquiryReply(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  rawResponse: string,
  rawReply: string,
) {
  const workspaceId = identity.parse(rawWorkspace),
    id = identity.parse(rawResponse),
    replyId = identity.parse(rawReply);
  return inWorkspace(db, actor, workspaceId, 'enquiries.answer', async (tx) => {
    const [row] = await call<{ undone: boolean }>(
      tx,
      sql`select public.undo_enquiry_reply(${workspaceId}::uuid,${id}::uuid,${replyId}::uuid) as undone`,
    );
    return { undone: row.undone };
  });
}
