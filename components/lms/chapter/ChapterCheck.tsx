'use client';

import { useState } from 'react';

import { Check, CheckCircle2, Loader2, RotateCcw, X } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { parseOptionLetter } from '@/lib/lms/chapterContent';
import { cn } from '@/lib/utils';

export type DrawnQuestion = { question: string; options: string[] };
export type CheckResult = {
  question: string;
  correct: boolean;
  correctAnswer: string;
  explanation?: string;
};

type Props = {
  readingOnly: boolean;
  /** Student already passed (or read) this section. */
  done: boolean;
  questionsPerAttempt: number;
  passPercent: number;
  questions: DrawnQuestion[] | null;
  answers: Record<string, string>;
  onAnswer: (question: string, option: string) => void;
  results: CheckResult[] | null;
  score: { correct: number; total: number } | null;
  /** Whether the graded attempt passed. */
  attemptPassed: boolean | null;
  error: string | null;
  busy: boolean;
  onSubmit: () => void;
  onRetry: () => void;
  onMarkRead: () => void;
  preview: boolean;
};

export function ChapterCheck(p: Props) {
  const [practicing, setPracticing] = useState(false);

  if (p.readingOnly) {
    return (
      <div className="rounded-2xl border border-rule/60 bg-surface px-5 py-6 sm:px-6">
        {p.done ? (
          <p className="flex items-center gap-2 text-sm font-medium text-success" role="status">
            <CheckCircle2 className="h-5 w-5" />
            Marked as read
          </p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-display text-xl text-ink">Finished reading?</p>
              <p className="mt-1 text-sm text-ink-muted">Mark it as read to complete this part.</p>
            </div>
            <Button onClick={p.onMarkRead} disabled={p.busy}>
              {p.busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
              Mark as read
            </Button>
          </div>
        )}
        {p.error ? <p className="mt-3 text-sm text-destructive" role="alert">{p.error}</p> : null}
      </div>
    );
  }

  /** passPercent 0: practice only, any submitted attempt completes the check. */
  const ungraded = p.passPercent === 0;
  const need = Math.ceil((p.passPercent / 100) * (p.questions?.length || p.questionsPerAttempt));
  const total = p.questions?.length || p.questionsPerAttempt;
  const answered = p.questions?.filter((q) => p.answers[q.question]).length ?? 0;
  const showPassedCard = p.done && !p.results && !practicing;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h2 className="font-display text-[1.65rem] leading-tight text-ink sm:text-3xl">
          Check your understanding
        </h2>
        <p className="text-sm text-ink-muted">
          {ungraded
            ? `${total} questions · practice only, not graded`
            : `${total} questions · get ${need} right to pass · practice only, not graded`}
        </p>
      </header>

      {showPassedCard ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-success/30 bg-success-soft/40 px-5 py-5">
          <p className="flex items-center gap-2 text-sm font-medium text-ink">
            <CheckCircle2 className="h-5 w-5 text-success" />
            {ungraded ? 'You’ve completed this check.' : 'You passed this check.'}
          </p>
          <Button variant="outline" size="sm" onClick={() => setPracticing(true)}>
            Practice again
          </Button>
        </div>
      ) : (
        <>
          {p.results && p.score ? (
            <div
              className={cn(
                'flex flex-wrap items-center gap-4 rounded-2xl border px-5 py-4',
                p.attemptPassed
                  ? 'border-success/30 bg-success-soft/40'
                  : 'border-rule/60 bg-surface-sunken/50',
              )}
              role="status"
            >
              <p className="font-display text-3xl tabular-nums text-ink">
                {p.score.correct}
                <span className="text-ink-faint">/{p.score.total}</span>
              </p>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">
                  {ungraded
                    ? 'Done — check your answers against the explanations below.'
                    : p.attemptPassed
                      ? 'Passed — nicely done.'
                      : `Not yet — you need ${need} correct.`}
                </p>
                <p className="text-sm text-ink-muted">
                  {ungraded
                    ? 'Practice again any time — it isn’t graded.'
                    : p.attemptPassed
                      ? 'Review the explanations below, or move on.'
                      : 'Read the explanations, then try again.'}
                </p>
              </div>
              <Button
                variant={p.attemptPassed ? 'outline' : 'default'}
                size="sm"
                onClick={() => {
                  setPracticing(true);
                  p.onRetry();
                }}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                {p.attemptPassed ? 'Practice again' : 'Try again'}
              </Button>
            </div>
          ) : null}

          {!p.questions && !p.error ? (
            <p className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading questions…
            </p>
          ) : null}

          <ol className="space-y-5">
            {(p.questions ?? []).map((q, qi) => {
              const result = p.results?.find((r) => r.question === q.question);
              const chosen = p.answers[q.question];
              return (
                <li key={`${q.question}-${qi}`} className="rounded-2xl border border-rule/60 bg-surface px-4 py-5 sm:px-6">
                  <fieldset disabled={Boolean(p.results) || p.busy}>
                    <legend className="mb-4 flex gap-3 text-[0.98rem] font-medium leading-relaxed text-ink">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs text-ink-muted">
                        {qi + 1}
                      </span>
                      <span>{q.question}</span>
                    </legend>
                    <div className="space-y-2">
                      {q.options.map((opt, oi) => {
                        const { letter, text } = parseOptionLetter(opt, oi);
                        const isChosen = chosen === opt;
                        const isCorrect = result && opt === result.correctAnswer;
                        const isWrongChoice = result && isChosen && !result.correct;
                        return (
                          <label
                            key={opt}
                            className={cn(
                              'flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 text-sm leading-relaxed transition-colors',
                              !result && isChosen && 'border-brand/60 bg-brand/[0.07]',
                              !result && !isChosen && 'border-rule/50 hover:border-rule hover:bg-surface-sunken/50',
                              isCorrect && 'border-success/50 bg-success-soft/50',
                              isWrongChoice && 'border-destructive/50 bg-destructive/[0.06]',
                              result && !isCorrect && !isWrongChoice && 'border-rule/40 opacity-70',
                              result && 'cursor-default',
                            )}
                          >
                            <input
                              type="radio"
                              className="sr-only"
                              name={`q-${qi}`}
                              checked={isChosen}
                              onChange={() => p.onAnswer(q.question, opt)}
                            />
                            <span
                              className={cn(
                                'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs',
                                isCorrect
                                  ? 'border-success bg-success text-white'
                                  : isWrongChoice
                                    ? 'border-destructive bg-destructive text-white'
                                    : isChosen
                                      ? 'border-brand bg-brand text-brand-foreground'
                                      : 'border-rule text-ink-muted',
                              )}
                              aria-hidden
                            >
                              {isCorrect ? <Check className="h-3.5 w-3.5" /> : isWrongChoice ? <X className="h-3.5 w-3.5" /> : letter}
                            </span>
                            <span className="text-ink">{text}</span>
                          </label>
                        );
                      })}
                    </div>
                    {result?.explanation ? (
                      <div
                        className={cn(
                          'mt-4 rounded-xl border-l-2 bg-surface-sunken/50 px-4 py-3 text-sm leading-relaxed text-ink',
                          result.correct ? 'border-success' : 'border-destructive',
                        )}
                      >
                        <p className="mb-1 text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
                          {result.correct ? 'Correct' : 'Explanation'}
                        </p>
                        {result.explanation}
                      </div>
                    ) : null}
                  </fieldset>
                </li>
              );
            })}
          </ol>

          {p.error ? <p className="text-sm text-destructive" role="alert">{p.error}</p> : null}

          {!p.results && p.questions && p.questions.length > 0 ? (
            <div className="sticky bottom-4 z-30 flex items-center justify-between gap-4 rounded-2xl border border-rule/70 bg-surface/95 px-4 py-3 shadow-md backdrop-blur">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink">
                  {answered} of {p.questions.length} answered
                </p>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-brand transition-[width] duration-300"
                    style={{ width: `${(answered / p.questions.length) * 100}%` }}
                  />
                </div>
              </div>
              <Button onClick={p.onSubmit} disabled={p.busy || answered < p.questions.length}>
                {p.busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Check answers
              </Button>
            </div>
          ) : null}
          {p.preview ? <p className="text-xs text-ink-faint">Preview — answers aren’t saved.</p> : null}
        </>
      )}
    </div>
  );
}
