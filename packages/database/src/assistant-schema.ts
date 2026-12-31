import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgRole,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AssistantBrief } from '@snapform/contracts/enquiry-assistant';
import type { BusinessProfile } from '@snapform/contracts/form-context';
import { user } from './schema.ts';
import { responseSession } from './intake-schema.ts';
import { tenantAccess } from './tenant-policy.ts';
import { workspace } from './workspace-schema.ts';
const runtime = pgRole('snapform_runtime').existing();
const time = (name: string) => timestamp(name, { withTimezone: true });
// What the owner says about their business, and whether Claude may read their
// clients' answers (ADR-028). No row means it may not.
export const businessCard = pgTable(
  'business_card',
  {
    workspaceId: uuid('workspace_id')
      .primaryKey()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    profile: jsonb('profile').$type<BusinessProfile>().notNull(),
    /** Moves only when the words change; a brief written before it is stale. */
    profileAt: time('profile_at').notNull().defaultNow(),
    readsEnquiries: boolean('reads_enquiries').notNull().default(false),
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
        'business_card_profile',
        sql`jsonb_typeof(${table.profile})='object' and octet_length(${table.profile}::text)<=16384`,
      ),
      pgPolicy('business_card_read', {
        for: 'select',
        to: runtime,
        using: tenantAccess(table.workspaceId, 'read'),
      }),
      pgPolicy('business_card_create', {
        for: 'insert',
        to: runtime,
        withCheck: own,
      }),
      pgPolicy('business_card_update', {
        for: 'update',
        to: runtime,
        using: owner,
        withCheck: own,
      }),
    ];
  },
).enableRLS();
// Written only by the claim and finish functions in migration 0050.
export const enquiryBrief = pgTable(
  'enquiry_brief',
  {
    sessionId: uuid('session_id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    formId: uuid('form_id').notNull(),
    versionId: uuid('version_id').notNull(),
    status: text('status', { enum: ['reading', 'ready', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(1),
    leaseToken: uuid('lease_token'),
    leaseUntil: time('lease_until'),
    /** The business card this was, or is being, written against. */
    cardAt: time('card_at').notNull(),
    content: jsonb('content').$type<AssistantBrief>(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'enquiry_brief_response_fk',
      columns: [
        table.workspaceId,
        table.formId,
        table.versionId,
        table.sessionId,
      ],
      foreignColumns: [
        responseSession.workspaceId,
        responseSession.formId,
        responseSession.versionId,
        responseSession.id,
      ],
    }).onDelete('cascade'),
    index('enquiry_brief_workspace_idx').on(table.workspaceId),
    uniqueIndex('enquiry_brief_lease_idx').on(table.leaseToken),
    check('enquiry_brief_attempts', sql`${table.attempts} between 1 and 3`),
    check(
      'enquiry_brief_state',
      sql`(${table.status}='reading')=(${table.leaseToken} is not null) and (${table.status}='reading')=(${table.leaseUntil} is not null) and (${table.status}='ready')=(${table.content} is not null) and ${table.status} in ('reading','ready','failed')`,
    ),
    check(
      'enquiry_brief_content',
      sql`${table.content} is null or (jsonb_typeof(${table.content})='object' and octet_length(${table.content}::text)<=32768)`,
    ),
    pgPolicy('enquiry_brief_read', {
      for: 'select',
      to: runtime,
      using: tenantAccess(table.workspaceId, 'read'),
    }),
  ],
).enableRLS();
// One row per call to Claude, written before the call so that limits hold even
// when its answer is lost. No words, and no policy: the app can't read it.
export const aiCall = pgTable(
  'ai_call',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    purpose: text('purpose', {
      enum: ['enquiry-brief', 'form-build'],
    }).notNull(),
    /** Who asked for a form build; a reading has no asker. */
    createdBy: text('created_by').references(() => user.id, {
      onDelete: 'set null',
    }),
    model: text('model'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    /** Null while it runs, or when its answer never arrived. */
    outcome: text('outcome', {
      enum: ['read', 'built', 'refused', 'incomplete', 'rejected', 'failed'],
    }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('ai_call_workspace_idx').on(table.workspaceId, table.createdAt),
    index('ai_call_created_idx').on(table.createdAt),
    index('ai_call_person_idx')
      .on(table.createdBy, table.createdAt)
      .where(sql`${table.createdBy} is not null`),
    check(
      'ai_call_purpose',
      sql`${table.purpose} in ('enquiry-brief','form-build')`,
    ),
    check(
      'ai_call_outcome',
      sql`${table.outcome} is null or ${table.outcome} in ('read','built','refused','incomplete','rejected','failed')`,
    ),
    check(
      'ai_call_usage',
      sql`(${table.inputTokens} is null or ${table.inputTokens}>=0) and (${table.outputTokens} is null or ${table.outputTokens}>=0) and (${table.model} is null or char_length(${table.model})<=80)`,
    ),
  ],
).enableRLS();
