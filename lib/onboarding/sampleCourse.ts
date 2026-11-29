/**
 * One-click sample course so a new professor can see SOL working before
 * uploading anything: a course + section, one short reading as a course
 * material, and a hidden 5-question quiz on it. All content is written here,
 * so creating it costs no AI generation (the reading is indexed like any
 * upload). The getting-started checklist ignores this course.
 */
import { and, eq } from 'drizzle-orm';

import { courses } from '@/app/db/schema';
import { ApiError } from '@/lib/api/errors';
import { createCourseDefiner } from '@/lib/db/entityScopedReads';
import { activeOnly } from '@/lib/db/filters';
import { withTenant } from '@/lib/db/tenantContext';
import type { UserData } from '@/lib/getOrCreateUser';
import { addMaterialFromUpload } from '@/lib/knowledge/materials';
import { bindLeadInstructor } from '@/lib/offerings/create';
import { createSectionForCourse } from '@/lib/professor/createSection';
import { createQuiz, type QuizQuestionInput } from '@/lib/professor/mutations';
import {
  assertWorkspaceAllowsCourseCreate,
  userCanCreateCoursesInWorkspace,
} from '@/lib/workspace/entitlement';

import { SAMPLE_COURSE_TITLE } from '@/lib/onboarding/sampleCourseTitle';

export { SAMPLE_COURSE_TITLE };

const SAMPLE_READING = `# How students learn: a short primer

## Retrieval practice
Recalling information from memory strengthens it more than re-reading it. A short low-stakes quiz after a lesson is one of the most reliable ways to improve long-term retention. This is often called the testing effect.

## Spacing
Studying the same material in several short sessions spread over days beats one long session (cramming), even when the total time is the same. Forgetting a little between sessions makes the next retrieval more effortful, and that effort is what builds durable memory.

## Interleaving
Mixing different kinds of problems in one practice session (for example, alternating between three types of equations) helps students learn to choose the right method. Blocked practice, where every problem in a set is the same type, feels easier but transfers less well.

## Elaboration
Explaining why something is true and connecting it to what you already know (asking "how does this relate to…?") produces deeper understanding than memorising isolated facts.

## Feedback
Feedback is most useful when it is specific, arrives soon after the attempt, and tells the student what to do next. A score on its own says little about how to improve.

## Common misconceptions
- Highlighting and re-reading feel productive but do little for long-term learning on their own.
- "Learning styles" (matching teaching to a visual or auditory preference) are not supported by the evidence.
- Struggle during practice is not a sign that learning is failing; desirable difficulties often help.
`;

const SAMPLE_QUESTIONS: QuizQuestionInput[] = [
  {
    type: 'MULTIPLE_CHOICE',
    question: 'Which study strategy does the reading describe as one of the most reliable ways to improve long-term retention?',
    options: ['Re-reading notes', 'Highlighting key passages', 'Low-stakes retrieval practice', 'Studying in one long session'],
    correctAnswer: 'Low-stakes retrieval practice',
    points: 1,
    order: 0,
    conceptTags: ['retrieval practice'],
  },
  {
    type: 'TRUE_FALSE',
    question: 'Spreading study over several short sessions is more effective than one long session of the same total length.',
    options: ['True', 'False'],
    correctAnswer: 'True',
    points: 1,
    order: 1,
    conceptTags: ['spacing'],
  },
  {
    type: 'MULTIPLE_CHOICE',
    question: 'What is the main benefit of interleaving different problem types in one practice session?',
    options: [
      'It makes practice feel easier',
      'Students learn to choose the right method for each problem',
      'It reduces the total time spent studying',
      'It removes the need for feedback',
    ],
    correctAnswer: 'Students learn to choose the right method for each problem',
    points: 1,
    order: 2,
    conceptTags: ['interleaving'],
  },
  {
    type: 'TRUE_FALSE',
    question: 'According to the reading, matching teaching to a student’s preferred "learning style" is well supported by evidence.',
    options: ['True', 'False'],
    correctAnswer: 'False',
    points: 1,
    order: 3,
    conceptTags: ['misconceptions'],
  },
  {
    type: 'SHORT_ANSWER',
    question: 'Describe two features that make feedback useful to a student, and explain why a score alone is not enough.',
    correctAnswer:
      'Useful feedback is specific and arrives soon after the attempt, and it tells the student what to do next. A score alone says how well they did but not how to improve.',
    points: 3,
    order: 4,
    conceptTags: ['feedback'],
    rubric: [
      { id: 'specific-timely', description: 'Names two features from the reading (specific, timely, says what to do next)', weight: 0.6 },
      { id: 'score-limits', description: 'Explains that a score alone does not show how to improve', weight: 0.4 },
    ],
  },
];

export type SampleCourseResult = { courseId: string; created: boolean; materialAdded: boolean };

async function findSampleCourseId(workspaceId: string): Promise<string | null> {
  return withTenant(workspaceId, null, async (tx) => {
    const row = await tx.query.courses.findFirst({
      where: and(
        eq(courses.workspaceId, workspaceId),
        eq(courses.title, SAMPLE_COURSE_TITLE),
        activeOnly(courses.deletedAt),
      ),
      columns: { id: true },
    });
    return row?.id ?? null;
  });
}

/** Idempotent: returns the existing sample course if there is one. */
export async function createSampleCourse(
  user: UserData,
  workspaceId: string,
): Promise<SampleCourseResult> {
  if (!(await userCanCreateCoursesInWorkspace(user.id, workspaceId))) {
    throw ApiError.forbidden('You can’t create courses in this workspace');
  }
  const entitlement = await assertWorkspaceAllowsCourseCreate(workspaceId);
  if (!entitlement.ok) {
    throw entitlement.code === 'billing_required'
      ? ApiError.paymentRequired(entitlement.reason)
      : ApiError.forbidden(entitlement.reason);
  }

  const existing = await findSampleCourseId(workspaceId);
  if (existing) return { courseId: existing, created: false, materialAdded: false };

  const course = await createCourseDefiner({
    workspaceId,
    title: SAMPLE_COURSE_TITLE,
    description: 'A ready-made course to explore SOL. Delete it whenever you like.',
    createdByUserId: user.id,
    bindCreator: true,
  });
  if (course.offeringId) {
    await bindLeadInstructor({ tenantId: workspaceId, offeringId: course.offeringId, userId: user.id });
  }
  const section = await createSectionForCourse(user, { courseId: course.id, name: 'Sample section' });

  // Best-effort: uploads need S3. The course and quiz are still useful without it.
  let materialAdded = false;
  try {
    await addMaterialFromUpload(user, {
      courseId: course.id,
      title: 'How students learn (sample reading)',
      fileName: 'how-students-learn.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(SAMPLE_READING, 'utf8'),
    });
    materialAdded = true;
  } catch (err) {
    console.warn('[sample-course] reading not added', { err });
  }

  const now = new Date();
  const end = new Date(now.getTime() + 365 * 86_400_000);
  await createQuiz(user, {
    title: 'Sample quiz: How students learn',
    description: 'Five questions on the sample reading. Hidden from students until you release it.',
    sectionIds: [section.id],
    maxAttempts: 3,
    passingScore: 60,
    startDate: now.toISOString(),
    endDate: end.toISOString(),
    questions: SAMPLE_QUESTIONS,
    isActive: false,
  });

  return { courseId: course.id, created: true, materialAdded };
}
