'use client';

import { useState } from 'react';

import { ChevronDown, ChevronRight, Plus, Trash2 } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  questionProblem,
  type InteractiveChapterCheckQuestion,
} from '@/lib/lms/interactiveChapter';

const MAX_OPTIONS = 6;

/**
 * Add, edit and delete a chapter section's knowledge-check questions.
 * Editing a question's text resets students' history for that question.
 */
export function ChapterQuestionBankEditor({
  bank,
  minimum,
  onChange,
}: {
  bank: InteractiveChapterCheckQuestion[];
  /** Questions drawn per attempt; the bank must be at least this big. */
  minimum: number;
  onChange: (bank: InteractiveChapterCheckQuestion[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);

  function update(index: number, patch: Partial<InteractiveChapterCheckQuestion>) {
    onChange(bank.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  function setOption(index: number, optIndex: number, value: string) {
    const q = bank[index];
    const options = q.options.map((o, i) => (i === optIndex ? value : o));
    // Keep the correct answer pointing at the same option when its text changes.
    const correctAnswer = q.correctAnswer === q.options[optIndex] ? value : q.correctAnswer;
    update(index, { options, correctAnswer });
  }

  function removeOption(index: number, optIndex: number) {
    const q = bank[index];
    const removed = q.options[optIndex];
    update(index, {
      options: q.options.filter((_, i) => i !== optIndex),
      correctAnswer: q.correctAnswer === removed ? '' : q.correctAnswer,
    });
  }

  function addQuestion() {
    onChange([
      ...bank,
      { question: '', options: ['', '', '', ''], correctAnswer: '', explanation: '' },
    ]);
    setOpen(true);
    setExpanded(bank.length);
  }

  const problems = bank.filter((q) => questionProblem(q)).length;
  // An empty bank is valid: the section is reading-only.
  const short = bank.length === 0 ? 0 : Math.max(0, minimum - bank.length);

  return (
    <div className="rounded-lg border border-rule/60">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <span className="font-medium text-ink">
          {bank.length === 0
            ? 'Knowledge check · none (reading-only)'
            : `Knowledge check · ${bank.length} question${bank.length === 1 ? '' : 's'}`}
        </span>
        {short > 0 ? (
          <span className="text-xs text-destructive">needs {short} more</span>
        ) : null}
        {problems > 0 ? (
          <span className="text-xs text-destructive">
            {problems} incomplete
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="space-y-2 border-t border-rule/60 p-3">
          {bank.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No questions — this section is reading-only and students mark it
              as read. Add at least {minimum} questions to give it a check.
            </p>
          ) : null}
          <ol className="space-y-2">
            {bank.map((q, i) => {
              const problem = questionProblem(q);
              const isOpen = expanded === i;
              return (
                <li key={i} className="rounded-md border border-rule/50 bg-background">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left text-sm text-ink"
                      onClick={() => setExpanded(isOpen ? null : i)}
                      aria-expanded={isOpen}
                    >
                      {i + 1}. {q.question.trim() || <span className="text-ink-muted">Untitled question</span>}
                      {q.concept?.trim() ? (
                        <span className="ml-2 text-xs text-ink-muted">· {q.concept.trim()}</span>
                      ) : null}
                    </button>
                    {problem ? (
                      <span className="shrink-0 text-xs text-destructive">{problem}</span>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 shrink-0 p-0 text-ink-muted hover:text-destructive"
                      onClick={() => {
                        onChange(bank.filter((_, j) => j !== i));
                        setExpanded(null);
                      }}
                      aria-label={`Delete question ${i + 1}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  {isOpen ? (
                    <div className="space-y-3 border-t border-rule/50 px-3 py-3">
                      <Textarea
                        value={q.question}
                        onChange={(e) => update(i, { question: e.target.value })}
                        rows={2}
                        placeholder="Question"
                        aria-label="Question"
                      />
                      <fieldset className="space-y-1.5">
                        <legend className="mb-1 text-xs text-ink-muted">
                          Options (select the correct one)
                        </legend>
                        {q.options.map((opt, oi) => (
                          <div key={oi} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${i}`}
                              checked={Boolean(opt.trim()) && q.correctAnswer === opt}
                              disabled={!opt.trim()}
                              onChange={() => update(i, { correctAnswer: opt })}
                              aria-label={`Mark option ${oi + 1} correct`}
                            />
                            <Input
                              value={opt}
                              onChange={(e) => setOption(i, oi, e.target.value)}
                              placeholder={`Option ${oi + 1}`}
                              className="h-8"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 shrink-0 p-0"
                              disabled={q.options.length <= 2}
                              onClick={() => removeOption(i, oi)}
                              aria-label={`Remove option ${oi + 1}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ))}
                        {q.options.length < MAX_OPTIONS ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => update(i, { options: [...q.options, ''] })}
                          >
                            <Plus className="mr-1 h-3.5 w-3.5" />
                            Option
                          </Button>
                        ) : null}
                      </fieldset>
                      <Textarea
                        value={q.explanation ?? ''}
                        onChange={(e) => update(i, { explanation: e.target.value })}
                        rows={2}
                        placeholder="Explanation shown after answering (optional)"
                        aria-label="Explanation"
                      />
                      <Input
                        value={q.concept ?? ''}
                        onChange={(e) => update(i, { concept: e.target.value })}
                        placeholder="Topic label, e.g. “AI ROI” (optional; spreads draws across topics)"
                        aria-label="Topic label"
                        className="h-8"
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <Button type="button" variant="outline" size="sm" onClick={addQuestion}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add question
          </Button>
          <p className="text-xs text-ink-muted">
            Students see {minimum} per attempt. A bank of 10–15 lets the check
            adapt. Changing a question’s wording resets students’ history for it.
          </p>
        </div>
      ) : null}
    </div>
  );
}
