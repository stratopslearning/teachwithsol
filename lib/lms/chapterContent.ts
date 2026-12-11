/**
 * Presentation helpers for interactive chapters: split a reading into styled
 * blocks, derive a table of contents, parse titles and answer letters, and
 * find the transcript cue under the playhead. Pure functions (unit-tested).
 */
import type { InteractiveChapterAudioCue } from '@/app/db/schema';

export type ReadingBlockKind = 'intro' | 'section' | 'recap' | 'actions' | 'further';

export type ReadingBlock = {
  /** Anchor id (null for untitled intro text). */
  id: string | null;
  heading: string | null;
  /** "1" for a heading like "1. Buying AI…". */
  number: string | null;
  kind: ReadingBlockKind;
  markdown: string;
};

const KIND_BY_HEADING: Record<string, ReadingBlockKind> = {
  recap: 'recap',
  'before you move on': 'actions',
  'further reading': 'further',
};

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[*_`]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'section'
  );
}

/** Split markdown on `## ` headings; `###` and below stay inside their block. */
export function splitReading(markdown: string, idPrefix = ''): ReadingBlock[] {
  const blocks: ReadingBlock[] = [];
  const used = new Set<string>();
  let current: ReadingBlock = { id: null, heading: null, number: null, kind: 'intro', markdown: '' };
  const flush = () => {
    if (current.heading || current.markdown.trim()) {
      blocks.push({ ...current, markdown: current.markdown.trim() });
    }
  };
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = !inFence && /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      flush();
      const raw = m[1].replace(/\*\*/g, '').trim();
      const num = /^(\d+)\.\s+(.*)$/.exec(raw);
      const heading = num ? num[2] : raw;
      let id = `${idPrefix}${slugify(heading)}`;
      for (let i = 2; used.has(id); i++) id = `${idPrefix}${slugify(heading)}-${i}`;
      used.add(id);
      current = {
        id,
        heading,
        number: num ? num[1] : null,
        kind: KIND_BY_HEADING[heading.toLowerCase()] ?? 'section',
        markdown: '',
      };
    } else {
      current.markdown += `${line}\n`;
    }
  }
  flush();
  return blocks;
}

/** Minutes to read at ~230 words per minute (at least 1). */
export function readingMinutes(markdown: string): number {
  const words = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .split(/\s+/)
    .filter((w) => /[a-z0-9]/i.test(w)).length;
  return Math.max(1, Math.round(words / 230));
}

/** "Chapter 1: Ask the Right Question" → { eyebrow: "Chapter 1", title: "Ask the Right Question" }. */
export function chapterTitleParts(title: string): { eyebrow: string | null; title: string } {
  const m = /^((?:chapter|lesson|unit|module)\s+[\w.]+)\s*[:–—-]\s*(.+)$/i.exec(title.trim());
  return m ? { eyebrow: m[1], title: m[2] } : { eyebrow: null, title: title.trim() };
}

/** "B. Some option" → { letter: "B", text: "Some option" }; otherwise uses the fallback letter. */
export function parseOptionLetter(option: string, index: number): { letter: string; text: string } {
  const m = /^([A-H])[.)]\s+([\s\S]*)$/.exec(option);
  if (m) return { letter: m[1], text: m[2] };
  return { letter: String.fromCharCode(65 + index), text: option };
}

/** Index of the cue playing at `time` (seconds), or -1 before the first cue. */
export function activeCueIndex(cues: InteractiveChapterAudioCue[], time: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** m:ss */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
