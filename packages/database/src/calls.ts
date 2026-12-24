import { eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  callHoursInputSchema,
  callSettingsSchema,
  callTimeSchema,
} from '@snapform/contracts/calls';
import type { CallSettings } from '@snapform/contracts/calls';
import type { Busy, CallDay } from '@snapform/contracts/call-times';
import { can, createWorkspaceSchema } from '@snapform/contracts/workspace';
import { callHours } from './call-schema.ts';
import type { Database, Transaction } from './client.ts';
import { inWorkspace } from './workspaces.ts';
type Connection = Database | Transaction;
const identity = createWorkspaceSchema.shape.id;
// Raised by the migration 0051 functions; anything else stays a 500.
const codes = new Set([
  'FORBIDDEN',
  'CALL_NOT_FOUND',
  'CALL_STARTED',
  'TIME_TAKEN',
  'TOO_MANY_CHANGES',
]);
async function change(db: Connection, query: SQL): Promise<string> {
  try {
    const { rows } = await db.execute<{ id: string }>(query);
    return rows[0].id;
  } catch (error) {
    const code =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : '';
    if (codes.has(code)) throw Error(code, { cause: error });
    throw error;
  }
}
const saved = {
  timeZone: callHours.timeZone,
  days: callHours.days,
  minutes: callHours.minutes,
  noticeHours: callHours.noticeHours,
  place: callHours.place,
  revision: callHours.revision,
};
export async function getCallSettings(
  db: Connection,
  actor: string,
  rawWorkspace: string,
): Promise<CallSettings> {
  const workspaceId = identity.parse(rawWorkspace);
  return inWorkspace(
    db,
    actor,
    workspaceId,
    'responses.read',
    async (tx, role) => {
      const [hours] = await tx
        .select(saved)
        .from(callHours)
        .where(eq(callHours.workspaceId, workspaceId));
      return callSettingsSchema.parse({
        canEdit: can(role, 'calls.manage'),
        hours: hours ?? null,
      });
    },
  );
}
export async function saveCallHours(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  raw: unknown,
): Promise<CallSettings> {
  const workspaceId = identity.parse(rawWorkspace),
    values = {
      ...callHoursInputSchema.parse(raw),
      updatedBy: actor,
      updatedAt: sql`now()`,
    };
  return inWorkspace(db, actor, workspaceId, 'calls.manage', async (tx) => {
    const [hours] = await tx
      .insert(callHours)
      .values({ workspaceId, ...values })
      .onConflictDoUpdate({
        target: callHours.workspaceId,
        set: { ...values, revision: sql`${callHours.revision}+1` },
      })
      .returning(saved);
    return callSettingsSchema.parse({ canEdit: true, hours });
  });
}
/** `busy` is for working out the open times, and is never sent to a client. */
export type OfferedCall = {
  id: string;
  business: string;
  formTitle: string;
  /** The form's own colour, and the plan that decides the badge. */
  accent: string | null;
  plan: string;
  hours: {
    timeZone: string;
    days: CallDay[];
    minutes: number;
    noticeHours: number;
    revision: number;
  };
  busy: Busy[];
  change: number;
  call: { startsAt: string; endsAt: string; place: string } | null;
  cancelledBy: 'client' | 'owner' | null;
};
const iso = (value: Date | string) => new Date(value).toISOString();
/** What a link opens; null when it is unknown, finished or replaced. */
export async function readClientCall(
  db: Connection,
  hash: string,
): Promise<OfferedCall | null> {
  const { rows } = await db.execute<{
    id: string;
    business: string;
    form_title: string;
    accent: string | null;
    plan: string;
    time_zone: string;
    days: CallDay[];
    minutes: number;
    notice_hours: number;
    revision: number;
    change: number;
    starts_at: Date | string | null;
    ends_at: Date | string | null;
    place: string | null;
    cancelled_by: 'client' | 'owner' | null;
    busy: Busy[];
  }>(sql`select * from public.read_client_call(${hash})`);
  if (!rows.length) return null;
  const row = rows[0];
  return {
    id: row.id,
    business: row.business,
    formTitle: row.form_title,
    accent: row.accent,
    plan: row.plan,
    hours: {
      timeZone: row.time_zone,
      days: row.days,
      minutes: row.minutes,
      noticeHours: row.notice_hours,
      revision: row.revision,
    },
    busy: row.busy,
    change: row.change,
    call:
      row.starts_at && row.ends_at && row.place
        ? {
            startsAt: iso(row.starts_at),
            endsAt: iso(row.ends_at),
            place: row.place,
          }
        : null,
    cancelledBy: row.cancelled_by,
  };
}
/** The caller has checked the time is one of the open ones for this revision. */
export function bookClientCall(db: Connection, hash: string, raw: unknown) {
  const { startsAt, timeZone, revision } = callTimeSchema.parse(raw);
  return change(
    db,
    sql`select public.book_client_call(${hash},${revision}::integer,${startsAt}::timestamptz,${timeZone}) as id`,
  );
}
export function cancelClientCall(db: Connection, hash: string) {
  return change(db, sql`select public.cancel_client_call(${hash}) as id`);
}
export async function cancelWorkspaceCall(
  db: Connection,
  actor: string,
  rawWorkspace: string,
  rawResponse: string,
  rawCall: string,
) {
  const workspaceId = identity.parse(rawWorkspace),
    id = identity.parse(rawResponse),
    callId = identity.parse(rawCall);
  return inWorkspace(db, actor, workspaceId, 'enquiries.answer', (tx) =>
    change(
      tx,
      sql`select public.cancel_workspace_call(${workspaceId}::uuid,${id}::uuid,${callId}::uuid) as id`,
    ),
  );
}
