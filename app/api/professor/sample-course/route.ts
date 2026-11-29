import { NextResponse } from 'next/server';

import { ApiError } from '@/lib/api/errors';
import { route } from '@/lib/api/route';
import { createSampleCourse } from '@/lib/onboarding/sampleCourse';
import { getActiveWorkspaceId } from '@/lib/workspace';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Create (or return) the sample course in the professor's active workspace. */
export const POST = route({ auth: 'teaching' }, async ({ user }) => {
  const workspaceId = await getActiveWorkspaceId(user.id);
  if (!workspaceId) throw ApiError.forbidden('No workspace selected');
  const result = await createSampleCourse(user, workspaceId);
  return NextResponse.json({
    ok: true,
    ...result,
    redirectTo: `/dashboard/professor/courses/${result.courseId}`,
  });
});
