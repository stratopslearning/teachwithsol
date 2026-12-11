import { describe, expect, it } from 'vitest';

import {
  activeCueIndex,
  chapterTitleParts,
  formatClock,
  parseOptionLetter,
  readingMinutes,
  splitReading,
} from '@/lib/lms/chapterContent';

const md = `Intro line.

## Recap

What the audio said.

## 1. Buying AI is not the same as getting value

Body one.

### A sub-heading stays inside

More.

## 2. Why new technology looks unprofitable

Body two.

## Before you move on

- Do this.

## Further reading

Author (2021). *Title.*
`;

describe('splitReading', () => {
  const blocks = splitReading(md);

  it('splits on ## headings and keeps untitled intro text', () => {
    expect(blocks.map((b) => b.kind)).toEqual([
      'intro',
      'recap',
      'section',
      'section',
      'actions',
      'further',
    ]);
    expect(blocks[0]).toMatchObject({ id: null, heading: null, markdown: 'Intro line.' });
  });

  it('pulls section numbers out of headings and slugs ids', () => {
    expect(blocks[2]).toMatchObject({
      number: '1',
      heading: 'Buying AI is not the same as getting value',
      id: 'buying-ai-is-not-the-same-as-getting-value',
    });
    expect(blocks[2].markdown).toContain('### A sub-heading stays inside');
  });

  it('keeps ids unique and applies a prefix', () => {
    const dup = splitReading('## Same\n\na\n\n## Same\n\nb', 's1-');
    expect(dup.map((b) => b.id)).toEqual(['s1-same', 's1-same-2']);
  });

  it('ignores ## inside code fences', () => {
    const fenced = splitReading('## Real\n\n```\n## not a heading\n```\n');
    expect(fenced).toHaveLength(1);
  });
});

describe('small helpers', () => {
  it('estimates reading time without counting image markup', () => {
    expect(readingMinutes('word '.repeat(460))).toBe(2);
    expect(readingMinutes('![a long alt text here](/api/x "Figure 1.1 caption")')).toBe(1);
  });

  it('splits chapter titles', () => {
    expect(chapterTitleParts('Chapter 1: Ask the Right Question')).toEqual({
      eyebrow: 'Chapter 1',
      title: 'Ask the Right Question',
    });
    expect(chapterTitleParts('Just a title')).toEqual({ eyebrow: null, title: 'Just a title' });
  });

  it('parses option letters, falling back to position', () => {
    expect(parseOptionLetter('B. The model drifted.', 0)).toEqual({ letter: 'B', text: 'The model drifted.' });
    expect(parseOptionLetter('No prefix', 2)).toEqual({ letter: 'C', text: 'No prefix' });
  });

  it('finds the active cue by time', () => {
    const cues = [0, 5, 9.5].map((start, i) => ({ start, end: start + 4, text: `s${i}`, paragraph: 0 }));
    expect(activeCueIndex(cues, -1)).toBe(-1);
    expect(activeCueIndex(cues, 0)).toBe(0);
    expect(activeCueIndex(cues, 7)).toBe(1);
    expect(activeCueIndex(cues, 100)).toBe(2);
    expect(activeCueIndex([], 3)).toBe(-1);
  });

  it('formats clock times', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(299.07)).toBe('4:59');
    expect(formatClock(Number.NaN)).toBe('0:00');
  });
});
