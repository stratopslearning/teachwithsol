'use client';

import { apiFetch } from '@/lib/api/client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { Check, ChevronDown, ChevronRight } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { withBasePath } from '@/lib/basePath';
import {
  attemptPassed,
  chapterCheckSettings,
  drawAdaptiveQuestions,
  type InteractiveChapterBody,
} from '@/lib/lms/interactiveChapter';
import { cn } from '@/lib/utils';

/** A question as shown to the learner (students never receive the answer key). */
type DrawnQuestion = { question: string; options: string[] };

type SectionProgress = {
  sectionId: string;
  attempts: number;
  passed: boolean;
};

type CheckResult = {
  question: string;
  correct: boolean;
  correctAnswer: string;
  explanation?: string;
};

/** Course-media paths (`/api/...`) need the deploy's basePath; https URLs pass through. */
export function resolveMediaUrl(url: string): string {
  return url.startsWith('/api/') ? withBasePath(url) : url;
}

function Markdown({ children }: { children: string }) {
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none prose-headings:font-semibold prose-p:leading-relaxed prose-li:my-0.5 prose-table:text-sm">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // `![alt](url "caption")` renders as a captioned figure.
          img: ({ src, alt, title }) =>
            typeof src === 'string' && src ? (
              <span className="not-prose my-6 block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolveMediaUrl(src)}
                  alt={alt ?? ''}
                  loading="lazy"
                  className="mx-auto max-h-[32rem] w-auto max-w-full rounded-lg border border-rule/50"
                />
                {title ? (
                  <span className="mt-2 block text-center text-xs text-ink-muted">
                    {title}
                  </span>
                ) : null}
              </span>
            ) : null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

export function InteractiveChapterPlayer({
  lessonId,
  title,
  courseTitle,
  chapter: chapterProp,
  initialProgress,
  moduleItemId,
  preview = false,
}: {
  lessonId: string;
  title: string;
  courseTitle?: string;
  chapter: InteractiveChapterBody;
  initialProgress: SectionProgress[];
  moduleItemId?: string | null;
  /** Faculty / student-view preview — no API writes. */
  preview?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const chapter = chapterProp;
  const settings = useMemo(() => chapterCheckSettings(chapter), [chapter]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [progress, setProgress] = useState<SectionProgress[]>(initialProgress);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [attemptQs, setAttemptQs] = useState<DrawnQuestion[] | null>(null);
  const [score, setScore] = useState<{ correct: number; total: number } | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const section = chapter.sections[activeIdx];
  /** Students get bank-less sections with checkCount; preview has the full bank. */
  const bankSize = (s: (typeof chapter.sections)[number] | undefined) =>
    s ? ((s as { checkCount?: number }).checkCount ?? s.checkBank.length) : 0;
  const readingOnly = bankSize(section) === 0;
  const hasAnyCheck = chapter.sections.some((s) => bankSize(s) > 0);
  const [marking, setMarking] = useState(false);
  const passedCount = progress.filter((p) => p.passed).length;
  const sectionProg = progress.find((p) => p.sectionId === section?.id);
  const displayAttempt = Math.max(
    1,
    (sectionProg?.attempts ?? 0) + (results ? 0 : 1),
  );
  const progressPct = chapter.sections.length
    ? Math.round((passedCount / chapter.sections.length) * 100)
    : 0;

  /** Preview draws locally from the full bank; students get a server-side adaptive draw. */
  async function loadAttempt(sectionId: string) {
    setAttemptQs(null);
    setAnswers({});
    setResults(null);
    setScore(null);
    setFeedback(null);
    setError(null);
    if (preview) {
      const s = chapter.sections.find((x) => x.id === sectionId);
      setAttemptQs(
        drawAdaptiveQuestions(s?.checkBank ?? [], settings.questionsPerAttempt),
      );
      return;
    }
    try {
      const res = await apiFetch(
        `/api/student/lessons/${lessonId}/chapter-check?sectionId=${encodeURIComponent(sectionId)}`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not load the knowledge check');
        return;
      }
      setAttemptQs(data.questions as DrawnQuestion[]);
    } catch {
      setError('Could not load the knowledge check');
    }
  }

  useEffect(() => {
    if (!section || readingOnly) return;
    void loadAttempt(section.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section?.id]);

  function goToSection(idx: number) {
    setActiveIdx(idx);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function markRead() {
    if (!section) return;
    setError(null);
    const done = () =>
      setProgress((prev) => [
        ...prev.filter((p) => p.sectionId !== section.id),
        { sectionId: section.id, attempts: sectionProg?.attempts ?? 0, passed: true },
      ]);
    if (preview) {
      done();
      return;
    }
    setMarking(true);
    try {
      const res = await apiFetch(`/api/student/lessons/${lessonId}/chapter-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sectionId: section.id,
          markRead: true,
          moduleItemId: moduleItemId ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not save');
        return;
      }
      done();
      startTransition(() => router.refresh());
    } catch {
      setError('Could not save');
    } finally {
      setMarking(false);
    }
  }

  async function submitCheck() {
    if (!section || !attemptQs) return;
    const payload: Record<string, string> = {};
    for (const q of attemptQs) {
      const a = answers[q.question];
      if (!a) {
        setError('Choose an answer for every question.');
        return;
      }
      payload[q.question] = a;
    }

    if (preview) {
      const bank = new Map(
        section.checkBank.map((q) => [q.question, q] as const),
      );
      const localResults = attemptQs.map((q) => {
        const key = bank.get(q.question);
        const selected = payload[q.question] ?? '';
        const correct =
          selected.trim().toLowerCase() ===
          (key?.correctAnswer ?? '').trim().toLowerCase();
        return {
          question: q.question,
          correct,
          correctAnswer: key?.correctAnswer ?? '',
          explanation: key?.explanation,
        };
      });
      const correctCount = localResults.filter((r) => r.correct).length;
      const passed = attemptPassed(
        correctCount,
        localResults.length,
        settings.passPercent,
      );
      setResults(localResults);
      setScore({ correct: correctCount, total: localResults.length });
      setFeedback(
        passed
          ? 'Nice work — section check passed (preview).'
          : 'Not quite — review the feedback and try again.',
      );
      if (passed) {
        setProgress((prev) => {
          const others = prev.filter((p) => p.sectionId !== section.id);
          const existing = prev.find((p) => p.sectionId === section.id);
          return [
            ...others,
            {
              sectionId: section.id,
              attempts: (existing?.attempts ?? 0) + 1,
              passed: true,
            },
          ];
        });
      }
      return;
    }

    setError(null);
    try {
      const res = await apiFetch(`/api/student/lessons/${lessonId}/chapter-check`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sectionId: section.id,
            answers: payload,
            moduleItemId: moduleItemId ?? null,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not check answers');
        return;
      }
      setResults(data.results as CheckResult[]);
      if (typeof data.correctCount === 'number') {
        setScore({ correct: data.correctCount, total: data.total });
      }
      setFeedback(
        data.passed
          ? data.chapterComplete
            ? 'Chapter complete — all section checks submitted.'
            : 'Section check passed. You can move on.'
          : 'Not quite — review the feedback and try a new attempt.',
      );
      setProgress((prev) => {
        const others = prev.filter((p) => p.sectionId !== section.id);
        return [
          ...others,
          {
            sectionId: section.id,
            attempts: data.progress?.attempts ?? (sectionProg?.attempts ?? 0) + 1,
            passed: Boolean(data.progress?.passed || data.passed),
          },
        ];
      });
      startTransition(() => router.refresh());
    } catch {
      setError('Could not check answers');
    }
  }

  function tryAgain() {
    if (!section) return;
    void loadAttempt(section.id);
  }

  if (!section) {
    return (
      <p className="text-sm text-ink-muted">This chapter has no sections yet.</p>
    );
  }

  const drawn = attemptQs ?? [];

  return (
    <div className="space-y-8">
      <header className="space-y-4">
        {chapter.headerImage?.url ? (
          <figure className="overflow-hidden rounded-xl border border-rule/50 bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolveMediaUrl(chapter.headerImage.url)}
              alt={chapter.headerImage.alt}
              className="aspect-[3/1] w-full object-cover"
            />
            {chapter.headerImage.caption ? (
              <figcaption className="px-4 py-2 text-xs text-ink-muted">
                {chapter.headerImage.caption}
              </figcaption>
            ) : null}
          </figure>
        ) : null}
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            {courseTitle
              ? `${courseTitle} · Interactive chapter`
              : 'Interactive chapter'}
          </p>
          <h1 className="mt-2 font-display text-3xl leading-tight text-ink sm:text-4xl">
            {title}
          </h1>
          {chapter.subtitle ? (
            <p className="mt-2 max-w-3xl text-base text-ink-muted">
              {chapter.subtitle}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span>
            {passedCount} of {chapter.sections.length}{' '}
            {hasAnyCheck ? 'sections done' : 'read'}
          </span>
          {hasAnyCheck ? (
            <>
              <span aria-hidden>·</span>
              <span>Practice only · not graded</span>
              <span aria-hidden>·</span>
              <span>
                {settings.questionsPerAttempt} questions per attempt
                {settings.passPercent < 100
                  ? ` · pass at ${settings.passPercent}%`
                  : ''}
              </span>
            </>
          ) : null}
        </div>

        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Chapter check progress"
        >
          <div
            className="h-full rounded-full bg-brand/70 transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {chapter.audio?.url ? (
          <section
            aria-label="Listen to this chapter"
            className="space-y-2 rounded-lg border border-rule/60 bg-surface/40 px-4 py-3"
          >
            <p className="text-sm font-medium text-ink">
              {chapter.audio.title || 'Listen to this chapter'}
            </p>
            <audio
              controls
              preload="metadata"
              src={resolveMediaUrl(chapter.audio.url)}
              className="w-full"
            >
              Your browser can’t play this audio.
            </audio>
            {chapter.audio.transcriptMarkdown ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-ink-muted hover:text-ink">
                  Transcript
                </summary>
                <div className="mt-2">
                  <Markdown>{chapter.audio.transcriptMarkdown}</Markdown>
                </div>
              </details>
            ) : null}
          </section>
        ) : null}

        {chapter.learningObjectives?.length ? (
          <details className="group rounded-lg border border-rule/60 bg-surface/40 px-4 py-3">
            <summary className="cursor-pointer list-none text-sm font-medium text-ink marker:content-none [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                Learning objectives
              </span>
            </summary>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-muted">
              {chapter.learningObjectives.map((o) => (
                <li key={o} className="text-ink">
                  {o}
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        {preview ? (
          <p className="text-xs text-ink-muted">
            Preview mode — checks are not saved.
          </p>
        ) : null}
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:items-start">
        <nav
          className="lg:sticky lg:top-20 lg:self-start"
          aria-label="Explore the chapter"
        >
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-ink-faint">
            Sections
          </p>
          <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {chapter.sections.map((s, i) => {
              const done = progress.some(
                (p) => p.sectionId === s.id && p.passed,
              );
              return (
                <li key={s.id} className="shrink-0 lg:w-full">
                  <button
                    type="button"
                    onClick={() => goToSection(i)}
                    className={cn(
                      'flex max-w-[14rem] items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors lg:max-w-none lg:w-full',
                      i === activeIdx
                        ? 'bg-surface text-ink ring-1 ring-rule'
                        : 'text-ink-muted hover:bg-surface/70 hover:text-ink',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs',
                        done
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : i === activeIdx
                            ? 'bg-brand/15 text-ink'
                            : 'bg-muted text-ink-faint',
                      )}
                    >
                      {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="min-w-0 space-y-8">
          <article className="space-y-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                Section {activeIdx + 1} of {chapter.sections.length}
              </p>
              <h2 className="mt-1 font-display text-2xl text-ink">
                {section.title}
              </h2>
            </div>

            {section.subsections && section.subsections.length > 0 ? (
              <div>
                <button
                  type="button"
                  className="flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
                  onClick={() => setOutlineOpen((o) => !o)}
                >
                  {outlineOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  In this section
                </button>
                {outlineOpen ? (
                  <ul className="mt-2 space-y-1 border-l border-rule/60 pl-3 text-sm text-ink-muted">
                    {section.subsections.map((sub) => (
                      <li key={sub.id}>
                        <a
                          href={`#${sub.id}`}
                          className="hover:text-ink hover:underline"
                        >
                          {sub.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <Markdown>{section.markdown}</Markdown>

            {readingOnly ? null : (
              <p>
                <a
                  href="#knowledge-check"
                  className="text-sm font-medium text-brand hover:underline"
                >
                  Go to knowledge check ↓
                </a>
              </p>
            )}
          </article>

          {readingOnly ? (
            <section
              id="knowledge-check"
              className="scroll-mt-24 space-y-3 border-t border-rule/70 pt-8"
            >
              {sectionProg?.passed ? (
                <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400" role="status">
                  <Check className="h-4 w-4" />
                  Marked as read
                </p>
              ) : (
                <>
                  <p className="text-sm text-ink-muted">
                    Finished reading? Mark it as read to complete this section.
                  </p>
                  <Button size="sm" disabled={pending || marking} onClick={() => void markRead()}>
                    {marking ? 'Saving…' : 'Mark as read'}
                  </Button>
                </>
              )}
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </section>
          ) : (
          <section
            id="knowledge-check"
            className="scroll-mt-24 space-y-4 border-t border-rule/70 pt-8"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-xl text-ink">
                Check your understanding
              </h3>
              <span className="text-xs text-ink-muted">
                Attempt {displayAttempt} · practice
              </span>
            </div>
            <p className="text-sm text-ink-muted">
              Choose one answer for each question
              {settings.passPercent < 100
                ? ` — get ${Math.ceil((settings.passPercent / 100) * (drawn.length || settings.questionsPerAttempt))} of ${drawn.length || settings.questionsPerAttempt} right to pass`
                : ''}
              . Each new attempt focuses on what you missed. This does not count
              toward your grade.
            </p>
            {!attemptQs && !error ? (
              <p className="text-sm text-ink-muted">Loading questions…</p>
            ) : null}

            <ul className="space-y-6">
              {drawn.map((q, qi) => {
                const result = results?.find((r) => r.question === q.question);
                return (
                  <li key={`${q.question}-${qi}`}>
                    <fieldset disabled={Boolean(results) || pending}>
                      <legend className="text-sm font-medium text-ink">
                        {qi + 1}. {q.question}
                      </legend>
                      <div className="mt-3 space-y-2">
                        {q.options.map((opt) => (
                          <label
                            key={opt}
                            className={cn(
                              'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors',
                              answers[q.question] === opt
                                ? 'border-brand/50 bg-brand/5'
                                : 'border-rule/50 hover:border-rule hover:bg-muted/30',
                            )}
                          >
                            <input
                              type="radio"
                              className="mt-1"
                              name={`q-${qi}`}
                              checked={answers[q.question] === opt}
                              onChange={() =>
                                setAnswers((a) => ({
                                  ...a,
                                  [q.question]: opt,
                                }))
                              }
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                      {result ? (
                        <p
                          className={cn(
                            'mt-2 text-sm',
                            result.correct
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-destructive',
                          )}
                          role="status"
                        >
                          {result.correct
                            ? 'Correct'
                            : `Correct answer: ${result.correctAnswer}`}
                          {result.explanation
                            ? ` — ${result.explanation}`
                            : null}
                        </p>
                      ) : null}
                    </fieldset>
                  </li>
                );
              })}
            </ul>

            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            {feedback ? (
              <p className="text-sm text-ink" role="status">
                {score ? `${score.correct} of ${score.total} correct. ` : ''}
                {feedback}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2 pt-1">
              {!results ? (
                <Button
                  size="sm"
                  disabled={pending || !attemptQs || attemptQs.length === 0}
                  onClick={() => void submitCheck()}
                >
                  Check answers
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={tryAgain}>
                  Try again
                </Button>
              )}
            </div>
          </section>
          )}

          {activeIdx === chapter.sections.length - 1 &&
          (chapter.wrapUpMarkdown || chapter.capstoneMarkdown) ? (
            <div className="space-y-6 border-t border-rule/70 pt-8">
              {chapter.wrapUpMarkdown ? (
                <article className="space-y-3">
                  <h3 className="font-display text-xl text-ink">
                    Chapter wrap-up
                  </h3>
                  <Markdown>{chapter.wrapUpMarkdown}</Markdown>
                </article>
              ) : null}
              {chapter.capstoneMarkdown ? (
                <article className="space-y-3">
                  <h3 className="font-display text-xl text-ink">
                    Putting it together
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Practice synthesis — not submitted for a grade
                  </p>
                  <Markdown>{chapter.capstoneMarkdown}</Markdown>
                </article>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap justify-between gap-2 border-t border-rule/50 pt-6">
            <Button
              variant="outline"
              size="sm"
              disabled={activeIdx === 0}
              onClick={() => goToSection(activeIdx - 1)}
            >
              ← Previous
            </Button>
            {activeIdx < chapter.sections.length - 1 ? (
              <Button
                size="sm"
                onClick={() => goToSection(activeIdx + 1)}
              >
                Next section →
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Back to top ↑
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
