import { isNotNull } from 'drizzle-orm';

import { attempts } from '@/app/db/schema';
import { fetchAdminWorkspaceDirectory } from '@/lib/admin/platformReads';
import { getDashboardAreas } from '@/lib/authz/gates';
import { fetchUsersCreatedBetween } from '@/lib/db/userCohorts';
import { withTenant } from '@/lib/db/tenantContext';
import { getTeacherHomeChecklistSteps } from '@/lib/professor/teacherHomeChecklist';

export type FunnelStage = { key: string; label: string; count: number };

export type RecentSignup = {
  email: string;
  createdAt: Date;
  path: 'teaching' | 'learning' | 'both' | 'none';
};

/**
 * Onboarding funnel for platform staff, from existing tables (no analytics
 * tool). People stages come from `users` + bindings/enrollments; teaching
 * stages are per workspace, using the same rules as the Overview checklist
 * (the sample course doesn't count). FORCE RLS: workspace reads run under
 * each tenant.
 */
export async function loadAdminOnboardingFunnel(now = new Date()): Promise<{
  people: FunnelStage[];
  workspaces: FunnelStage[];
  recent: RecentSignup[];
}> {
  const everyone = await fetchUsersCreatedBetween(new Date(0), now, 5000);
  let picked = 0;
  let teaching = 0;
  let learning = 0;
  const recentCutoff = now.getTime() - 30 * 86_400_000;
  const recent: RecentSignup[] = [];
  for (const u of everyone) {
    const areas = await getDashboardAreas(u);
    if (areas.teaching || areas.learning) picked += 1;
    if (areas.teaching) teaching += 1;
    if (areas.learning) learning += 1;
    if (u.createdAt.getTime() >= recentCutoff) {
      recent.push({
        email: u.email,
        createdAt: u.createdAt,
        path:
          areas.teaching && areas.learning
            ? 'both'
            : areas.teaching
              ? 'teaching'
              : areas.learning
                ? 'learning'
                : 'none',
      });
    }
  }
  recent.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const directory = await fetchAdminWorkspaceDirectory();
  const counts = { course: 0, materials: 0, quiz: 0, students: 0, attempt: 0 };
  for (const ws of directory) {
    try {
      const steps = await getTeacherHomeChecklistSteps(ws.id);
      const done = (id: string) => steps.find((s) => s.id === id)?.done ?? false;
      if (done('course')) counts.course += 1;
      if (done('materials')) counts.materials += 1;
      if (done('quiz')) counts.quiz += 1;
      if (done('students')) counts.students += 1;
      const submitted = await withTenant(ws.id, null, (tx) =>
        tx.query.attempts.findFirst({ where: isNotNull(attempts.submittedAt), columns: { id: true } }),
      );
      if (submitted) counts.attempt += 1;
    } catch (err) {
      console.error('[admin-onboarding] workspace read failed', { workspaceId: ws.id, err });
    }
  }

  return {
    people: [
      { key: 'signed_up', label: 'Signed up', count: everyone.length },
      { key: 'picked_path', label: 'Picked a path (teaching or learning)', count: picked },
      { key: 'teaching', label: 'Teaching somewhere', count: teaching },
      { key: 'learning', label: 'Enrolled as a student', count: learning },
    ],
    workspaces: [
      { key: 'workspaces', label: 'Workspaces', count: directory.length },
      { key: 'course', label: 'Created a course', count: counts.course },
      { key: 'materials', label: 'Added materials', count: counts.materials },
      { key: 'quiz', label: 'Assigned a quiz', count: counts.quiz },
      { key: 'students', label: 'First student joined', count: counts.students },
      { key: 'attempt', label: 'First submitted attempt', count: counts.attempt },
    ],
    recent,
  };
}
