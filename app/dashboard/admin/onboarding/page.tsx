import { AdminSection } from '@/components/admin/AdminSection';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/layout/PageHeader';
import { requireAdmin } from '@/lib/auth';
import { loadAdminOnboardingFunnel, type FunnelStage } from '@/lib/data/pages/adminOnboarding';

export const dynamic = 'force-dynamic';

function FunnelBars({ stages }: { stages: FunnelStage[] }) {
  const top = Math.max(1, stages[0]?.count ?? 1);
  return (
    <ol className="flex flex-col gap-3">
      {stages.map((s, i) => {
        const pct = Math.round((s.count / top) * 100);
        const prev = i > 0 ? stages[i - 1]!.count : null;
        const drop = prev != null && prev > 0 ? Math.round(((prev - s.count) / prev) * 100) : null;
        return (
          <li key={s.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-ink">{s.label}</span>
              <span className="tabular-nums text-ink">
                {s.count}
                {drop != null && drop > 0 ? (
                  <span className="ml-2 text-xs text-ink-muted">−{drop}% from previous</span>
                ) : null}
              </span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-surface-sunken">
              <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const PATH_LABEL = { teaching: 'Teaching', learning: 'Student', both: 'Both', none: 'Stuck at role picker' } as const;

export default async function AdminOnboardingPage() {
  const admin = await requireAdmin();
  const funnel = await loadAdminOnboardingFunnel();

  return (
    <AppShell
      role="admin"
      topbarTitle="Onboarding"
      user={{ firstName: admin.firstName, lastName: admin.lastName, email: admin.email }}
    >
      <PageHeader
        eyebrow="Platform ops"
        title="Onboarding funnel"
        description="Where new people get to, from existing data. Teaching stages use the same rules as the Overview checklist; the sample course doesn't count. Platform staff are excluded."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <AdminSection first eyebrow="People" title="Sign-up to first path">
          <FunnelBars stages={funnel.people} />
        </AdminSection>
        <AdminSection first eyebrow="Workspaces" title="Workspace to first class">
          <FunnelBars stages={funnel.workspaces} />
        </AdminSection>
      </div>

      <AdminSection eyebrow="Last 30 days" title="Recent sign-ups">
        {funnel.recent.length === 0 ? (
          <p className="text-sm text-ink-muted">No sign-ups in the last 30 days.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted">
                  <th className="py-2 pr-4 font-medium">Email</th>
                  <th className="py-2 pr-4 font-medium">Signed up</th>
                  <th className="py-2 font-medium">Got to</th>
                </tr>
              </thead>
              <tbody>
                {funnel.recent.map((r) => (
                  <tr key={`${r.email}-${r.createdAt.toISOString()}`} className="border-t border-rule">
                    <td className="py-2 pr-4 text-ink">{r.email}</td>
                    <td className="py-2 pr-4 tabular-nums text-ink-muted">
                      {r.createdAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </td>
                    <td className={r.path === 'none' ? 'py-2 text-destructive' : 'py-2 text-ink'}>
                      {PATH_LABEL[r.path]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminSection>
    </AppShell>
  );
}
