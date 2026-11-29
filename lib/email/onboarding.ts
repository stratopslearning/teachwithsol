/**
 * Onboarding emails: a welcome when a professor's workspace is created, and
 * one day-3 follow-up for anyone who hasn't reached their first class.
 *
 * No dedupe table: the welcome is sent from the one-time onboarding call, and
 * the follow-up only targets accounts aged [3d, 4d) when a daily cron runs, so
 * each person falls in the window exactly once.
 */
import { getDashboardAreas } from '@/lib/authz/gates';
import { sendTransactionalEmail } from '@/lib/email/send';
import {
  finishSetupEmail,
  nextTeachingStepEmail,
  welcomeTeacherEmail,
} from '@/lib/email/templates';
import { fetchUsersCreatedBetween } from '@/lib/db/userCohorts';
import { getTeacherHomeChecklistSteps } from '@/lib/professor/teacherHomeChecklist';
import { absoluteUrl } from '@/lib/siteUrl';
import { listActiveMembershipsForUser } from '@/lib/workspace/entitlement';

const DAY_MS = 86_400_000;
export const NUDGE_AFTER_DAYS = 3;

export async function sendWelcomeTeacherEmail(opts: {
  email: string | null | undefined;
  firstName?: string | null;
  trialEndsAt?: Date | null;
}): Promise<void> {
  if (!opts.email) return;
  const tpl = welcomeTeacherEmail({
    firstName: opts.firstName,
    trialEndsAt: opts.trialEndsAt,
    dashboardUrl: absoluteUrl('/dashboard/professor'),
  });
  const sent = await sendTransactionalEmail({
    to: opts.email,
    subject: tpl.subject,
    text: tpl.text,
    html: tpl.html,
    tags: { kind: 'onboarding_welcome' },
  });
  if (!sent.ok) console.warn('[onboarding-email] welcome failed', { error: sent.error });
}

export type NudgeKind = 'finish_setup' | 'next_step' | null;

/** Who gets which follow-up. Pure, so the rules are easy to test. */
export function chooseNudge(input: {
  platformStaff: boolean;
  teaching: boolean;
  learning: boolean;
  checklistOpen: boolean;
}): NudgeKind {
  if (input.platformStaff) return null;
  if (!input.teaching && !input.learning) return 'finish_setup';
  if (input.teaching && input.checklistOpen) return 'next_step';
  return null;
}

export async function runOnboardingNudges(now = new Date()): Promise<{
  considered: number;
  sent: number;
  skipped: number;
}> {
  const from = new Date(now.getTime() - (NUDGE_AFTER_DAYS + 1) * DAY_MS);
  const to = new Date(now.getTime() - NUDGE_AFTER_DAYS * DAY_MS);
  const cohort = await fetchUsersCreatedBetween(from, to);

  let sent = 0;
  let skipped = 0;
  for (const u of cohort) {
    try {
      if (!u.email) {
        skipped += 1;
        continue;
      }
      const areas = await getDashboardAreas(u);
      let steps: Awaited<ReturnType<typeof getTeacherHomeChecklistSteps>> = [];
      if (areas.teaching) {
        const ws = (await listActiveMembershipsForUser(u.id))[0];
        if (ws) steps = await getTeacherHomeChecklistSteps(ws.workspaceId);
      }
      const next = steps.find((s) => !s.done);
      const kind = chooseNudge({
        platformStaff: u.platformStaff,
        teaching: areas.teaching,
        learning: areas.learning,
        checklistOpen: Boolean(next),
      });

      let tpl: { subject: string; text: string; html: string } | null = null;
      if (kind === 'finish_setup') {
        tpl = finishSetupEmail({ firstName: u.firstName, onboardingUrl: absoluteUrl('/onboarding') });
      } else if (kind === 'next_step' && next) {
        tpl = nextTeachingStepEmail({
          firstName: u.firstName,
          stepLabel: next.label,
          stepHint: next.hint,
          stepUrl: absoluteUrl(next.href),
          doneCount: steps.filter((s) => s.done).length,
          totalCount: steps.length,
        });
      }
      if (!tpl) {
        skipped += 1;
        continue;
      }
      const res = await sendTransactionalEmail({
        to: u.email,
        subject: tpl.subject,
        text: tpl.text,
        html: tpl.html,
        tags: { kind: `onboarding_${kind}` },
      });
      if (res.ok && !('skipped' in res && res.skipped)) sent += 1;
      else skipped += 1;
    } catch (err) {
      skipped += 1;
      console.error('[onboarding-email] nudge failed', { userId: u.id, err });
    }
  }
  return { considered: cohort.length, sent, skipped };
}
