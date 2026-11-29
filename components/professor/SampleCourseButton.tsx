'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api/client';
import { appPath } from '@/lib/basePath';

/** One click: a ready-made course with a reading and a hidden quiz to explore. */
export function SampleCourseButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/professor/sample-course', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.redirectTo) {
        setError(data.error || 'Could not create the sample course');
        return;
      }
      router.push(appPath(data.redirectTo as string));
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" onClick={create} disabled={busy}>
        {busy ? 'Setting up the sample…' : 'Or explore a sample course first'}
      </Button>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
