import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closeTestDb, getTestDb } from '../helpers/db';
import { makeUser } from '../helpers/factories';
import { hasTestDb } from '@/tests/helpers/testDb';

const skip = !hasTestDb();

describe.skipIf(skip)('admin onboarding funnel', () => {
  beforeAll(() => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL!;
    (globalThis as { __neonPool__?: unknown }).__neonPool__ = undefined;
  });
  afterAll(async () => {
    await closeTestDb();
  });

  it('counts a fresh sign-up as stuck at the role picker', async () => {
    const db = getTestDb();
    const u = await makeUser(db, { email: `funnel-${Date.now()}@isolation.test` });
    const { loadAdminOnboardingFunnel } = await import('@/lib/data/pages/adminOnboarding');
    const f = await loadAdminOnboardingFunnel();

    const signedUp = f.people.find((s) => s.key === 'signed_up')!.count;
    const picked = f.people.find((s) => s.key === 'picked_path')!.count;
    expect(signedUp).toBeGreaterThanOrEqual(1);
    expect(picked).toBeLessThanOrEqual(signedUp);
    expect(f.workspaces.map((s) => s.key)).toEqual(['workspaces', 'course', 'materials', 'quiz', 'students', 'attempt']);
    expect(f.recent.find((r) => r.email === u.email)?.path).toBe('none');
  });
});
