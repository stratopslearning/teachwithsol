import { describe, expect, it } from 'vitest';

import { chooseNudge } from '@/lib/email/onboarding';
import { finishSetupEmail, nextTeachingStepEmail, welcomeTeacherEmail } from '@/lib/email/templates';

describe('onboarding follow-up rules', () => {
  const base = { platformStaff: false, teaching: false, learning: false, checklistOpen: false };

  it('someone who never picked a path gets "finish setup"', () => {
    expect(chooseNudge(base)).toBe('finish_setup');
  });

  it('a professor mid-checklist gets their next step; a finished one gets nothing', () => {
    expect(chooseNudge({ ...base, teaching: true, checklistOpen: true })).toBe('next_step');
    expect(chooseNudge({ ...base, teaching: true, checklistOpen: false })).toBeNull();
  });

  it('students and staff are left alone', () => {
    expect(chooseNudge({ ...base, learning: true })).toBeNull();
    expect(chooseNudge({ ...base, platformStaff: true })).toBeNull();
  });
});

describe('onboarding email templates', () => {
  it('welcome lists the four steps, the trial end and the link', () => {
    const t = welcomeTeacherEmail({
      firstName: 'Ada',
      trialEndsAt: new Date('2026-12-28T12:00:00Z'),
      dashboardUrl: 'https://app.example.test/dashboard/professor',
    });
    expect(t.subject).toBe('Your SOL workspace is ready');
    expect(t.text).toContain('Hi Ada,');
    expect(t.text).toContain('4. Invite your students');
    expect(t.text).toContain('December 28');
    expect(t.html).toContain('https://app.example.test/dashboard/professor');
  });

  it('next-step email names the step and escapes HTML', () => {
    const t = nextTeachingStepEmail({
      firstName: '<b>x</b>',
      stepLabel: 'Add course materials',
      stepHint: 'Slides & notes.',
      stepUrl: 'https://app.example.test/dashboard/professor/materials/c1',
      doneCount: 1,
      totalCount: 4,
    });
    expect(t.subject).toBe('Next step on SOL: add course materials');
    expect(t.text).toContain('1 of 4 steps');
    expect(t.html).not.toContain('<b>x</b>');
  });

  it('finish-setup email links to onboarding', () => {
    const t = finishSetupEmail({ onboardingUrl: 'https://app.example.test/onboarding' });
    expect(t.text).toContain('https://app.example.test/onboarding');
    expect(t.text.startsWith('Hi,')).toBe(true);
  });
});
