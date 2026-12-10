/**
 * Course media (chapter header images, figures, narration audio) in the
 * private S3 bucket. Browsers upload with a presigned PUT; content references
 * the app path `/api/courses/{courseId}/media/{fileId}`, which checks access
 * and redirects to a short-lived presigned GET.
 *
 * Keys: tenants/{tenantId}/courses/{courseId}/media/{fileId}
 */
import { randomUUID } from 'node:crypto';

import { ApiError } from '@/lib/api/errors';
import { tenantIdForCourse } from '@/lib/authz/authorize';
import { fetchActiveSectionIdsForStudentDefiner } from '@/lib/db/bookWriteDefiners';
import { fetchSectionRowsForCourse } from '@/lib/db/entityScopedReads';
import type { AuthUserRef } from '@/lib/getOrCreateUser';
import { assertCanManageCourse } from '@/lib/knowledge/access';
import {
  getMaterialObjectPresignedPutUrl,
  getMaterialObjectPresignedUrl,
  isS3Configured,
  tenantObjectKey,
} from '@/lib/knowledge/storage';

const MB = 1024 * 1024;

/** Allowed types → file extension. No SVG: it can carry script. */
export const COURSE_MEDIA_TYPES: Record<string, { ext: string; kind: 'image' | 'audio' }> = {
  'image/png': { ext: 'png', kind: 'image' },
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio' },
  'audio/mp4': { ext: 'm4a', kind: 'audio' },
  'audio/x-m4a': { ext: 'm4a', kind: 'audio' },
  'audio/aac': { ext: 'aac', kind: 'audio' },
  'audio/wav': { ext: 'wav', kind: 'audio' },
  'audio/ogg': { ext: 'ogg', kind: 'audio' },
  'audio/webm': { ext: 'webm', kind: 'audio' },
};

export const COURSE_MEDIA_MAX_BYTES = { image: 15 * MB, audio: 200 * MB } as const;

/** `<input accept>` values for the editor. */
export const COURSE_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
export const COURSE_AUDIO_ACCEPT = '.mp3,.m4a,.aac,.wav,.ogg,.webm,audio/*';

/** `{uuid}.{ext}` — the only file ids the media route will serve. */
const FILE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$/;

export function isCourseMediaFileId(fileId: string): boolean {
  return FILE_ID_RE.test(fileId);
}

/** App path stored in chapter content (no basePath; the player adds it). */
export function courseMediaPath(courseId: string, fileId: string): string {
  return `/api/courses/${courseId}/media/${fileId}`;
}

function mediaKey(tenantId: string, courseId: string, fileId: string): string {
  return tenantObjectKey(tenantId, 'courses', courseId, 'media', fileId);
}

export async function beginCourseMediaUpload(
  user: AuthUserRef,
  courseId: string,
  input: { contentType: string; byteSize: number },
): Promise<{ uploadUrl: string; url: string; contentType: string }> {
  const course = await assertCanManageCourse(user, courseId);
  if (!course.workspaceId) throw ApiError.badRequest('Course has no workspace');
  if (!isS3Configured()) throw ApiError.badRequest('File storage is not configured');

  const contentType = input.contentType.toLowerCase().split(';')[0].trim();
  const type = COURSE_MEDIA_TYPES[contentType];
  if (!type) {
    throw ApiError.badRequest('Use a PNG, JPEG, WebP or GIF image, or an MP3/M4A/WAV/OGG audio file');
  }
  const max = COURSE_MEDIA_MAX_BYTES[type.kind];
  if (input.byteSize > max) {
    throw ApiError.badRequest(`File is too large (max ${max / MB} MB for ${type.kind})`);
  }

  const fileId = `${randomUUID()}.${type.ext}`;
  const uploadUrl = await getMaterialObjectPresignedPutUrl({
    key: mediaKey(course.workspaceId, courseId, fileId),
    contentType,
  });
  return { uploadUrl, url: courseMediaPath(courseId, fileId), contentType };
}

/** Course staff, or a student in an active section of the course. */
async function assertCanViewCourseMedia(user: AuthUserRef, courseId: string): Promise<string> {
  try {
    const course = await assertCanManageCourse(user, courseId);
    if (course.workspaceId) return course.workspaceId;
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 403) throw err;
  }
  const [courseSections, enrolled] = await Promise.all([
    fetchSectionRowsForCourse(courseId),
    fetchActiveSectionIdsForStudentDefiner(user.id),
  ]);
  const enrolledSet = new Set(enrolled);
  if (!courseSections.some((s) => enrolledSet.has(s.id))) {
    throw ApiError.notFound('Media not found');
  }
  const tenantId = await tenantIdForCourse(courseId);
  if (!tenantId) throw ApiError.notFound('Media not found');
  return tenantId;
}

/** Presigned GET for a media file the user may view. */
export async function courseMediaRedirectUrl(
  user: AuthUserRef,
  courseId: string,
  fileId: string,
): Promise<string> {
  if (!isCourseMediaFileId(fileId)) throw ApiError.notFound('Media not found');
  const tenantId = await assertCanViewCourseMedia(user, courseId);
  // An hour covers a long narration; seeking re-requests the same URL.
  const url = await getMaterialObjectPresignedUrl(mediaKey(tenantId, courseId, fileId), 3600);
  if (!url) throw ApiError.notFound('Media not found');
  return url;
}
