import { sql } from 'drizzle-orm';
import {
  pgTable,
  pgRole,
  uuid,
  text,
  integer,
  timestamp,
  unique,
  uniqueIndex,
  foreignKey,
  check,
  index,
  pgPolicy,
} from 'drizzle-orm/pg-core';
import { emailDeliveryStates } from '@snapform/contracts/notifications';
import { user } from './schema.ts';
import { responseSession } from './intake-schema.ts';
import { tenantAccess } from './tenant-policy.ts';
const runtime = pgRole('snapform_runtime').existing();
const response = {
  sessionId: uuid('session_id').notNull(),
  workspaceId: uuid('workspace_id').notNull(),
  formId: uuid('form_id').notNull(),
  versionId: uuid('version_id').notNull(),
};
const responseIdentity = [
  responseSession.workspaceId,
  responseSession.formId,
  responseSession.versionId,
  responseSession.id,
] as const;
// Only the exceptions: an enquiry with no row and no working reply is waiting.
export const enquiryState = pgTable(
  'enquiry_state',
  {
    ...response,
    sessionId: uuid('session_id').primaryKey(),
    state: text('state', { enum: ['later', 'done'] }).notNull(),
    until: timestamp('until', { withTimezone: true }),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => {
    const own = sql`${tenantAccess(table.workspaceId, 'write')} and ${table.updatedBy}=current_setting('snapform.user_id',true)`;
    return [
      foreignKey({
        name: 'enquiry_state_response_fk',
        columns: [
          table.workspaceId,
          table.formId,
          table.versionId,
          table.sessionId,
        ],
        foreignColumns: [...responseIdentity],
      }).onDelete('cascade'),
      index('enquiry_state_workspace_idx').on(table.workspaceId),
      check(
        'enquiry_state_value',
        sql`(${table.state}='later' and ${table.until} is not null) or (${table.state}='done' and ${table.until} is null)`,
      ),
      pgPolicy('enquiry_state_read', {
        for: 'select',
        to: runtime,
        using: tenantAccess(table.workspaceId, 'read'),
      }),
      pgPolicy('enquiry_state_create', {
        for: 'insert',
        to: runtime,
        withCheck: own,
      }),
      pgPolicy('enquiry_state_update', {
        for: 'update',
        to: runtime,
        using: tenantAccess(table.workspaceId, 'write'),
        withCheck: own,
      }),
      pgPolicy('enquiry_state_delete', {
        for: 'delete',
        to: runtime,
        using: tenantAccess(table.workspaceId, 'write'),
      }),
    ];
  },
).enableRLS();
// Written only by queue_enquiry_reply and undo_enquiry_reply (migration 0049),
// which choose the recipient; sent only by Jobs under a lease.
export const enquiryReply = pgTable(
  'enquiry_reply',
  {
    id: uuid('id').primaryKey(),
    ...response,
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    recipientEmail: text('recipient_email').notNull(),
    body: text('body').notNull(),
    status: text('status', { enum: emailDeliveryStates })
      .notNull()
      .default('pending'),
    reason: text('reason'),
    attempts: integer('attempts').notNull().default(0),
    firstAttemptAt: timestamp('first_attempt_at', { withTimezone: true }),
    availableAt: timestamp('available_at', { withTimezone: true }).notNull(),
    leaseToken: uuid('lease_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    providerId: uuid('provider_id'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('enquiry_reply_provider').on(table.providerId),
    foreignKey({
      name: 'enquiry_reply_response_fk',
      columns: [
        table.workspaceId,
        table.formId,
        table.versionId,
        table.sessionId,
      ],
      foreignColumns: [...responseIdentity],
    }).onDelete('cascade'),
    // One working reply per enquiry, whoever presses first.
    uniqueIndex('enquiry_reply_working')
      .on(table.sessionId)
      .where(
        sql`${table.status} in ('pending','sending','accepted','delivered','complained')`,
      ),
    index('enquiry_reply_workspace_idx').on(table.workspaceId, table.createdAt),
    index('enquiry_reply_due_idx')
      .on(table.availableAt)
      .where(sql`${table.status} in ('pending','sending')`),
    check(
      'enquiry_reply_body',
      sql`char_length(${table.body}) between 1 and 5000 and btrim(${table.body})<>''`,
    ),
    check(
      'enquiry_reply_recipient',
      sql`char_length(${table.recipientEmail}) between 3 and 254`,
    ),
    check('enquiry_reply_attempts', sql`${table.attempts} between 0 and 8`),
    check(
      'enquiry_reply_lease',
      sql`(${table.status}='sending' and ${table.leaseToken} is not null and ${table.leaseUntil} is not null and ${table.firstAttemptAt} is not null) or (${table.status}<>'sending' and ${table.leaseToken} is null and ${table.leaseUntil} is null)`,
    ),
    check(
      'enquiry_reply_state',
      sql`(${table.status} in ('pending','sending','accepted','delivered','bounced','complained','failed','suppressed') and ${table.reason} is null) or (${table.status}='cancelled' and coalesce(${table.reason},'') in ('undone','deleted')) or (${table.status}='needs_action' and coalesce(${table.reason},'') in ('sender-unavailable','configuration','provider-rejected','idempotency-expired','attempts-exhausted'))`,
    ),
    pgPolicy('enquiry_reply_read', {
      for: 'select',
      to: runtime,
      using: tenantAccess(table.workspaceId, 'read'),
    }),
  ],
).enableRLS();
