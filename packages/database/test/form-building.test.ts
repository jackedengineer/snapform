import { expect, it } from 'vitest';
import { openDatabase } from '../src/client.ts';
import type { Transaction } from '../src/client.ts';
import { claimFormBuild, finishFormBuild } from '../src/form-building.ts';
import { user } from '../src/schema.ts';
import { membership } from '../src/workspace-schema.ts';
import { createWorkspace } from '../src/workspaces.ts';
import { seedForm } from './fixtures/forms.ts';

// The application's own login, so grants and row security are really in force.
it('counts each build against the workspace and the person, and stops at the day’s limit', async () => {
  if (!process.env.DATABASE_URL) throw Error('Runtime database required');
  const { db, close } = await openDatabase(process.env.DATABASE_URL);
  const rollback = Error('Rollback form-build fixtures');
  try {
    await expect(
      db.transaction(async (tx) => {
        const { actor, workspaceId } = await seedForm(tx, 'Build cap QA'),
          stranger = await seedForm(tx, 'Stranger QA'),
          viewer = crypto.randomUUID();
        // The first claim also scopes the transaction to the owner, who may add members.
        const first = await claimFormBuild(tx, actor, workspaceId);
        expect(first).toMatch(/^[0-9a-f-]{36}$/);
        await tx.insert(user).values({
          id: viewer,
          name: 'Viewer QA',
          email: `${viewer}@example.invalid`,
          emailVerified: true,
        });
        await tx
          .insert(membership)
          .values({ workspaceId, userId: viewer, role: 'viewer' });
        // A refusal aborts the transaction, so each one gets a savepoint.
        const refused = (
          run: (inner: Transaction) => Promise<unknown>,
          message: string,
        ) =>
          expect(
            tx.transaction(async (inner) => {
              await run(inner);
            }),
          ).rejects.toThrow(message);
        await refused(
          (inner) => claimFormBuild(inner, viewer, workspaceId),
          'FORBIDDEN',
        );
        await refused(
          (inner) => claimFormBuild(inner, stranger.actor, workspaceId),
          'WORKSPACE_NOT_FOUND',
        );

        const result = {
          outcome: 'built' as const,
          model: 'claude-sonnet-5-6',
          usage: { input: 7, output: 9 },
        };
        expect(await finishFormBuild(tx, first!, result)).toBe(true);
        // Settled once: a second answer for the same claim changes nothing.
        expect(await finishFormBuild(tx, first!, result)).toBe(false);
        expect(await finishFormBuild(tx, crypto.randomUUID(), result)).toBe(
          false,
        );

        // A Free workspace builds 30 times in a day.
        for (let made = 1; made < 30; made++)
          expect(await claimFormBuild(tx, actor, workspaceId)).not.toBeNull();
        expect(await claimFormBuild(tx, actor, workspaceId)).toBeNull();
        // Someone else's workspace is not affected.
        expect(
          await claimFormBuild(tx, stranger.actor, stranger.workspaceId),
        ).not.toBeNull();

        // More workspaces don't multiply it: one person builds 60 times a day.
        const second = crypto.randomUUID(),
          third = crypto.randomUUID();
        for (const id of [second, third])
          await createWorkspace(tx, actor, {
            id,
            name: 'More QA',
            segment: 'agency',
          });
        for (let made = 0; made < 30; made++)
          expect(await claimFormBuild(tx, actor, second)).not.toBeNull();
        expect(await claimFormBuild(tx, actor, third)).toBeNull();
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  } finally {
    await close();
  }
}, 120000);
