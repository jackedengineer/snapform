import { expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { openDatabase } from '../src/client.ts';
import { user } from '../src/schema.ts';
import { membership } from '../src/workspace-schema.ts';
import { createWorkspace } from '../src/workspaces.ts';
import { createForm } from '../src/forms.ts';
import { publishForm } from '../src/publication.ts';
import { startIntake, mutateIntake } from '../src/intake.ts';
import {
  getEmailSettings,
  getEmailOverview,
  configureEmailNotifications,
} from '../src/notification-settings.ts';
import { formFixture } from '../../contracts/test/form-fixture.ts';
type NotificationFixture = {
  tx: import('../src/client.ts').Transaction;
  actor: string;
  formId: string;
  email: string;
  workspace: { id: string };
  submit: () => Promise<string>;
};
async function withNotificationForm(
  run: (fixture: NotificationFixture) => Promise<void>,
) {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL),
    rollback = Error('Rollback notification fixtures');
  try {
    await expect(
      db.transaction(async (tx) => {
        const actor = crypto.randomUUID(),
          formId = crypto.randomUUID(),
          email = `${actor}@example.invalid`;
        await tx.insert(user).values({
          id: actor,
          name: 'Notification QA',
          email,
          emailVerified: true,
        });
        const workspace = await createWorkspace(tx, actor, {
          id: crypto.randomUUID(),
          name: 'Notification QA',
          segment: 'agency',
        });
        const { definition, ids } = formFixture();
        await createForm(tx, actor, workspace.id, { id: formId, definition });
        const published = await publishForm(tx, actor, workspace.id, formId, {
          versionId: crypto.randomUUID(),
          expectedRevision: 1,
        });
        if (!published.publication) throw Error('Publication required');
        const publicId = published.publication.publicId;
        const submit = async () => {
          const id = crypto.randomUUID(),
            hash = id.replaceAll('-', '').repeat(2);
          await startIntake(tx, publicId, id, hash);
          await mutateIntake(tx, publicId, id, hash, 'submit', {
            operationId: crypto.randomUUID(),
            expectedRevision: 1,
            answers: {
              [ids.budget]: { state: 'value', value: 0 },
              [ids.contact]: { state: 'value', value: 'qa@example.invalid' },
            },
          });
          return id;
        };
        await run({ tx, actor, formId, email, workspace, submit });
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await close();
  }
}
it('emails the owner from the first publish, and only for later submissions once turned back on', async () => {
  await withNotificationForm(
    async ({ tx, actor, formId, email, workspace, submit }) => {
      expect(await getEmailOverview(tx, actor, workspace.id, formId)).toEqual({
        settings: { enabled: true, revision: 1 },
        deliveries: [],
      });
      expect(
        await configureEmailNotifications(tx, actor, workspace.id, formId, {
          enabled: false,
          expectedRevision: 1,
        }),
      ).toEqual({ enabled: false, revision: 2 });
      // Publishing again keeps the owner’s choice.
      await publishForm(tx, actor, workspace.id, formId, {
        versionId: crypto.randomUUID(),
        expectedRevision: 1,
      });
      expect(await getEmailSettings(tx, actor, workspace.id, formId)).toEqual({
        enabled: false,
        revision: 2,
      });
      await submit();
      expect(
        await configureEmailNotifications(tx, actor, workspace.id, formId, {
          enabled: true,
          expectedRevision: 2,
        }),
      ).toEqual({ enabled: true, revision: 3 });
      expect(
        (
          await tx.execute(
            sql`select id from response_email_delivery where form_id=${formId}::uuid`,
          )
        ).rows,
      ).toHaveLength(0);
      const responseId = await submit();
      const overview = await getEmailOverview(tx, actor, workspace.id, formId);
      expect(overview.deliveries).toHaveLength(1);
      expect(overview.deliveries[0]).toMatchObject({
        responseId,
        status: 'pending',
        attempts: 0,
        reason: null,
      });
      expect(Object.keys(overview.deliveries[0]).sort()).toEqual([
        'attempts',
        'createdAt',
        'id',
        'reason',
        'responseId',
        'retryable',
        'status',
      ]);
      await getEmailSettings(tx, actor, workspace.id, formId);
      const queued = (
        await tx.execute(
          sql`select recipient_user_id,recipient_email,status,settings_revision from response_email_delivery where session_id=${responseId}::uuid`,
        )
      ).rows;
      expect(queued).toEqual([
        {
          recipient_user_id: actor,
          recipient_email: email,
          status: 'pending',
          settings_revision: 3,
        },
      ]);
    },
  );
}, 30000);
it('serializes settings changes and preserves cancellation when re-enabled', async () => {
  await withNotificationForm(
    async ({ tx, actor, formId, workspace, submit }) => {
      await configureEmailNotifications(tx, actor, workspace.id, formId, {
        enabled: true,
        expectedRevision: 0,
      });
      const responseId = await submit();
      expect(
        await configureEmailNotifications(tx, actor, workspace.id, formId, {
          enabled: true,
          expectedRevision: 0,
        }),
      ).toEqual({ enabled: true, revision: 1 });
      await expect(
        configureEmailNotifications(tx, actor, workspace.id, formId, {
          enabled: false,
          expectedRevision: 0,
        }),
      ).rejects.toThrow('EMAIL_SETTINGS_CONFLICT');
      expect(
        await configureEmailNotifications(tx, actor, workspace.id, formId, {
          enabled: false,
          expectedRevision: 1,
        }),
      ).toEqual({ enabled: false, revision: 2 });
      expect(
        (
          await tx.execute(
            sql`select status,reason from response_email_delivery where session_id=${responseId}::uuid`,
          )
        ).rows,
      ).toEqual([{ status: 'cancelled', reason: 'disabled' }]);
      await configureEmailNotifications(tx, actor, workspace.id, formId, {
        enabled: true,
        expectedRevision: 2,
      });
      expect(
        (
          await tx.execute(
            sql`select status from response_email_delivery where form_id=${formId}::uuid`,
          )
        ).rows,
      ).toEqual([{ status: 'cancelled' }]);
    },
  );
}, 30000);
it('enforces real membership and denies direct notification writes', async () => {
  await withNotificationForm(async ({ tx, actor, formId, workspace }) => {
    await configureEmailNotifications(tx, actor, workspace.id, formId, {
      enabled: true,
      expectedRevision: 0,
    });
    await configureEmailNotifications(tx, actor, workspace.id, formId, {
      enabled: false,
      expectedRevision: 1,
    });
    await configureEmailNotifications(tx, actor, workspace.id, formId, {
      enabled: true,
      expectedRevision: 2,
    });
    const viewer = crypto.randomUUID();
    await tx.insert(user).values({
      id: viewer,
      name: 'Viewer QA',
      email: `${viewer}@example.invalid`,
      emailVerified: true,
    });
    await tx.insert(membership).values({
      workspaceId: workspace.id,
      userId: viewer,
      role: 'viewer',
    });
    expect(
      (await getEmailSettings(tx, viewer, workspace.id, formId)).enabled,
    ).toBe(true);
    await expect(
      configureEmailNotifications(tx, viewer, workspace.id, formId, {
        enabled: false,
        expectedRevision: 3,
      }),
    ).rejects.toThrow('FORBIDDEN');
    await expect(
      getEmailSettings(tx, crypto.randomUUID(), workspace.id, formId),
    ).rejects.toThrow('WORKSPACE_NOT_FOUND');
    const privileges = (
      await tx.execute(
        sql`select has_table_privilege(current_user,'public.response_email_delivery','INSERT') as insert,has_table_privilege(current_user,'public.response_email_delivery','UPDATE') as update,has_table_privilege('snapform_jobs','public.user','SELECT') as job_auth_read`,
      )
    ).rows;
    expect(privileges).toEqual([
      { insert: false, update: false, job_auth_read: false },
    ]);
  });
}, 30000);
it('keeps email delivery claims and outcomes outside application authority', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  try {
    await expect(
      db.execute(
        sql`select * from public.claim_owner_emails(1,${crypto.randomUUID()}::uuid)`,
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(
      db.execute(
        sql`select public.prepare_owner_email(${crypto.randomUUID()}::uuid,${crypto.randomUUID()}::uuid)`,
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(
      (
        await db.execute(
          sql`select has_function_privilege('snapform_jobs','public.prepare_owner_email(uuid,uuid)','EXECUTE') as prepare`,
        )
      ).rows,
    ).toEqual([{ prepare: true }]);
    expect(
      (
        await db.execute(
          sql`select has_function_privilege('snapform_jobs','public.claim_owner_emails(integer,uuid)','EXECUTE') as claim,has_function_privilege(current_user,'public.record_owner_email(uuid,uuid,text,uuid,text,integer)','EXECUTE') as app_write,has_table_privilege('snapform_jobs','public.response_email_delivery','UPDATE') as direct_write`,
        )
      ).rows,
    ).toEqual([{ claim: true, app_write: false, direct_write: false }]);
  } finally {
    await close();
  }
});
it('gives Jobs only a bounded owner email summary for a delivery it holds', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  try {
    await expect(
      db.execute(
        sql`select * from public.owner_email_summary(${crypto.randomUUID()}::uuid,${crypto.randomUUID()}::uuid)`,
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(
      (
        await db.execute(sql`select
          has_function_privilege('snapform_jobs','public.owner_email_summary(uuid,uuid)','EXECUTE') as jobs,
          has_function_privilege(current_user,'public.owner_email_summary(uuid,uuid)','EXECUTE') as app,
          has_table_privilege('snapform_jobs','public.response_session','SELECT') as jobs_answers,
          has_table_privilege('snapform_jobs','public.form_version','SELECT') as jobs_definitions,
          p.prosecdef as definer,p.provolatile as volatility,p.proconfig as config,
          pg_get_function_result(p.oid) as result
          from pg_proc p where p.oid='public.owner_email_summary(uuid,uuid)'::regprocedure`)
      ).rows,
    ).toEqual([
      {
        jobs: true,
        app: false,
        jobs_answers: false,
        jobs_definitions: false,
        definer: true,
        volatility: 's',
        config: ['search_path=pg_catalog'],
        result:
          'TABLE(form_title text, submitted_at timestamp with time zone, respondent_name text, respondent_email text)',
      },
    ]);
  } finally {
    await close();
  }
});
it('gives Jobs one response’s answers only through the delivery it holds', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  try {
    await expect(
      db.execute(
        sql`select * from public.owner_email_answers(${crypto.randomUUID()}::uuid,${crypto.randomUUID()}::uuid)`,
      ),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(
      (
        await db.execute(sql`select
          has_function_privilege('snapform_jobs','public.owner_email_answers(uuid,uuid)','EXECUTE') as jobs,
          has_function_privilege(current_user,'public.owner_email_answers(uuid,uuid)','EXECUTE') as app,
          p.prosecdef as definer,p.provolatile as volatility,p.proconfig as config,
          pg_get_function_result(p.oid) as result
          from pg_proc p where p.oid='public.owner_email_answers(uuid,uuid)'::regprocedure`)
      ).rows,
    ).toEqual([
      {
        jobs: true,
        app: false,
        definer: true,
        volatility: 's',
        config: ['search_path=pg_catalog'],
        result: 'TABLE(definition jsonb, answers jsonb)',
      },
    ]);
  } finally {
    await close();
  }
});
