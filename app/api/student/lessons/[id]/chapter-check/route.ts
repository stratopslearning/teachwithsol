import { NextResponse } from 'next/server';
import { z } from 'zod';

import { route } from '@/lib/api/route';
import { ApiError } from '@/lib/api/errors';
import {
  drawChapterSectionCheck,
  markChapterSectionRead,
  submitChapterSectionCheck,
} from '@/lib/lms/chapterProgress';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  sectionId: z.string().trim().min(1, 'sectionId is required'),
  /** Check answers; omit with markRead for a reading-only section. */
  answers: z.record(z.string()).optional(),
  markRead: z.boolean().optional(),
  moduleItemId: z.string().nullish(),
});

export const POST = route<{ id: string }, typeof bodySchema>(
  { auth: 'learner', body: bodySchema },
  async ({ params, user, body }) => {
    const common = {
      studentId: user.id,
      lessonId: params.id,
      sectionId: body.sectionId,
      moduleItemId: body.moduleItemId ?? null,
    };
    if (body.markRead) {
      return NextResponse.json(await markChapterSectionRead(common));
    }
    if (!body.answers) throw ApiError.badRequest('answers are required');
    return NextResponse.json(
      await submitChapterSectionCheck({ ...common, answers: body.answers }),
    );
  },
);

/** Questions for the current attempt: `?sectionId=…`. No answers are sent. */
export const GET = route<{ id: string }>(
  { auth: 'learner' },
  async ({ req, params, user }) => {
    const sectionId = new URL(req.url).searchParams.get('sectionId')?.trim();
    if (!sectionId) throw ApiError.badRequest('sectionId is required');
    return NextResponse.json(
      await drawChapterSectionCheck({
        studentId: user.id,
        lessonId: params.id,
        sectionId,
      }),
    );
  },
);
