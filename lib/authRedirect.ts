/**
 * Where to send someone around sign-in / sign-up. Edge-safe (used by
 * middleware), no DB imports.
 */
import { appPath, withBasePath } from '@/lib/basePath';

/** Auth pages: never a valid "return to" target (would loop). */
const AUTH_PAGES = ['/login', '/signup'];

function isAuthPage(path: string): boolean {
  return AUTH_PAGES.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`));
}

/**
 * Turn a `redirect_url` value into a safe in-app path (no basePath), or null.
 * Accepts a relative path or an absolute URL on `origin`. Rejects other
 * origins, protocol-relative URLs and auth pages.
 */
export function safeAppRedirectPath(
  raw: string | null | undefined,
  origin: string,
): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      return null;
    }
    if (url.origin !== origin) return null;
    candidate = `${url.pathname}${url.search}${url.hash}`;
  }

  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return null;
  }
  const path = appPath(candidate);
  if (isAuthPage(path)) return null;
  return path;
}

/** `/login?redirect_url=…` that returns to `path` (+ query) after sign-in. */
export function loginUrlReturningTo(path: string, search = ''): string {
  if (path === '/' || isAuthPage(path)) return '/login';
  const back = withBasePath(path) + search;
  return `/login?${new URLSearchParams({ redirect_url: back }).toString()}`;
}

/** Same as loginUrlReturningTo, for people who don't have an account yet. */
export function signupUrlReturningTo(path: string, search = ''): string {
  return loginUrlReturningTo(path, search).replace(/^\/login/, '/signup');
}
