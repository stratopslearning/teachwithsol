'use client';

import { apiFetch } from '@/lib/api/client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Rename the course (shown to students everywhere the course appears). */
export function CourseTitleCard({
  courseId,
  initialTitle,
}: {
  courseId: string;
  initialTitle: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [saved, setSaved] = useState(initialTitle);
  const [busy, setBusy] = useState(false);
  const trimmed = title.trim();

  async function save() {
    if (!trimmed) {
      toast.error('Course title is required');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/professor/courses/${courseId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not rename course');
      setSaved(trimmed);
      setTitle(trimmed);
      toast.success('Course renamed');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not rename course');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card/40 p-5">
      <h2 className="text-sm font-medium text-foreground">Course title</h2>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="min-w-[16rem] flex-1 space-y-1.5">
          <Label htmlFor="course-title" className="sr-only">
            Course title
          </Label>
          <Input
            id="course-title"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <Button type="submit" size="sm" disabled={busy || !trimmed || trimmed === saved}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </form>
    </section>
  );
}
