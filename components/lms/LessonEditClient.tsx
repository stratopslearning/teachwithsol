'use client';

import { apiFetch } from '@/lib/api/client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Loader2, Plus, Trash2 } from '@/components/icons';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ChapterQuestionBankEditor } from '@/components/lms/ChapterQuestionBankEditor';
import { resolveMediaUrl } from '@/components/lms/InteractiveChapterPlayer';
import { uploadCourseMedia } from '@/lib/lms/courseMediaClient';
import {
  chapterCheckSettings,
  cleanQuestion,
  questionProblem,
  type InteractiveChapterBody,
} from '@/lib/lms/interactiveChapter';

function newId() {
  return crypto.randomUUID().slice(0, 8);
}

/** File picker button that uploads to course media and returns the URL. */
function UploadButton({
  courseId,
  accept,
  label,
  onUploaded,
  onError,
}: {
  courseId: string;
  accept: string;
  label: string;
  onUploaded: (url: string, file: File) => void;
  onError: (message: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  return (
    <Button type="button" variant="outline" size="sm" disabled={uploading} asChild>
      <label className="cursor-pointer">
        {uploading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
        {uploading ? 'Uploading…' : label}
        <input
          type="file"
          accept={accept}
          className="sr-only"
          disabled={uploading}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setUploading(true);
            const res = await uploadCourseMedia(courseId, file);
            setUploading(false);
            if (res.ok) onUploaded(res.url, file);
            else onError(res.error);
          }}
        />
      </label>
    </Button>
  );
}

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
const AUDIO_ACCEPT = '.mp3,.m4a,.aac,.wav,.ogg,.webm,audio/*';

export function LessonEditClient({
  courseId,
  lesson,
}: {
  courseId: string;
  lesson: {
    id: string;
    title: string;
    markdown: string;
    chapter: InteractiveChapterBody | null;
    showInAssignments?: boolean;
  };
}) {
  const router = useRouter();
  const [title, setTitle] = useState(lesson.title);
  const [markdown, setMarkdown] = useState(lesson.markdown);
  const [objectives, setObjectives] = useState(
    lesson.chapter?.learningObjectives?.join('\n') ?? '',
  );
  const [subtitle, setSubtitle] = useState(lesson.chapter?.subtitle ?? '');
  const [sections, setSections] = useState(
    lesson.chapter?.sections?.map((s) => ({
      id: s.id || newId(),
      title: s.title,
      markdown: s.markdown,
      checkBank: s.checkBank ?? [],
      subsections: s.subsections,
    })) ?? [],
  );
  const [wrapUp, setWrapUp] = useState(lesson.chapter?.wrapUpMarkdown ?? '');
  const [capstone, setCapstone] = useState(
    lesson.chapter?.capstoneMarkdown ?? '',
  );
  const [headerUrl, setHeaderUrl] = useState(lesson.chapter?.headerImage?.url ?? '');
  const [headerAlt, setHeaderAlt] = useState(lesson.chapter?.headerImage?.alt ?? '');
  const [headerCaption, setHeaderCaption] = useState(
    lesson.chapter?.headerImage?.caption ?? '',
  );
  const [audioUrl, setAudioUrl] = useState(lesson.chapter?.audio?.url ?? '');
  const [audioTitle, setAudioTitle] = useState(lesson.chapter?.audio?.title ?? '');
  const [transcript, setTranscript] = useState(
    lesson.chapter?.audio?.transcriptMarkdown ?? '',
  );
  const initialCheck = lesson.chapter ? chapterCheckSettings(lesson.chapter) : null;
  const [perAttempt, setPerAttempt] = useState(
    String(initialCheck?.questionsPerAttempt ?? 2),
  );
  const [passPercent, setPassPercent] = useState(String(initialCheck?.passPercent ?? 100));
  const [showInAssignments, setShowInAssignments] = useState(
    lesson.showInAssignments ?? !lesson.chapter,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const isChapter = Boolean(lesson.chapter);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      let payload: Record<string, unknown> = { title: title.trim(), showInAssignments };
      if (isChapter) {
        const n = Number(perAttempt);
        const pct = Number(passPercent);
        if (!Number.isInteger(n) || n < 1 || n > 20) {
          throw new Error('Questions per attempt must be 1–20');
        }
        if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
          throw new Error('Pass percentage must be 0–100 (0 = ungraded)');
        }
        if (headerUrl.trim() && !headerAlt.trim()) {
          throw new Error('Describe the header image (alt text) for screen readers');
        }
        for (const s of sections) {
          const name = s.title.trim() || 'Untitled section';
          const bad = s.checkBank.findIndex((q) => questionProblem(q));
          if (bad >= 0) {
            throw new Error(
              `“${name}” question ${bad + 1} ${questionProblem(s.checkBank[bad])}`,
            );
          }
          // No questions = reading-only section (students mark it read).
          if (s.checkBank.length > 0 && s.checkBank.length < n) {
            throw new Error(
              `“${name}” has ${s.checkBank.length} question${s.checkBank.length === 1 ? '' : 's'} — add more (at least ${n}, the questions per attempt) or remove them all to make it reading-only`,
            );
          }
          const keys = s.checkBank.map((q) => q.question.trim().toLowerCase());
          if (new Set(keys).size !== keys.length) {
            throw new Error(`“${name}” has two questions with the same wording`);
          }
        }
        const chapter: InteractiveChapterBody = {
          // Keep fields this form doesn't edit.
          ...lesson.chapter,
          kind: 'interactive_chapter',
          headerImage: headerUrl.trim()
            ? {
                url: headerUrl.trim(),
                alt: headerAlt.trim(),
                caption: headerCaption.trim() || undefined,
              }
            : undefined,
          audio: audioUrl.trim()
            ? {
                url: audioUrl.trim(),
                title: audioTitle.trim() || undefined,
                transcriptMarkdown: transcript.trim() || undefined,
              }
            : undefined,
          check: { questionsPerAttempt: n, passPercent: pct },
          subtitle: subtitle.trim() || undefined,
          learningObjectives: objectives
            .split('\n')
            .map((o) => o.trim())
            .filter(Boolean),
          sections: sections.map((s) => ({
            id: s.id,
            title: s.title.trim(),
            markdown: s.markdown,
            checkBank: s.checkBank.map(cleanQuestion),
            subsections: s.subsections,
          })),
          wrapUpMarkdown: wrapUp.trim() || undefined,
          capstoneMarkdown: capstone.trim() || undefined,
        };
        if (chapter.sections.length === 0) {
          throw new Error('Add at least one section');
        }
        if (chapter.sections.some((s) => !s.title.trim() || !s.markdown.trim())) {
          throw new Error('Each section needs a title and body');
        }
        payload = { ...payload, chapter };
      } else {
        if (!markdown.trim()) throw new Error('Lesson markdown is required');
        payload = { ...payload, markdown, chapter: null };
      }

      const res = await apiFetch(`/api/professor/lesson/${lesson.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Failed to save');
      setSavedAt(new Date().toLocaleTimeString());
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-rule/80 bg-surface p-4 space-y-3">
        <div className="space-y-2">
          <Label htmlFor="lesson-title">Title</Label>
          <Input
            id="lesson-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="flex items-start justify-between gap-4 rounded-lg border border-rule/60 px-3 py-3">
          <div>
            <Label htmlFor="lesson-in-assignments">Show in Assignments</Label>
            <p className="mt-0.5 text-xs text-ink-muted">
              {isChapter
                ? 'Off by default: students reach chapters through Modules. Turn on to also list it as an assignment.'
                : 'List this lesson on the Assignments page.'}
            </p>
          </div>
          <Switch
            id="lesson-in-assignments"
            checked={showInAssignments}
            onCheckedChange={setShowInAssignments}
          />
        </div>
        {isChapter ? (
          <>
            <div className="space-y-2">
              <Label htmlFor="lesson-subtitle">Subtitle</Label>
              <Input
                id="lesson-subtitle"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lesson-objectives">
                Learning objectives (one per line)
              </Label>
              <Textarea
                id="lesson-objectives"
                value={objectives}
                onChange={(e) => setObjectives(e.target.value)}
                rows={4}
              />
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="lesson-md">Markdown</Label>
            <Textarea
              id="lesson-md"
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              rows={16}
              className="font-mono text-sm"
            />
          </div>
        )}
      </div>

      {isChapter ? (
        <div className="rounded-xl border border-rule/80 bg-surface p-4 space-y-5">
          <div className="space-y-2">
            <Label>Header image</Label>
            {headerUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={resolveMediaUrl(headerUrl)}
                alt={headerAlt}
                className="aspect-[3/1] w-full max-w-xl rounded-lg border border-rule/50 object-cover"
              />
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <UploadButton
                courseId={courseId}
                accept={IMAGE_ACCEPT}
                label={headerUrl ? 'Replace image' : 'Upload image'}
                onUploaded={(url) => setHeaderUrl(url)}
                onError={setError}
              />
              {headerUrl ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setHeaderUrl('')}>
                  Remove
                </Button>
              ) : null}
            </div>
            <Input
              value={headerUrl}
              onChange={(e) => setHeaderUrl(e.target.value)}
              placeholder="…or paste an https:// image URL"
            />
            <Input
              value={headerAlt}
              onChange={(e) => setHeaderAlt(e.target.value)}
              placeholder="Alt text (what the image shows)"
            />
            <Input
              value={headerCaption}
              onChange={(e) => setHeaderCaption(e.target.value)}
              placeholder="Caption (optional)"
            />
          </div>

          <div className="space-y-2">
            <Label>Chapter audio</Label>
            {audioUrl ? (
              <audio controls preload="metadata" src={resolveMediaUrl(audioUrl)} className="w-full max-w-xl" />
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <UploadButton
                courseId={courseId}
                accept={AUDIO_ACCEPT}
                label={audioUrl ? 'Replace audio' : 'Upload audio'}
                onUploaded={(url) => setAudioUrl(url)}
                onError={setError}
              />
              {audioUrl ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setAudioUrl('')}>
                  Remove
                </Button>
              ) : null}
            </div>
            <Input
              value={audioTitle}
              onChange={(e) => setAudioTitle(e.target.value)}
              placeholder="Audio title (optional)"
            />
            <Textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              rows={3}
              placeholder="Transcript (optional, recommended for accessibility)"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="check-per-attempt">Knowledge check: questions per attempt</Label>
              <Input
                id="check-per-attempt"
                type="number"
                min={1}
                max={20}
                value={perAttempt}
                onChange={(e) => setPerAttempt(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="check-pass">Pass at (% correct, 0 = ungraded)</Label>
              <Input
                id="check-pass"
                type="number"
                min={0}
                max={100}
                value={passPercent}
                onChange={(e) => setPassPercent(e.target.value)}
              />
            </div>
            <p className="text-xs text-ink-muted sm:col-span-2">
              Questions are drawn from each section’s bank per student: missed
              questions come back, unseen ones come next, mastered ones last.
            </p>
          </div>
        </div>
      ) : null}

      {isChapter
        ? sections.map((section, index) => (
            <div
              key={section.id}
              className="rounded-xl border border-rule/80 bg-surface p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-[0.12em] text-ink-muted">
                  Section {index + 1}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={sections.length <= 1}
                  onClick={() =>
                    setSections((prev) =>
                      prev.filter((s) => s.id !== section.id),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <Input
                value={section.title}
                onChange={(e) =>
                  setSections((prev) =>
                    prev.map((s) =>
                      s.id === section.id
                        ? { ...s, title: e.target.value }
                        : s,
                    ),
                  )
                }
                placeholder="Section title"
              />
              <Textarea
                value={section.markdown}
                onChange={(e) =>
                  setSections((prev) =>
                    prev.map((s) =>
                      s.id === section.id
                        ? { ...s, markdown: e.target.value }
                        : s,
                    ),
                  )
                }
                rows={10}
                className="font-mono text-sm"
                placeholder="Section markdown"
              />
              <UploadButton
                courseId={courseId}
                accept={IMAGE_ACCEPT}
                label="Insert figure"
                onUploaded={(url) =>
                  setSections((prev) =>
                    prev.map((s) =>
                      s.id === section.id
                        ? {
                            ...s,
                            markdown: `${s.markdown.trimEnd()}\n\n![Describe the figure](${url} "Figure caption")\n`,
                          }
                        : s,
                    ),
                  )
                }
                onError={setError}
              />
              <ChapterQuestionBankEditor
                bank={section.checkBank}
                minimum={Math.max(1, Number(perAttempt) || 1)}
                onChange={(checkBank) =>
                  setSections((prev) =>
                    prev.map((s) => (s.id === section.id ? { ...s, checkBank } : s)),
                  )
                }
              />
            </div>
          ))
        : null}

      {isChapter ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setSections((prev) => [
                ...prev,
                {
                  id: newId(),
                  title: '',
                  markdown: '',
                  checkBank: [],
                  subsections: undefined,
                },
              ])
            }
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add section
          </Button>
          <div className="rounded-xl border border-rule/80 bg-surface p-4 space-y-3">
            <div className="space-y-2">
              <Label>Wrap-up</Label>
              <Textarea
                value={wrapUp}
                onChange={(e) => setWrapUp(e.target.value)}
                rows={4}
              />
            </div>
            <div className="space-y-2">
              <Label>Capstone</Label>
              <Textarea
                value={capstone}
                onChange={(e) => setCapstone(e.target.value)}
                rows={4}
              />
            </div>
          </div>
        </>
      ) : null}

      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={busy} onClick={() => void save()}>
          {busy ? (
            <>
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              Saving…
            </>
          ) : (
            'Save lesson'
          )}
        </Button>
        {savedAt ? (
          <span className="text-xs text-ink-muted">Saved {savedAt}</span>
        ) : null}
      </div>
    </div>
  );
}
