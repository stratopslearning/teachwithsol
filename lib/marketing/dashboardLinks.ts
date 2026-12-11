import type { DashboardAreas } from '@/lib/authz/gates';
import { paymentsEnabled } from '@/lib/featureFlags';
import { solHref } from '@/lib/solHosts';

export function resolveMarketingDashboardHref(
  areas: DashboardAreas,
  paid: boolean,
): string {
  if (areas.platformStaff) return solHref('/dashboard/admin');
  if (areas.teaching && areas.learning) return solHref('/dashboard/home');
  if (areas.teaching) return solHref('/dashboard/professor');
  if (areas.learning) {
    const entitled = !paymentsEnabled() || paid;
    return entitled ? solHref('/dashboard/student') : solHref('/payment');
  }
  // Signed up but hasn't picked "I teach" / "I'm a student" yet.
  return solHref('/onboarding');
}

export function marketingDashboardCtaLabel(
  areas: DashboardAreas,
  paid: boolean,
): string {
  const entitled = !paymentsEnabled() || paid;
  if (areas.learning && !entitled) return 'Complete enrolment';
  if (!areas.platformStaff && !areas.teaching && !areas.learning) return 'Finish setup';
  return 'Open your dashboard';
}
