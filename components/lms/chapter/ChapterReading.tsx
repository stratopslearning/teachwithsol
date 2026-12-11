'use client';

import { BookOpen, CheckCircle2 } from '@/components/icons';
import { ChapterMarkdown } from '@/components/lms/chapter/ChapterMarkdown';
import type { ReadingBlock } from '@/lib/lms/chapterContent';
import { cn } from '@/lib/utils';

/** The reading, block by block: numbered sections, recap/actions callouts, quiet references. */
export function ChapterReading({ blocks }: { blocks: ReadingBlock[] }) {
  return (
    <div className="space-y-12">
      {blocks.map((b, i) => {
        if (b.kind === 'recap' || b.kind === 'actions') {
          const Icon = b.kind === 'recap' ? BookOpen : CheckCircle2;
          return (
            <aside
              key={b.id ?? i}
              id={b.id ?? undefined}
              className={cn(
                'scroll-mt-24 rounded-2xl border px-5 py-5 sm:px-6',
                b.kind === 'recap'
                  ? 'border-rule/60 bg-surface-sunken/50'
                  : 'border-brand/25 bg-brand/[0.06]',
              )}
            >
              <p className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
                <Icon className="h-4 w-4" />
                {b.heading}
              </p>
              <ChapterMarkdown>{b.markdown}</ChapterMarkdown>
            </aside>
          );
        }
        if (b.kind === 'further') {
          return (
            <section
              key={b.id ?? i}
              id={b.id ?? undefined}
              className="scroll-mt-24 border-t border-rule/60 pt-8"
            >
              <h2 className="mb-4 text-xs font-medium uppercase tracking-[0.14em] text-ink-muted">
                {b.heading}
              </h2>
              <ChapterMarkdown
                size="sm"
                className="prose-p:text-ink-muted prose-p:my-3 prose-em:text-ink"
              >
                {b.markdown}
              </ChapterMarkdown>
            </section>
          );
        }
        return (
          <section key={b.id ?? i} id={b.id ?? undefined} className="scroll-mt-24">
            {b.heading ? (
              <h2 className="mb-5 flex items-baseline gap-3 font-display text-[1.65rem] leading-tight text-ink sm:text-3xl">
                {b.number ? (
                  <span className="font-mono text-base tabular-nums text-brand">
                    {b.number.padStart(2, '0')}
                  </span>
                ) : null}
                <span>{b.heading}</span>
              </h2>
            ) : null}
            <ChapterMarkdown>{b.markdown}</ChapterMarkdown>
          </section>
        );
      })}
    </div>
  );
}
