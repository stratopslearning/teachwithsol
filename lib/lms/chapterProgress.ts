import { ApiError } from '@/lib/api/errors';
import {
  listChapterSectionProgressDefiner,
  setChapterCheckDrawDefiner,
  upsertChapterSectionProgressDefiner,
  upsertLessonProgressDefiner,
} from '@/lib/db/studentReadDefiners';
import {
  completeModuleItemDefiner,
  listCourseModulesDefiner,
  listModuleItemsDefiner,
} from '@/lib/db/lmsDefiners';
import { assertStudentCanAccessLesson } from '@/lib/learning/access';
import {
  attemptPassed,
  chapterCheckSettings,
  drawAdaptiveQuestions,
  isInteractiveChapterBody,
  questionKey,
  updateQuestionStats,
} from '@/lib/lms/interactiveChapter';

/** A drawn question as the student sees it — no answer or explanation. */
export type DrawnCheckQuestion = { question: string; options: string[] };

async function loadChapterSection(studentId: string, lessonId: string, sectionId: string) {
  const lesson = await assertStudentCanAccessLesson(studentId, lessonId);
  if (!isInteractiveChapterBody(lesson.chapter)) {
    throw ApiError.badRequest('This lesson is not an interactive chapter');
  }
  const section = lesson.chapter.sections.find((s) => s.id === sectionId);
  if (!section) throw ApiError.notFound('Section not found');
  const progress = (await listChapterSectionProgressDefiner(lessonId, studentId)).find(
    (p) => p.sectionId === sectionId,
  );
  return { lesson, chapter: lesson.chapter, section, progress };
}

/**
 * The questions for the student's current attempt. An ungraded draw is
 * returned again (reloading doesn't reroll); otherwise a new adaptive draw is
 * made from the student's history and recorded.
 */
export async function drawChapterSectionCheck(opts: {
  studentId: string;
  lessonId: string;
  sectionId: string;
}): Promise<{ questions: DrawnCheckQuestion[]; questionsPerAttempt: number; passPercent: number }> {
  const { chapter, section, progress } = await loadChapterSection(
    opts.studentId,
    opts.lessonId,
    opts.sectionId,
  );
  const settings = chapterCheckSettings(chapter);
  if (section.checkBank.length === 0) {
    return { questions: [], ...settings };
  }
  const bankByKey = new Map(section.checkBank.map((q) => [questionKey(q), q]));
  const want = Math.min(settings.questionsPerAttempt, section.checkBank.length);

  const pending = progress?.currentDraw ?? null;
  let drawn =
    pending && pending.length === want && pending.every((k) => bankByKey.has(k))
      ? pending.map((k) => bankByKey.get(k)!)
      : null;
  if (!drawn) {
    drawn = drawAdaptiveQuestions(
      section.checkBank,
      want,
      progress?.questionStats ?? {},
      progress?.previousDraw ?? [],
    );
    await setChapterCheckDrawDefiner({
      lessonId: opts.lessonId,
      studentId: opts.studentId,
      sectionId: opts.sectionId,
      draw: drawn.map(questionKey),
    });
  }
  return {
    questions: drawn.map((q) => ({ question: q.question, options: q.options })),
    ...settings,
  };
}

/**
 * Grade a practice section check against the student's current draw. Answers
 * are keyed by question text → selected option. Practice only — no gradebook
 * write. Completes the lesson + module item when all sections have passed.
 */
