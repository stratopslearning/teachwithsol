'use client';

import { apiFetch } from '@/lib/api/client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { CheckCircle2, Clock, ChevronRight } from '@/components/icons';
import { ChapterAudio } from '@/components/lms/chapter/ChapterAudio';
import {
  ChapterCheck,
  type CheckResult,
  type DrawnQuestion,
} from '@/components/lms/chapter/ChapterCheck';
import { ChapterMarkdown, resolveMediaUrl } from '@/components/lms/chapter/ChapterMarkdown';
import { ChapterReading } from '@/components/lms/chapter/ChapterReading';
import {
  chapterTitleParts,
  formatClock,
  readingMinutes,
  splitReading,
} from '@/lib/lms/chapterContent';
import {
  attemptPassed,
  chapterCheckSettings,
  drawAdaptiveQuestions,
  type InteractiveChapterBody,
} from '@/lib/lms/interactiveChapter';
import { cn } from '@/lib/utils';

export { resolveMediaUrl };

type SectionProgress = {
  sectionId: string;
  attempts: number;
  passed: boolean;
};

const CHECK_ANCHOR = 'knowledge-check';

/** Highlight the table-of-contents entry for the block currently on screen. */
function useScrollSpy(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || ids.length === 0) return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const first = ids.find((id) => seen.get(id));
        if (first) setActive(first);
      },
      { rootMargin: '-15% 0px -70% 0px' },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return active;
}

