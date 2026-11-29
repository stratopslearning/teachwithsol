import { and, eq, inArray } from 'drizzle-orm';

import { withTenant } from '@/lib/db/tenantContext';
import {
  courseMaterials,
  courses,
  quizSections,
  quizzes,
  sections,
  studentSections,
} from '@/app/db/schema';
import { activeOnly } from '@/lib/db/filters';
import { SAMPLE_COURSE_TITLE } from '@/lib/onboarding/sampleCourseTitle';

export type TeacherHomeChecklistStepId = 'course' | 'materials' | 'quiz' | 'students';

export type TeacherHomeChecklistStep = {
  id: TeacherHomeChecklistStepId;
  label: string;
  /** One line under the label for the next step to do. */
  hint: string;
  href: string;
  done: boolean;
};

export type TeacherHomeProgress = {
  /** Oldest live course, so step links land inside it. */
  firstCourseId: string | null;
  hasMaterials: boolean;
  /** A quiz that is active and assigned to a section. */
  hasAssignedQuiz: boolean;
  /** At least one student has joined a section (not just "a code exists"). */
  hasStudent: boolean;
};

/** Steps from real progress. Pure, so it is easy to test. */
export function buildTeacherHomeChecklist(p: TeacherHomeProgress): TeacherHomeChecklistStep[] {
  const c = p.firstCourseId;
  return [
    {
      id: 'course',
      label: 'Create your course',
      hint: 'A title is enough. SOL adds a first section for you.',
      href: c ? `/dashboard/professor/courses/${c}` : '/dashboard/professor/courses',
      done: Boolean(c),
    },
    {
      id: 'materials',
      label: 'Add course materials',
      hint: 'Slides, readings or last term’s notes. Everything SOL writes is grounded in them.',
      href: c ? `/dashboard/professor/materials/${c}` : '/dashboard/professor/materials',
      done: p.hasMaterials,
    },
    {
      id: 'quiz',
      label: 'Let SOL draft your first quiz',
      hint: 'Ask in Authoring, e.g. “a 10-question quiz on week 1”. Review it, then publish.',
      href: c ? `/dashboard/professor/authoring/${c}` : '/dashboard/professor/authoring',
      done: p.hasAssignedQuiz,
    },
    {
      id: 'students',
      label: 'Invite your students',
      hint: 'Share the join code or email invites from the course’s Sections tab.',
      href: c ? `/dashboard/professor/courses/${c}` : '/dashboard/professor/courses',
      done: p.hasStudent,
    },
  ];
}

export async function getTeacherHomeChecklistSteps(
  workspaceId: string,
): Promise<TeacherHomeChecklistStep[]> {
  // FORCE RLS: everything here belongs to one workspace, so read under it.
  const progress = await withTenant(workspaceId, null, async (tx): Promise<TeacherHomeProgress> => {
    const allCourses = await tx.query.courses.findMany({
      where: and(eq(courses.workspaceId, workspaceId), activeOnly(courses.deletedAt)),
      columns: { id: true, createdAt: true, title: true },
    });
    // The sample course is for exploring; it doesn't count as "your course".
    const courseRows = allCourses
      .filter((c) => c.title !== SAMPLE_COURSE_TITLE)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const courseIds = courseRows.map((c) => c.id);
    const empty = { firstCourseId: null, hasMaterials: false, hasAssignedQuiz: false, hasStudent: false };
    if (courseIds.length === 0) return empty;

    const [materialRows, sectionRows] = await Promise.all([
      tx.query.courseMaterials.findMany({
        where: inArray(courseMaterials.courseId, courseIds),
        columns: { id: true },
        limit: 1,
      }),
      tx.query.sections.findMany({
        where: and(inArray(sections.courseId, courseIds), activeOnly(sections.deletedAt)),
        columns: { id: true },
      }),
    ]);
    const sectionIds = sectionRows.map((s) => s.id);

    let hasAssignedQuiz = false;
    let hasStudent = false;
    if (sectionIds.length > 0) {
      const [links, students] = await Promise.all([
        tx.query.quizSections.findMany({
          where: inArray(quizSections.sectionId, sectionIds),
          columns: { quizId: true },
        }),
        tx.query.studentSections.findMany({
          where: inArray(studentSections.sectionId, sectionIds),
          columns: { id: true },
          limit: 1,
        }),
      ]);
      hasStudent = students.length > 0;
      const quizIds = [...new Set(links.map((l) => l.quizId))];
      if (quizIds.length > 0) {
        const active = await tx.query.quizzes.findMany({
          where: and(inArray(quizzes.id, quizIds), eq(quizzes.isActive, true), activeOnly(quizzes.deletedAt)),
          columns: { id: true },
          limit: 1,
        });
        hasAssignedQuiz = active.length > 0;
      }
    }

    return {
      firstCourseId: courseRows[0]!.id,
      hasMaterials: materialRows.length > 0,
      hasAssignedQuiz,
      hasStudent,
    };
  });
  return buildTeacherHomeChecklist(progress);
}
