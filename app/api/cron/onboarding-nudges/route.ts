import { NextResponse } from 'next/server';

import { ApiError } from '@/lib/api/errors';
import { isCronAuthorized } from '@/lib/api/cronAuth';
import { route } from '@/lib/api/route';
import { runOnboardingNudges } from '@/lib/email/onboarding';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Daily: one day-3 follow-up for people who haven't reached their first class. */
export const GET = route({ auth: 'public' }, async ({ req }) => {
  if (!isCronAuthorized(req)) throw ApiError.unauthorized();
  return NextResponse.json({ ok: true, ...(await runOnboardingNudges()) });
});
