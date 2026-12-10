import { NextResponse } from 'next/server';

import { route } from '@/lib/api/route';
import { courseMediaRedirectUrl } from '@/lib/lms/courseMedia';

export const dynamic = 'force-dynamic';

/** Chapter image/audio: checks course access, then redirects to a short-lived S3 URL. */
export const GET = route<{ courseId: string; fileId: string }>(
  { auth: 'user' },
  async ({ params, user }) => {
    const url = await courseMediaRedirectUrl(user, params.courseId, params.fileId);
    const res = NextResponse.redirect(url, 302);
    res.headers.set('Cache-Control', 'private, max-age=600');
    return res;
  },
);