export function InteractiveChapterPlayer({
  lessonId,
  title,
  courseTitle,
  chapter,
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
  const settings = useMemo(() => chapterCheckSettings(chapter), [chapter]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [progress, setProgress] = useState<SectionProgress[]>(initialProgress);
  const [attemptQs, setAttemptQs] = useState<DrawnQuestion[] | null>(null);
  const [score, setScore] = useState<{ correct: number; total: number } | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const [lastPassed, setLastPassed] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const section = chapter.sections[activeIdx];
  /** Students get bank-less sections with checkCount; preview has the full bank. */
  const bankSize = (s: (typeof chapter.sections)[number] | undefined) =>
    s ? ((s as { checkCount?: number }).checkCount ?? s.checkBank.length) : 0;
  const readingOnly = bankSize(section) === 0;
  const hasAnyCheck = chapter.sections.some((s) => bankSize(s) > 0);
  const multiSection = chapter.sections.length > 1;
  const passedIds = new Set(progress.filter((p) => p.passed).map((p) => p.sectionId));
  const sectionDone = section ? passedIds.has(section.id) : false;
  const chapterComplete = chapter.sections.every((s) => passedIds.has(s.id));

  const { eyebrow, title: displayTitle } = chapterTitleParts(title);
  const blocks = useMemo(
    () => (section ? splitReading(section.markdown, multiSection ? `${section.id}-` : '') : []),
    [section, multiSection],
  );
  const toc = blocks.filter((b) => b.id && b.heading) as Array<{ id: string; heading: string }>;
  const tocIds = useMemo(() => [...toc.map((b) => b.id), CHECK_ANCHOR], [toc]);
  const activeToc = useScrollSpy(tocIds);
  const minutes = useMemo(
    () => readingMinutes(chapter.sections.map((s) => s.markdown).join('\n')),
    [chapter.sections],
  );
  const cues = chapter.audio?.cues;
  const audioLength = cues?.length ? cues[cues.length - 1].end : null;

  /** Preview draws locally from the full bank; students get a server-side adaptive draw. */
  async function loadAttempt(sectionId: string) {
    setAttemptQs(null);
    setAnswers({});
    setResults(null);
    setScore(null);
    setLastPassed(null);
    setError(null);
    if (preview) {
      const s = chapter.sections.find((x) => x.id === sectionId);
      setAttemptQs(drawAdaptiveQuestions(s?.checkBank ?? [], settings.questionsPerAttempt));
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
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function recordPassed(attempts?: number) {
    if (!section) return;
    setProgress((prev) => {
      const existing = prev.find((p) => p.sectionId === section.id);
      return [
        ...prev.filter((p) => p.sectionId !== section.id),
        {
          sectionId: section.id,
          attempts: attempts ?? existing?.attempts ?? 0,
          passed: true,
        },
      ];
    });
  }

  async function markRead() {
    if (!section) return;
    setError(null);
    if (preview) {
      recordPassed();
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/student/lessons/${lessonId}/chapter-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId: section.id, markRead: true, moduleItemId: moduleItemId ?? null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not save');
        return;
      }
      recordPassed();
      startTransition(() => router.refresh());
    } catch {
      setError('Could not save');
    } finally {
      setBusy(false);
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
    setError(null);

    if (preview) {
      const bank = new Map(section.checkBank.map((q) => [q.question, q] as const));
      const local = attemptQs.map((q) => {
        const key = bank.get(q.question);
        return {
          question: q.question,
          correct:
            (payload[q.question] ?? '').trim().toLowerCase() ===
            (key?.correctAnswer ?? '').trim().toLowerCase(),
          correctAnswer: key?.correctAnswer ?? '',
          explanation: key?.explanation,
        };
      });
      const correct = local.filter((r) => r.correct).length;
      const passed = attemptPassed(correct, local.length, settings.passPercent);
      setResults(local);
      setScore({ correct, total: local.length });
      setLastPassed(passed);
      if (passed) recordPassed();
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch(`/api/student/lessons/${lessonId}/chapter-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId: section.id, answers: payload, moduleItemId: moduleItemId ?? null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not check answers');
        return;
      }
      setResults(data.results as CheckResult[]);
      if (typeof data.correctCount === 'number') setScore({ correct: data.correctCount, total: data.total });
      setLastPassed(Boolean(data.passed));
      if (data.passed || data.progress?.passed) recordPassed(data.progress?.attempts);
      startTransition(() => router.refresh());
    } catch {
      setError('Could not check answers');
    } finally {
      setBusy(false);
    }
  }

  if (!section) {
    return <p className="text-sm text-ink-muted">This chapter has no content yet.</p>;
  }

  const meta = [
    `${minutes} min read`,
    audioLength ? `${formatClock(audioLength)} listen` : chapter.audio?.url ? 'Audio' : null,
    hasAnyCheck ? `${settings.questionsPerAttempt}-question check` : null,
  ].filter(Boolean);

  return (
    <div className="pb-16">
      {/* Hero */}
      <header className="space-y-6">
        {chapter.headerImage?.url ? (
          <figure className="overflow-hidden rounded-2xl border border-rule/50 bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolveMediaUrl(chapter.headerImage.url)}
              alt={chapter.headerImage.alt}
              className="aspect-[3/1] w-full object-cover"
            />
          </figure>
        ) : null}
        <div className="mx-auto max-w-3xl space-y-3">
          <p className="flex flex-wrap items-center gap-x-2 text-xs font-medium uppercase tracking-[0.16em] text-ink-faint">
            {courseTitle ? <span>{courseTitle}</span> : null}
            {courseTitle && eyebrow ? <ChevronRight className="h-3 w-3" /> : null}
            {eyebrow ? <span className="text-brand">{eyebrow}</span> : null}
          </p>
          <h1 className="font-display text-4xl leading-[1.08] text-ink sm:text-5xl">{displayTitle}</h1>
          {chapter.subtitle ? <p className="text-lg text-ink-muted">{chapter.subtitle}</p> : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-sm text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" />
              {meta.join(' · ')}
            </span>
            {chapterComplete ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> Complete
              </span>
            ) : null}
            {preview ? (
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-ink-muted">Preview — nothing is saved</span>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mt-10 grid gap-10 xl:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="mx-auto w-full min-w-0 max-w-3xl space-y-10">
          {chapter.audio?.url ? (
            <ChapterAudio audio={chapter.audio} src={resolveMediaUrl(chapter.audio.url)} />
          ) : null}

          {chapter.learningObjectives?.length ? (
            <div className="rounded-2xl border border-rule/60 px-5 py-5 sm:px-6">
              <p className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
                By the end you’ll be able to
              </p>
              <ul className="space-y-2 text-[0.95rem] text-ink">
                {chapter.learningObjectives.map((o) => (
                  <li key={o} className="flex gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                    {o}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {multiSection ? (
            <nav aria-label="Chapter parts" className="flex gap-2 overflow-x-auto pb-1">
              {chapter.sections.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goToSection(i)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors',
                    i === activeIdx
                      ? 'border-ink bg-ink text-background'
                      : 'border-rule/70 text-ink-muted hover:border-rule hover:text-ink',
                  )}
                >
                  {passedIds.has(s.id) ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span className="font-mono text-xs">{i + 1}</span>}
                  {s.title}
                </button>
              ))}
            </nav>
          ) : null}

          <article>
            <ChapterReading blocks={blocks} />
          </article>

          <section id={CHECK_ANCHOR} className="scroll-mt-24 border-t border-rule/60 pt-10">
            <ChapterCheck
              readingOnly={readingOnly}
              done={sectionDone}
              questionsPerAttempt={settings.questionsPerAttempt}
              passPercent={settings.passPercent}
              questions={attemptQs}
              answers={answers}
              onAnswer={(q, opt) => setAnswers((a) => ({ ...a, [q]: opt }))}
              results={results}
              score={score}
              attemptPassed={lastPassed}
              error={error}
              busy={busy || pending}
              onSubmit={() => void submitCheck()}
              onRetry={() => void loadAttempt(section.id)}
              onMarkRead={() => void markRead()}
              preview={preview}
            />
          </section>

          {activeIdx === chapter.sections.length - 1 && (chapter.wrapUpMarkdown || chapter.capstoneMarkdown) ? (
            <div className="space-y-8 border-t border-rule/60 pt-10">
              {chapter.wrapUpMarkdown ? (
                <section className="space-y-3">
                  <h2 className="font-display text-2xl text-ink">Wrap-up</h2>
                  <ChapterMarkdown>{chapter.wrapUpMarkdown}</ChapterMarkdown>
                </section>
              ) : null}
              {chapter.capstoneMarkdown ? (
                <section className="space-y-3 rounded-2xl border border-rule/60 px-5 py-5 sm:px-6">
                  <h2 className="font-display text-2xl text-ink">Putting it together</h2>
                  <p className="text-xs text-ink-muted">Practice — not submitted for a grade</p>
                  <ChapterMarkdown>{chapter.capstoneMarkdown}</ChapterMarkdown>
                </section>
              ) : null}
            </div>
          ) : null}

          {multiSection ? (
            <div className="flex justify-between gap-2 border-t border-rule/50 pt-6">
              <button
                type="button"
                disabled={activeIdx === 0}
                onClick={() => goToSection(activeIdx - 1)}
                className="text-sm text-ink-muted hover:text-ink disabled:opacity-40"
              >
                ← {chapter.sections[activeIdx - 1]?.title ?? 'Previous'}
              </button>
              {activeIdx < chapter.sections.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToSection(activeIdx + 1)}
                  className="text-sm font-medium text-ink hover:text-brand"
                >
                  {chapter.sections[activeIdx + 1].title} →
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* On this page */}
        {toc.length > 1 ? (
          <nav aria-label="On this page" className="hidden xl:block">
            <div className="sticky top-24 space-y-3">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-ink-faint">On this page</p>
              <ul className="space-y-1 border-l border-rule/60">
                {[...toc, { id: CHECK_ANCHOR, heading: readingOnly ? 'Mark as read' : 'Knowledge check' }].map((b) => (
                  <li key={b.id}>
                    <a
                      href={`#${b.id}`}
                      className={cn(
                        '-ml-px block border-l py-1 pl-3 text-sm leading-snug transition-colors',
                        activeToc === b.id
                          ? 'border-brand text-ink'
                          : 'border-transparent text-ink-muted hover:text-ink',
                      )}
                    >
                      {b.heading}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
