import { describe, expect, it } from 'vitest';

import {
  attemptPassed,
  cleanQuestion,
  questionProblem,
  assertValidChapter,
  chapterCheckSettings,
  drawAdaptiveQuestions,
  questionKey,
  updateQuestionStats,
  type InteractiveChapterBody,
  type InteractiveChapterCheckQuestion,
} from '@/lib/lms/interactiveChapter';

function q(n: number, concept?: string): InteractiveChapterCheckQuestion {
  return {
    question: `Question ${n}?`,
    options: ['a', 'b', 'c', 'd'],
    correctAnswer: 'a',
    concept,
  };
}

const bank = Array.from({ length: 10 }, (_, i) => q(i + 1));
const fixed = () => 0.5;

describe('drawAdaptiveQuestions', () => {
  it('draws the requested count without duplicates', () => {
    const drawn = drawAdaptiveQuestions(bank, 5, {}, [], fixed);
    expect(drawn).toHaveLength(5);
    expect(new Set(drawn.map(questionKey)).size).toBe(5);
  });

  it('caps the draw at the bank size', () => {
    expect(drawAdaptiveQuestions(bank.slice(0, 3), 5)).toHaveLength(3);
  });

  it('always retests questions missed last time', () => {
    const stats = updateQuestionStats(
      {},
      [
        { key: questionKey(bank[8]), correct: false },
        { key: questionKey(bank[9]), correct: false },
        { key: questionKey(bank[0]), correct: true },
      ],
      1,
    );
    for (let i = 0; i < 20; i++) {
      const keys = drawAdaptiveQuestions(bank, 5, stats).map(questionKey);
      expect(keys).toContain(questionKey(bank[8]));
      expect(keys).toContain(questionKey(bank[9]));
    }
  });

  it('prefers unseen questions over mastered ones', () => {
    const mastered = bank.slice(0, 5).map((x) => ({ key: questionKey(x), correct: true }));
    const stats = updateQuestionStats({}, mastered, 1);
    const keys = drawAdaptiveQuestions(bank, 5, stats).map(questionKey);
    expect(keys.sort()).toEqual(bank.slice(5).map(questionKey).sort());
  });

  it('avoids repeating the previous draw when the bank allows', () => {
    const prev = bank.slice(0, 5).map(questionKey);
    const keys = drawAdaptiveQuestions(bank, 5, {}, prev).map(questionKey);
    expect(keys.some((k) => prev.includes(k))).toBe(false);
  });

  it('spreads the draw across concepts', () => {
    const conceptBank = [
      q(1, 'A'), q(2, 'A'), q(3, 'A'), q(4, 'B'), q(5, 'C'), q(6, 'A'),
    ];
    const drawn = drawAdaptiveQuestions(conceptBank, 3, {}, [], fixed);
    expect(new Set(drawn.map((x) => x.concept))).toEqual(new Set(['A', 'B', 'C']));
  });
});

describe('attempt scoring', () => {
  it('applies the pass threshold', () => {
    expect(attemptPassed(4, 5, 80)).toBe(true);
    expect(attemptPassed(3, 5, 80)).toBe(false);
    expect(attemptPassed(2, 2, 100)).toBe(true);
    expect(attemptPassed(0, 0, 80)).toBe(false);
  });

  it('keeps legacy defaults when no settings are given', () => {
    const chapter = { kind: 'interactive_chapter', learningObjectives: [], sections: [] } as InteractiveChapterBody;
    expect(chapterCheckSettings(chapter)).toEqual({ questionsPerAttempt: 2, passPercent: 100 });
  });

  it('requires a bank at least as large as the draw', () => {
    const chapter: InteractiveChapterBody = {
      kind: 'interactive_chapter',
      learningObjectives: ['x'],
      check: { questionsPerAttempt: 5 },
      sections: [{ id: 's1', title: 'S', markdown: 'text', checkBank: bank.slice(0, 4) }],
    };
    expect(() => assertValidChapter(chapter)).toThrow(/at least 5/);
  });
});

describe('question bank editor validation', () => {
  const ok = { question: 'Q?', options: ['a', 'b', ''], correctAnswer: 'a' };

  it('accepts a complete question and drops empty options', () => {
    expect(questionProblem(ok)).toBeNull();
    expect(cleanQuestion({ ...ok, explanation: '  ', concept: ' ROI ' })).toEqual({
      question: 'Q?',
      options: ['a', 'b'],
      correctAnswer: 'a',
      explanation: undefined,
      concept: 'ROI',
    });
  });

  it('flags incomplete questions', () => {
    expect(questionProblem({ ...ok, question: ' ' })).toMatch(/text/);
    expect(questionProblem({ ...ok, options: ['a', ''] })).toMatch(/2 options/);
    expect(questionProblem({ ...ok, options: ['a', 'A'] })).toMatch(/duplicate/);
    expect(questionProblem({ ...ok, correctAnswer: '' })).toMatch(/correct/);
    expect(questionProblem({ ...ok, correctAnswer: 'z' })).toMatch(/correct/);
  });
});

describe('ungraded checks and authored order', () => {
  it('treats passPercent 0 as ungraded: any submitted attempt passes', () => {
    const chapter = {
      kind: 'interactive_chapter',
      learningObjectives: [],
      sections: [],
      check: { passPercent: 0 },
    } as InteractiveChapterBody;
    expect(chapterCheckSettings(chapter).passPercent).toBe(0);
    expect(attemptPassed(0, 5, 0)).toBe(true);
    expect(attemptPassed(0, 0, 0)).toBe(false);
  });

  it('presents drawn questions in the bank order', () => {
    const drawn = drawAdaptiveQuestions(bank.slice(0, 5), 5, {}, [], Math.random);
    expect(drawn.map(questionKey)).toEqual(bank.slice(0, 5).map(questionKey));
  });
});
