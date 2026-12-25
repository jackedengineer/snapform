import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgRole,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { CallDay } from '@snapform/contracts/call-times';
import { enquiryReply } from './enquiry-schema.ts';
import { user } from './schema.ts';
import { tenantAccess } from './tenant-policy.ts';
import { workspace } from './workspace-schema.ts';
const runtime = pgRole('snapform_runtime').existing();
const time = (name: string) => timestamp(name, { withTimezone: true });
// When clients may have a call (ADR-030). No row means calls are not offered.
export const callHours = pgTable(
  'call_hours',
  {
    workspaceId: uuid('workspace_id')
      .primaryKey()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    timeZone: text('time_zone').notNull(),
    /** Monday first; minutes after midnight, or null for a day off. */
    days: jsonb('days').$type<CallDay[]>().notNull(),
    minutes: integer('minutes').notNull(),
    noticeHours: integer('notice_hours').notNull(),
    place: text('place').notNull(),
    /** A time worked out from an older revision can't be booked. */
    revision: integer('revision').notNull().default(1),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => {
    const owner = sql`${table.workspaceId}::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id=${table.workspaceId} and m.user_id=current_setting('snapform.user_id',true) and m.role='owner')`;
    const own = sql`${owner} and ${table.updatedBy}=current_setting('snapform.user_id',true)`;
    return [
      check(
        'call_hours_values',
        sql`char_length(${table.timeZone}) between 2 and 64 and ${table.minutes} between 15 and 60 and ${table.noticeHours} between 1 and 48 and ${table.revision}>0 and char_length(${table.place}) between 1 and 300`,
      ),
      check(
        'call_hours_days',
        sql`jsonb_typeof(${table.days})='array' and jsonb_array_length(${table.days})=7 and octet_length(${table.days}::text)<=1024`,
      ),
      pgPolicy('call_hours_read', {
        for: 'select',
        to: runtime,
        using: tenantAccess(table.workspaceId, 'read'),
      }),
      pgPolicy('call_hours_create', {
        for: 'insert',
        to: runtime,
        withCheck: own,
      }),
      pgPolicy('call_hours_update', {
        for: 'update',
        to: runtime,
        using: owner,
        withCheck: own,
      }),
    ];
  },
).enableRLS();
// One offer, and the time picked from it. It shares its reply's id and fate.
export const clientCall = pgTable(
  'client_call',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => enquiryReply.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    /** SHA-256 of the link's token. The token itself is never stored. */
    capabilityHash: text('capability_hash').notNull(),
    startsAt: time('starts_at'),
    endsAt: time('ends_at'),
    place: text('place'),
    clientZone: text('client_zone'),
    change: integer('change').notNull().default(0),
    cancelledBy: text('cancelled_by', { enum: ['client', 'owner'] }),
    expiresAt: time('expires_at').notNull(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [
    unique('client_call_capability').on(table.capabilityHash),
    index('client_call_booked_idx')
      .on(table.workspaceId, table.endsAt)
      .where(sql`${table.endsAt} is not null`),
    check('client_call_hash', sql`${table.capabilityHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'client_call_state',
      sql`(${table.startsAt} is null and ${table.endsAt} is null and ${table.place} is null) or (${table.startsAt} is not null and ${table.endsAt} is not null and ${table.endsAt}>${table.startsAt} and ${table.place} is not null and ${table.clientZone} is not null and ${table.cancelledBy} is null)`,
    ),
    check(
      'client_call_values',
      sql`${table.change}>=0 and char_length(${table.place}) between 1 and 300 and char_length(${table.clientZone}) between 2 and 64 and ${table.cancelledBy} in ('client','owner')`,
    ),
    pgPolicy('client_call_read', {
      for: 'select',
      to: runtime,
      using: tenantAccess(table.workspaceId, 'read'),
    }),
  ],
).enableRLS();
// A row before it is an email. No policy: only the functions in migration 0051
// touch it.
export const callEmail = pgTable(
  'call_email',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    callId: uuid('call_id')
      .notNull()
      .references(() => clientCall.id, { onDelete: 'cascade' }),
    change: integer('change').notNull(),
    audience: text('audience', { enum: ['client', 'owner'] }).notNull(),
    kind: text('kind', { enum: ['booked', 'moved', 'cancelled'] }).notNull(),
    recipientEmail: text('recipient_email').notNull(),
    timeZone: text('time_zone').notNull(),
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at').notNull(),
    status: text('status', {
      enum: ['pending', 'sending', 'accepted', 'cancelled', 'needs_action'],
    })
      .notNull()
      .default('pending'),
    reason: text('reason'),
    attempts: integer('attempts').notNull().default(0),
    firstAttemptAt: time('first_attempt_at'),
    availableAt: time('available_at').notNull().defaultNow(),
    leaseToken: uuid('lease_token'),
    leaseUntil: time('lease_until'),
    providerId: uuid('provider_id'),
    updatedAt: time('updated_at').notNull().defaultNow(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('call_email_change').on(table.callId, table.change, table.audience),
    index('call_email_due_idx')
      .on(table.availableAt)
      .where(sql`${table.status} in ('pending','sending')`),
    check('call_email_attempts', sql`${table.attempts} between 0 and 8`),
    check(
      'call_email_values',
      sql`${table.audience} in ('client','owner') and ${table.kind} in ('booked','moved','cancelled') and char_length(${table.recipientEmail}) between 3 and 254`,
    ),
    check(
      'call_email_lease',
      sql`(${table.status}='sending')=(${table.leaseToken} is not null) and (${table.status}='sending')=(${table.leaseUntil} is not null)`,
    ),
    check(
      'call_email_state',
      sql`(${table.status} in ('pending','sending','accepted') and ${table.reason} is null) or (${table.status}='cancelled' and coalesce(${table.reason},'') in ('superseded','deleted')) or (${table.status}='needs_action' and coalesce(${table.reason},'') in ('configuration','provider-rejected','idempotency-expired','attempts-exhausted'))`,
    ),
  ],
).enableRLS();
