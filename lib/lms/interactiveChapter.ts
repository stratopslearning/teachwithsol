/**
 * Shah-style interactive chapter body stored on LESSON outline items
 * and on lessons.chapter (runtime).
 */

import type {
  InteractiveChapterBody,
  InteractiveChapterCheckQuestion,
} from '@/app/db/schema';

export type {
  InteractiveChapterAudio,
  InteractiveChapterAudioCue,
  InteractiveChapterBody,
  InteractiveChapterCheckQuestion,
  InteractiveChapterCheckSettings,
  InteractiveChapterImage,
  InteractiveChapterSection,
} from '@/app/db/schema';

export const CHAPTER_QUESTIONS_PER_ATTEMPT = 2;
/** Soft floor for publish; authoring build aims for ≥6 per section. */
export const CHAPTER_MIN_BANK_SIZE = 4;
export const CHAPTER_MAX_QUESTIONS_PER_ATTEMPT = 20;

/** Per-attempt settings with defaults applied (legacy chapters: 2 questions, all correct). */
export function chapterCheckSettings(chapter: InteractiveChapterBody): {
  questionsPerAttempt: number;
  passPercent: number;
} {
  const n = Math.round(chapter.check?.questionsPerAttempt ?? CHAPTER_QUESTIONS_PER_ATTEMPT);
  const p = Math.round(chapter.check?.passPercent ?? 100);
  return {
    questionsPerAttempt: Math.min(Math.max(n, 1), CHAPTER_MAX_QUESTIONS_PER_ATTEMPT),
    // 0 = ungraded: any submitted attempt completes the check.
    passPercent: Math.min(Math.max(p, 0), 100),
  };
}

/** Stable key for a bank question (answers and stats are keyed by question text). */
export function questionKey(q: { question: string }): string {
  return q.question.trim().toLowerCase();
}

/** Per-question history for one student in one chapter section. */
export type QuestionStat = {
  seen: number;
  correct: number;
  /** Result of the most recent answer. */
  lastCorrect: boolean;
  /** Attempt number (1-based) when last answered. */
  lastAttempt: number;
};
export type QuestionStats = Record<string, QuestionStat>;

/**
 * Lower = asked sooner. Missed last time first, then never seen, then
 * shaky (some misses), then mastered. Within a tier, least recently seen first.
 */
function needScore(stat: QuestionStat | undefined): number {
  if (!stat) return 1;
  if (!stat.lastCorrect) return 0;
  if (stat.correct < stat.seen) return 2;
  return 3;
}

/**
 * Pick `count` questions adapted to this student's history: retest misses,
 * cover unseen questions, spread across concepts, and avoid repeating the
 * previous draw when the bank allows. `random` is injectable for tests.
 */
export function drawAdaptiveQuestions(
  bank: InteractiveChapterCheckQuestion[],
  count: number,
  stats: QuestionStats = {},
  previousDraw: string[] = [],
  random: () => number = Math.random,
): InteractiveChapterCheckQuestion[] {
  const take = Math.min(count, bank.length);
  if (take <= 0) return [];
  const prev = new Set(previousDraw);
  // Only avoid the last draw if enough other questions remain.
  const avoidPrev = bank.filter((q) => !prev.has(questionKey(q))).length >= take;

  const ranked = bank
    .map((q) => {
      const stat = stats[questionKey(q)];
      const repeatPenalty =
        avoidPrev && prev.has(questionKey(q)) && stat?.lastCorrect !== false ? 10 : 0;
      return {
        q,
        tier: needScore(stat) + repeatPenalty,
        recency: stat?.lastAttempt ?? 0,
        jitter: random(),
      };
    })
    .sort((a, b) => a.tier - b.tier || a.recency - b.recency || a.jitter - b.jitter);

  // Greedy pass that prefers a concept not yet picked, within the best tier available.
  const picked: InteractiveChapterCheckQuestion[] = [];
  const usedConcepts = new Set<string>();
  const remaining = [...ranked];
  while (picked.length < take && remaining.length > 0) {
    const bestTier = remaining[0].tier;
    let idx = remaining.findIndex(
      (r) =>
        r.tier === bestTier &&
        (!r.q.concept || !usedConcepts.has(r.q.concept.trim().toLowerCase())),
    );
    if (idx < 0) idx = 0;
    const [chosen] = remaining.splice(idx, 1);
    picked.push(chosen.q);
    if (chosen.q.concept) usedConcepts.add(chosen.q.concept.trim().toLowerCase());
  }
  // Present in the author's order (the bank order), not the order of need.
  const order = new Map(bank.map((q, i) => [q, i]));
  picked.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return picked;
}

/** Fold one graded attempt into the stats. */
export function updateQuestionStats(
  stats: QuestionStats,
  results: Array<{ key: string; correct: boolean }>,
  attempt: number,
): QuestionStats {
  const next: QuestionStats = { ...stats };
  for (const r of results) {
    const s = next[r.key] ?? { seen: 0, correct: 0, lastCorrect: false, lastAttempt: 0 };
    next[r.key] = {
      seen: s.seen + 1,
      correct: s.correct + (r.correct ? 1 : 0),
      lastCorrect: r.correct,
      lastAttempt: attempt,
    };
  }
  return next;
}

