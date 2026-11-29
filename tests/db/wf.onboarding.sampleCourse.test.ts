import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { closeTestDb, getTestDb, type TestDb } from '../helpers/db';
import { makeUser } from '../helpers/factories';
import { users } from '@/app/db/schema';
import { hasTestDb } from '@/tests/helpers/testDb';

const skip = !hasTestDb();

describe.skipIf(skip)('wf.onboarding.sampleCourse', () => {
  let db: TestDb;

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    (globalThis as { __neonPool__?: unknown }).__neonPool__ = undefined;
    db = getTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('creates a sample course once, with a hidden quiz, and the checklist ignores it', async () => {
    const owner = await makeUser(db, { email: `sample-${Date.now()}@isolation.test` });
    const user = (await db.query.users.findFirst({ where: eq(users.id, owner.id) }))!;

    const { provisionWorkspace } = await import('@/lib/workspace/provision');
    const { grantWorkspaceCompAccess, FREE_TRIAL_DAYS } = await import('@/lib/workspace/entitlement');
    const { createSampleCourse } = await import('@/lib/onboarding/sampleCourse');
    const { getTeacherHomeChecklistSteps } = await import('@/lib/professor/teacherHomeChecklist');
    const { withTenant } = await import('@/lib/db/tenantContext');

    const { workspace } = await provisionWorkspace({
      type: 'creator',
      name: 'Sample owner',
      slug: `sample-${Date.now()}`.slice(0, 40),
      ownerUserId: owner.id,
      actorUserId: owner.id,
    });
    await grantWorkspaceCompAccess({ workspaceId: workspace.id, days: FREE_TRIAL_DAYS });

    const first = await createSampleCourse(user, workspace.id);
    expect(first.created).toBe(true);

    const again = await createSampleCourse(user, workspace.id);
    expect(again).toMatchObject({ courseId: first.courseId, created: false });

    const quizzes = await withTenant(workspace.id, null, (tx) =>
      tx.query.quizzes.findMany({ columns: { title: true, isActive: true } }),
    );
    const sample = quizzes.find((q) => q.title === 'Sample quiz: How students learn');
    expect(sample?.isActive).toBe(false);

    const steps = await getTeacherHomeChecklistSteps(workspace.id);
    expect(steps.find((s) => s.id === 'course')?.done).toBe(false);
  });
});
