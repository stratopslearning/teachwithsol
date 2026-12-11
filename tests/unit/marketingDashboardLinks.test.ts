import { describe, expect, it } from 'vitest';

import { marketingDashboardCtaLabel, resolveMarketingDashboardHref } from '@/lib/marketing/dashboardLinks';

const none = { teaching: false, learning: false, workspaceAdmin: false, platformStaff: false };

describe('marketing dashboard CTA', () => {
  it('a brand-new account (no path picked) gets "Finish setup" to onboarding', () => {
    expect(resolveMarketingDashboardHref(none, false)).toMatch(/\/onboarding$/);
    expect(marketingDashboardCtaLabel(none, false)).toBe('Finish setup');
  });

  it('teachers and students still go to their dashboards', () => {
    expect(resolveMarketingDashboardHref({ ...none, teaching: true }, false)).toMatch(/\/dashboard\/professor$/);
    expect(resolveMarketingDashboardHref({ ...none, learning: true }, false)).toMatch(/\/dashboard\/student$/);
    expect(marketingDashboardCtaLabel({ ...none, teaching: true }, false)).toBe('Open your dashboard');
  });
});
