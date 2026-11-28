import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closeTestDb, getTestDb, type TestDb } from '../helpers/db';
import { makeUser } from '../helpers/factories';
import { workspaces, workspaceLicenses, roleBindings } from '@/app/db/schema';
import { eq } from 'drizzle-orm';
import { hasTestDb } from '@/tests/helpers/testDb';

const skip = !hasTestDb();

describe.skipIf(skip)('wf.onboarding.provision', () => {
  let db: TestDb;
  const cleanupWs: string[] = [];
  const cleanupUsers: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    (globalThis as { __neonPool__?: unknown }).__neonPool__ = undefined;
    db = getTestDb();
  });

  afterAll(async () => {
    for (const id of cleanupWs) {
      try {
        await db.delete(roleBindings).where(eq(roleBindings.tenantId, id));
        await db
          .delete(workspaceLicenses)
          .where(eq(workspaceLicenses.workspaceId, id));
        await db.delete(workspaces).where(eq(workspaces.id, id));
      } catch {
        // audit_log is append-only; deleting a tenant can try to NULL audit FKs.
      }
    }
    // Skip users delete (audit_log actor FK). Ephemeral CI DB is discarded.
    await closeTestDb();
  });

  for (const sku of ['creator', 'department', 'institution'] as const) {
    it(`provisionWorkspace creates ${sku} with owner binding + license`, async () => {
      const owner = await makeUser(db, {
        email: `prov-${sku}-${Date.now()}@isolation.test`,
      });
      cleanupUsers.push(owner.id);

      const { provisionWorkspace } = await import('@/lib/workspace/provision');
      const slug = `prov-${sku}-${Date.now()}`.slice(0, 40);
      const result = await provisionWorkspace({
        type: sku,
        name: `Provision ${sku}`,
        slug,
        ownerUserId: owner.id,
        actorUserId: owner.id,
      });
      cleanupWs.push(result.workspace.id);

      expect(result.workspace.type).toBe(sku);
      expect(result.license).toBeTruthy();

      const binding = await db.query.roleBindings.findFirst({
        where: eq(roleBindings.userId, owner.id),
      });
      expect(binding?.role).toBe('owner');
      expect(binding?.tenantId).toBe(result.workspace.id);
      expect(binding?.scopeType).toBe('organization');
    });
  }

  it('self-serve creator: blocked until the free trial is granted, then can teach', async () => {
    const owner = await makeUser(db, { email: `prov-trial-${Date.now()}@isolation.test` });
    cleanupUsers.push(owner.id);
    const { provisionWorkspace } = await import('@/lib/workspace/provision');
    const {
      FREE_TRIAL_DAYS,
      assertWorkspaceAllowsTeaching,
      getWorkspaceTrialStatus,
      grantWorkspaceCompAccess,
    } = await import('@/lib/workspace/entitlement');

    const { workspace, created } = await provisionWorkspace({
      type: 'creator',
      name: 'Trial creator',
      slug: `prov-trial-${Date.now()}`.slice(0, 40),
      ownerUserId: owner.id,
      actorUserId: owner.id,
    });
    cleanupWs.push(workspace.id);
    expect(created).toBe(true);
    expect((await assertWorkspaceAllowsTeaching(workspace.id)).ok).toBe(false);

    await grantWorkspaceCompAccess({ workspaceId: workspace.id, days: FREE_TRIAL_DAYS });
    expect((await assertWorkspaceAllowsTeaching(workspace.id)).ok).toBe(true);
    expect((await getWorkspaceTrialStatus(workspace.id))?.daysLeft).toBe(FREE_TRIAL_DAYS);
  });
});