/** Passed when correct/total meets the threshold. */
export function attemptPassed(correct: number, total: number, passPercent: number): boolean {
  if (total <= 0) return false;
  return correct * 100 >= passPercent * total;
}

export function isInteractiveChapterBody(
  value: unknown,
): value is InteractiveChapterBody {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    v.kind === 'interactive_chapter' &&
    Array.isArray(v.sections) &&
    v.sections.length > 0
  );
}

/**
 * True when a chapter has real reading + practice (not an empty ensure-lessons stub).
 * Structural `isInteractiveChapterBody` alone is too weak — hollow shells skip the build step.
 */
export function isInteractiveChapterReady(
  value: unknown,
): value is InteractiveChapterBody {
  if (!isInteractiveChapterBody(value)) return false;
  if ((value.learningObjectives?.length ?? 0) < 1) return false;
  try {
    assertValidChapter(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * The chapter as a student may see it: question banks removed (questions are
 * drawn and graded server-side), with the bank size kept for display.
 */
export function chapterForStudent(
  chapter: InteractiveChapterBody,
): InteractiveChapterBody & { sections: Array<{ checkCount: number }> } {
  return {
    ...chapter,
    sections: chapter.sections.map((s) => ({
      ...s,
      checkBank: [],
      checkCount: s.checkBank?.length ?? 0,
    })),
  };
}

/** Flatten chapter sections into markdown for legacy lesson readers / search. */
export function chapterToMarkdown(chapter: InteractiveChapterBody): string {
  const parts: string[] = [];
  if (chapter.subtitle?.trim()) {
    parts.push(`*${chapter.subtitle.trim()}*`);
  }
  if (chapter.learningObjectives?.length) {
    parts.push('## Learning objectives');
    parts.push(
      chapter.learningObjectives.map((o) => `- ${o}`).join('\n'),
    );
  }
  for (const section of chapter.sections) {
    parts.push(`## ${section.title}`);
    parts.push(section.markdown.trim());
  }
  if (chapter.wrapUpMarkdown?.trim()) {
    parts.push('## Wrap-up');
    parts.push(chapter.wrapUpMarkdown.trim());
  }
  if (chapter.capstoneMarkdown?.trim()) {
    parts.push('## Putting it together');
    parts.push(chapter.capstoneMarkdown.trim());
  }
  return parts.filter(Boolean).join('\n\n');
}

export function assertValidChapter(
  chapter: InteractiveChapterBody,
): void {
  if (!chapter.sections.length) {
    throw new Error('Interactive chapter needs at least one section');
  }
  const minBank = Math.max(
    CHAPTER_MIN_BANK_SIZE,
    chapterCheckSettings(chapter).questionsPerAttempt,
  );
  if (chapter.headerImage && (!chapter.headerImage.url?.trim() || !chapter.headerImage.alt?.trim())) {
    throw new Error('Header image needs a URL and alt text');
  }
  if (chapter.audio && !chapter.audio.url?.trim()) {
    throw new Error('Chapter audio needs a URL');
  }
  for (const section of chapter.sections) {
    if (!section.title?.trim()) {
      throw new Error('Each chapter section needs a title');
    }
    if (!section.markdown?.trim()) {
      throw new Error(`Section “${section.title}” needs reading content`);
    }
    if ((section.checkBank?.length ?? 0) < minBank) {
      throw new Error(
        `Section “${section.title}” needs at least ${minBank} check questions`,
      );
    }
    for (const q of section.checkBank) {
      if (!q.question?.trim() || !q.options || q.options.length < 2) {
        throw new Error(
          `Section “${section.title}” has an incomplete check question`,
        );
      }
      if (!q.options.includes(q.correctAnswer)) {
        throw new Error(
          `Section “${section.title}”: correctAnswer must match an option`,
        );
      }
    }
  }
}

/** Problems that block saving, or null when the question is complete. */
export function questionProblem(q: InteractiveChapterCheckQuestion): string | null {
  if (!q.question.trim()) return 'needs question text';
  const options = q.options.map((o) => o.trim()).filter(Boolean);
  if (options.length < 2) return 'needs at least 2 options';
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
    return 'has duplicate options';
  }
  if (!q.correctAnswer.trim() || !options.includes(q.correctAnswer.trim())) {
    return 'needs a correct answer';
  }
  return null;
}

/** Trim text and drop empty options before saving. */
export function cleanQuestion(q: InteractiveChapterCheckQuestion): InteractiveChapterCheckQuestion {
  return {
    question: q.question.trim(),
    options: q.options.map((o) => o.trim()).filter(Boolean),
    correctAnswer: q.correctAnswer.trim(),
    explanation: q.explanation?.trim() || undefined,
    concept: q.concept?.trim() || undefined,
  };
}
