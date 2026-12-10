import { NextResponse } from 'next/server';
import { z } from 'zod';

import { enforceRateLimit } from '@/lib/api/rateLimitGuard';
import { route } from '@/lib/api/route';
import { beginCourseMediaUpload } from '@/lib/lms/courseMedia';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  contentType: z.string().min(1).max(100),
  byteSize: z.number().int().positive(),
});

/** Begin a browser → S3 upload of a chapter image or audio file. */
export const POST = route<{ courseId: string }, typeof bodySchema>(
  { auth: 'manageCourse', body: bodySchema },
  async ({ params, user, body }) => {
    const limited = await enforceRateLimit({
      key: `course-media-upload:${user.id}`,
      limit: 60,
      windowMs: 60_000,
      prefix: 'rl',
    });
    if (limited) return limited;
    return NextResponse.json(
      await beginCourseMediaUpload(user, params.courseId, body),
      { status: 201 },
    );
  },
);
