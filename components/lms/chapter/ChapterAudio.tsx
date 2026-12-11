'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronDown, ChevronUpIcon as ChevronUp } from '@/components/icons';
import { ChapterMarkdown } from '@/components/lms/chapter/ChapterMarkdown';
import { activeCueIndex, formatClock } from '@/lib/lms/chapterContent';
import type { InteractiveChapterAudio } from '@/lib/lms/interactiveChapter';
import { cn } from '@/lib/utils';

const RATES = [1, 1.25, 1.5, 0.75] as const;

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

function PauseIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <rect x="6.5" y="5" width="4" height="14" rx="1.2" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.2" />
    </svg>
  );
}

function SkipIcon({ back, className }: { back?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={cn(className, back ? '' : '-scale-x-100')}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v4.5h4.5" />
      <text
        x="12"
        y="15.5"
        textAnchor="middle"
        fontSize="8"
        fontWeight="600"
        fill="currentColor"
        stroke="none"
        className={back ? '' : '-scale-x-100 origin-center'}
      >
        10
      </text>
    </svg>
  );
}

/**
 * Chapter narration: custom controls, a short live transcript that follows the
 * voice (click a sentence to jump there), and a mini player pinned to the
 * bottom of the screen while the reader scrolls on.
 */
export function ChapterAudio({ audio, src }: { audio: InteractiveChapterAudio; src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastUserScroll = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rateIdx, setRateIdx] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [cardVisible, setCardVisible] = useState(true);

  const cues = useMemo(() => audio.cues ?? [], [audio.cues]);
  const active = cues.length ? activeCueIndex(cues, time) : -1;
  const paragraphs = useMemo(() => {
    const out: Array<Array<{ index: number; text: string }>> = [];
    cues.forEach((c, index) => {
      (out[c.paragraph] ??= []).push({ index, text: c.text });
    });
    return out.filter(Boolean);
  }, [cues]);

  const total = duration || (cues.length ? cues[cues.length - 1].end : 0);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setCardVisible(entry.isIntersecting), {
      threshold: 0.15,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keep the spoken sentence in view unless the reader just scrolled the transcript.
  useEffect(() => {
    const box = scrollerRef.current;
    if (!box || active < 0 || Date.now() - lastUserScroll.current < 4000) return;
    const el = box.querySelector<HTMLElement>(`[data-cue="${active}"]`);
    if (!el) return;
    const top = el.offsetTop - box.clientHeight / 3;
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [active, expanded]);

  const toggle = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  }, []);

  const seek = useCallback((t: number, play = false) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = Math.max(0, Math.min(t, a.duration || t));
    setTime(a.currentTime);
    lastUserScroll.current = 0;
    if (play) void a.play();
  }, []);

  function cycleRate() {
    const next = (rateIdx + 1) % RATES.length;
    setRateIdx(next);
    if (audioRef.current) audioRef.current.playbackRate = RATES[next];
  }

  const pct = total ? Math.min(100, (time / total) * 100) : 0;
  const currentLine = active >= 0 ? cues[active]?.text : null;
  const title = audio.title || 'Listen to this chapter';

  return (
    <>
      <section
        ref={cardRef}
        aria-label={title}
        className="overflow-hidden rounded-2xl border border-rule/60 bg-surface"
      >
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onPlay={() => {
            setPlaying(true);
            setStarted(true);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        />

        <div className="flex items-center gap-4 px-4 py-4 sm:px-5">
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? 'Pause' : 'Play'}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-brand-foreground shadow-sm transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {playing ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="ml-0.5 h-5 w-5" />}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="truncate text-sm font-medium text-ink">{title}</p>
              <p className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
                {formatClock(time)} / {formatClock(total)}
              </p>
            </div>
            <input
              type="range"
              min={0}
              max={total || 0}
              step={0.1}
              value={Math.min(time, total || 0)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Seek"
              className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-[var(--color-brand)]"
              style={{
                background: `linear-gradient(to right, var(--color-brand) ${pct}%, var(--color-muted) ${pct}%)`,
              }}
            />
          </div>

          <div className="hidden shrink-0 items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => seek(time - 10)}
              aria-label="Back 10 seconds"
              className="rounded-full p-2 text-ink-muted hover:bg-muted hover:text-ink"
            >
              <SkipIcon back className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => seek(time + 10)}
              aria-label="Forward 10 seconds"
              className="rounded-full p-2 text-ink-muted hover:bg-muted hover:text-ink"
            >
              <SkipIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={cycleRate}
              aria-label={`Playback speed ${RATES[rateIdx]}×`}
              className="min-w-[3rem] rounded-full px-2 py-1 font-mono text-xs tabular-nums text-ink-muted hover:bg-muted hover:text-ink"
            >
              {RATES[rateIdx]}×
            </button>
          </div>
        </div>

        {cues.length > 0 ? (
          <div className="border-t border-rule/50">
            <div
              ref={scrollerRef}
              onWheel={() => (lastUserScroll.current = Date.now())}
              onTouchMove={() => (lastUserScroll.current = Date.now())}
              className={cn(
                'relative overflow-y-auto px-4 sm:px-5',
                expanded ? 'max-h-[26rem] py-4' : 'h-[7.5rem] py-3',
                !expanded &&
                  '[mask-image:linear-gradient(to_bottom,transparent,black_22%,black_78%,transparent)]',
              )}
              aria-label="Transcript"
            >
              <div className={cn('space-y-3', !expanded && 'py-6')}>
                {paragraphs.map((para, pi) => (
                  <p key={pi} className="text-[0.95rem] leading-7">
                    {para.map(({ index, text }) => (
                      <button
                        key={index}
                        type="button"
                        data-cue={index}
                        onClick={() => seek(cues[index].start, true)}
                        className={cn(
                          'mr-1 inline rounded px-0.5 text-left transition-colors duration-300',
                          index === active
                            ? 'bg-brand/15 text-ink'
                            : started && index < active
                              ? 'text-ink-muted hover:text-ink'
                              : 'text-ink-faint hover:text-ink-muted',
                        )}
                      >
                        {text}
                      </button>
                    ))}
                  </p>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-rule/40 px-4 py-2 sm:px-5">
              <p className="text-xs text-ink-faint">
                {started ? 'Tap a sentence to jump to it' : 'Transcript follows along as you listen'}
              </p>
              <button
                type="button"
                onClick={() => setExpanded((x) => !x)}
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
                aria-expanded={expanded}
              >
                {expanded ? 'Show less' : 'Full transcript'}
                {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        ) : audio.transcriptMarkdown ? (
          <details className="group border-t border-rule/50 px-4 py-3 sm:px-5">
            <summary className="cursor-pointer list-none text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
              Transcript
            </summary>
            <div className="mt-3 max-h-[26rem] overflow-y-auto">
              <ChapterMarkdown size="sm">{audio.transcriptMarkdown}</ChapterMarkdown>
            </div>
          </details>
        ) : null}
      </section>

      {/* Mini player while reading further down the page. */}
      {started && !cardVisible ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-full border border-rule/70 bg-surface/95 py-2 pl-2 pr-4 shadow-lg backdrop-blur">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? 'Pause' : 'Play'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-brand-foreground"
            >
              {playing ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="ml-0.5 h-4 w-4" />}
            </button>
            <p className="min-w-0 flex-1 truncate text-sm text-ink">
              {currentLine ?? title}
            </p>
            <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
              {formatClock(time)}
            </span>
          </div>
        </div>
      ) : null}
    </>
  );
}
