/** Browser helper: upload a chapter image/audio file straight to S3. */
import { apiFetch } from '@/lib/api/client';

export async function uploadCourseMedia(
  courseId: string,
  file: File,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const contentType = file.type || guessType(file.name);
  const begin = await apiFetch(`/api/professor/courses/${courseId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType, byteSize: file.size }),
  });
  const data = await begin.json().catch(() => ({}));
  if (!begin.ok) return { ok: false, error: data.error || 'Could not start upload' };
  try {
    const put = await fetch(data.uploadUrl as string, {
      method: 'PUT',
      headers: { 'Content-Type': data.contentType as string },
      body: file,
    });
    if (!put.ok) return { ok: false, error: `Storage upload failed (${put.status})` };
  } catch {
    return { ok: false, error: 'Browser blocked the storage upload — refresh and try again' };
  }
  return { ok: true, url: data.url as string };
}

function guessType(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return (
    {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
      wav: 'audio/wav',
      ogg: 'audio/ogg',
      webm: 'audio/webm',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
    }[ext] ?? 'application/octet-stream'
  );
}