export async function submitChapterSectionCheck(opts: {
  studentId: string;
  lessonId: string;
  sectionId: string;
  /** question text → selected option */
  answers: Record<string, string>;
  moduleItemId?: string | null;
}) {
  const { lesson, chapter, section, progress: before } = await loadChapterSection(
    opts.studentId,
    opts.lessonId,
    opts.sectionId,
  );
  const settings = chapterCheckSettings(chapter);

  const draw = before?.currentDraw ?? null;
  if (!draw || draw.length === 0) {
    throw ApiError.conflict('This check has no open attempt — reload the page to get questions.');
  }
  const answers = new Map(
    Object.entries(opts.answers)
      .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
      .map(([k, v]) => [k.trim().toLowerCase(), v]),
  );
  if (draw.some((k) => !answers.has(k)) || answers.size !== draw.length) {
    throw ApiError.badRequest(
      `Answer all ${draw.length} questions in this attempt (reload if the questions changed).`,
    );
  }

  const bankByKey = new Map(section.checkBank.map((q) => [questionKey(q), q]));
  const results: Array<{
    question: string;
    correct: boolean;
    correctAnswer: string;
    explanation?: string;
  }> = [];
  for (const key of draw) {
    const match = bankByKey.get(key);
    if (!match) {
      throw ApiError.conflict('This check was edited — reload the page to get new questions.');
    }
    const selected = answers.get(key)!;
    results.push({
      question: match.question,
      correct: selected.trim().toLowerCase() === match.correctAnswer.trim().toLowerCase(),
      correctAnswer: match.correctAnswer,
      explanation: match.explanation,
    });
  }

  const correctCount = results.filter((r) => r.correct).length;
  const passed = attemptPassed(correctCount, results.length, settings.passPercent);
  const questionStats = updateQuestionStats(
    before?.questionStats ?? {},
    results.map((r, i) => ({ key: draw[i], correct: r.correct })),
    (before?.attempts ?? 0) + 1,
  );

  const progress = await upsertChapterSectionProgressDefiner({
    lessonId: opts.lessonId,
    studentId: opts.studentId,
    sectionId: opts.sectionId,
    passed,
    questionStats,
  });

  const completion = await recordChapterCompletion({
    studentId: opts.studentId,
    lessonId: opts.lessonId,
    courseId: lesson.courseId,
    sectionIds: chapter.sections.map((s) => s.id),
    justPassed: passed ? opts.sectionId : null,
    moduleItemId: opts.moduleItemId ?? null,
  });

  return {
    passed,
    correctCount,
    total: results.length,
    passPercent: settings.passPercent,
    results,
    progress: {
      sectionId: progress.sectionId,
      attempts: progress.attempts,
      passed: progress.passed,
    },
    ...completion,
  };
}

/**
 * Complete a reading-only section (one with no check questions). Like a
 * passed check, it counts toward finishing the chapter.
 */
export async function markChapterSectionRead(opts: {
  studentId: string;
  lessonId: string;
  sectionId: string;
  moduleItemId?: string | null;
}) {
  const { lesson, chapter, section } = await loadChapterSection(
    opts.studentId,
    opts.lessonId,
    opts.sectionId,
  );
  if (section.checkBank.length > 0) {
    throw ApiError.badRequest('This section has a knowledge check — answer it to complete the section');
  }
  const progress = await upsertChapterSectionProgressDefiner({
    lessonId: opts.lessonId,
    studentId: opts.studentId,
    sectionId: opts.sectionId,
    passed: true,
  });
  const completion = await recordChapterCompletion({
    studentId: opts.studentId,
    lessonId: opts.lessonId,
    courseId: lesson.courseId,
    sectionIds: chapter.sections.map((s) => s.id),
    justPassed: opts.sectionId,
    moduleItemId: opts.moduleItemId ?? null,
  });
  return {
    passed: true,
    progress: {
      sectionId: progress.sectionId,
      attempts: progress.attempts,
      passed: progress.passed,
    },
    ...completion,
  };
}

/** Lesson + module-item completion once every section is passed or read. */
async function recordChapterCompletion(opts: {
  studentId: string;
  lessonId: string;
  courseId: string;
  sectionIds: string[];
  justPassed: string | null;
  moduleItemId: string | null;
}) {
  const allProgress = await listChapterSectionProgressDefiner(
    opts.lessonId,
    opts.studentId,
  );
  const passedIds = new Set(
    allProgress.filter((p) => p.passed).map((p) => p.sectionId),
  );
  if (opts.justPassed) passedIds.add(opts.justPassed);
  const allSectionsDone = opts.sectionIds.every((id) => passedIds.has(id));

  if (allSectionsDone) {
    await upsertLessonProgressDefiner({
      lessonId: opts.lessonId,
      studentId: opts.studentId,
      status: 'COMPLETED',
    });
    const moduleItemId =
      opts.moduleItemId ?? (await findModuleItemIdForLesson(opts.courseId, opts.lessonId));
    if (moduleItemId) {
      try {
        await completeModuleItemDefiner({
          moduleItemId,
          studentId: opts.studentId,
        });
      } catch (err) {
        console.warn('[chapterProgress] module item complete skipped', err);
      }
    }
  } else {
    await upsertLessonProgressDefiner({
      lessonId: opts.lessonId,
      studentId: opts.studentId,
      status: 'STARTED',
    });
  }
  return {
    sectionsPassed: opts.sectionIds.filter((id) => passedIds.has(id)).length,
    sectionsTotal: opts.sectionIds.length,
    chapterComplete: allSectionsDone,
  };
}

async function findModuleItemIdForLesson(
  courseId: string,
  lessonId: string,
): Promise<string | null> {
  const modules = await listCourseModulesDefiner(courseId);
  for (const mod of modules) {
    const items = await listModuleItemsDefiner(mod.id);
    const hit = items.find((i) => i.lessonId === lessonId);
    if (hit) return hit.id;
  }
  return null;
}
