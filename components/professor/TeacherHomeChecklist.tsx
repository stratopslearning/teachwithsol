import Link from 'next/link';
import { ArrowRight, Check, Circle } from '@/components/icons';

import { SampleCourseButton } from '@/components/professor/SampleCourseButton';
import { Button } from '@/components/ui/button';
import { appPath } from '@/lib/basePath';
import type { TeacherHomeChecklistStep } from '@/lib/professor/teacherHomeChecklist';

/** Getting-started path: the first unfinished step gets a button and a hint. */
export function TeacherHomeChecklist({
  steps,
}: {
  steps: TeacherHomeChecklistStep[];
}) {
  const done = steps.filter((s) => s.done).length;
  const nextId = steps.find((s) => !s.done)?.id ?? null;

  return (
    <section
      className="rounded-xl border border-brand/30 bg-brand-soft/20 px-5 py-5 sm:px-6"
      aria-labelledby="teacher-checklist-heading"
    >
      <p className="eyebrow text-brand">Getting started</p>
      <h2
        id="teacher-checklist-heading"
        className="mt-1 font-display text-lg text-ink"
        style={{ fontVariationSettings: '"opsz" 36' }}
      >
        Your first class on SOL
      </h2>
      <p className="mt-1 text-xs text-ink-muted">
        {done} of {steps.length} done
      </p>
      <ol className="mt-4 flex flex-col gap-2">
        {steps.map((step, index) => {
          const isNext = step.id === nextId;
          return (
            <li
              key={step.id}
              className={
                isNext
                  ? 'rounded-lg border border-rule bg-surface px-3 py-3'
                  : 'flex items-center gap-3 px-3 py-1'
              }
            >
              <div className="flex items-center gap-3">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rule bg-surface text-ink-muted"
                  aria-hidden
                >
                  {step.done ? (
                    <Check className="h-4 w-4 text-brand" aria-hidden />
                  ) : (
                    <Circle className="h-4 w-4" aria-hidden />
                  )}
                </span>
                <span className="sr-only">
                  Step {index + 1}
                  {step.done ? ', complete' : ', incomplete'}:
                </span>
                {isNext ? (
                  <span className="text-sm font-medium text-ink">{step.label}</span>
                ) : (
                  <Link
                    href={appPath(step.href)}
                    className={
                      step.done
                        ? 'text-sm text-ink-muted line-through decoration-ink-faint hover:text-brand'
                        : 'text-sm text-ink hover:text-brand hover:underline'
                    }
                  >
                    {step.label}
                  </Link>
                )}
              </div>
              {isNext ? (
                <div className="mt-2 pl-10">
                  <p className="text-xs text-ink-muted">{step.hint}</p>
                  <div className="mt-3 flex flex-wrap items-start gap-2">
                    <Button asChild size="sm">
                      <Link href={appPath(step.href)}>
                        {step.label}
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      </Link>
                    </Button>
                    {step.id === 'course' ? <SampleCourseButton /> : null}
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
