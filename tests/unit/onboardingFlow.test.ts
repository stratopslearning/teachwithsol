import { describe, expect, it } from 'vitest';

import { loginUrlReturningTo, safeAppRedirectPath, signupUrlReturningTo } from '@/lib/authRedirect';
import { BASE_PATH } from '@/lib/basePath';
import { buildTeacherHomeChecklist } from '@/lib/professor/teacherHomeChecklist';
import { evaluateTeachingEntitlement, type EntitlementSnapshot } from '@/lib/workspace/entitlement';

const ORIGIN = 'https://app.example.test';

describe('post-auth redirects', () => {
  it('login link returns to the page (with query) the visitor asked for', () => {
    const url = loginUrlReturningTo('/student/claim', '?token=abc');
    const back = new URLSearchParams(url.split('?')[1]).get('redirect_url');
    expect(url.startsWith('/login?')).toBe(true);
    expect(back).toBe(`${BASE_PATH}/student/claim?token=abc`);
    expect(signupUrlReturningTo('/student/claim', '?token=abc').startsWith('/signup?')).toBe(true);
  });

  it('does not ask to come back to / or to the auth pages', () => {
    expect(loginUrlReturningTo('/')).toBe('/login');
    expect(loginUrlReturningTo('/login')).toBe('/login');
  });

  it('accepts same-origin paths and URLs, strips basePath', () => {
    expect(safeAppRedirectPath(`${BASE_PATH}/staff/claim?token=x`, ORIGIN)).toBe('/staff/claim?token=x');
    expect(safeAppRedirectPath(`${ORIGIN}${BASE_PATH}/dashboard/professor`, ORIGIN)).toBe('/dashboard/professor');
  });

  it('rejects other origins, protocol-relative URLs, scripts and auth pages', () => {
    for (const bad of [
      'https://evil.test/dashboard',
      '//evil.test/x',
      '/\\evil.test',
      'javascript:alert(1)',
      `${BASE_PATH}/login`,
      `${BASE_PATH}/signup?redirect_url=/x`,
      '',
      null,
    ]) {
      expect(safeAppRedirectPath(bad, ORIGIN), String(bad)).toBeNull();
    }
  });
});

describe('teacher getting-started checklist', () => {
  it('a brand-new professor starts at "Create your course"', () => {
    const steps = buildTeacherHomeChecklist({
      firstCourseId: null,
      hasMaterials: false,
      hasAssignedQuiz: false,
      hasStudent: false,
    });
    expect(steps.map((s) => s.id)).toEqual(['course', 'materials', 'quiz', 'students']);
    expect(steps.every((s) => !s.done)).toBe(true);
    expect(steps[0]!.href).toBe('/dashboard/professor/courses');
  });

  it('links go inside the first course, and "students" needs a real student', () => {
    const steps = buildTeacherHomeChecklist({
      firstCourseId: 'c1',
      hasMaterials: true,
      hasAssignedQuiz: true,
      hasStudent: false,
    });
    expect(steps.find((s) => s.id === 'materials')!.href).toBe('/dashboard/professor/materials/c1');
    expect(steps.find((s) => s.id === 'quiz')!.href).toBe('/dashboard/professor/authoring/c1');
    expect(steps.find((s) => s.id === 'students')!.done).toBe(false);
  });
});

describe('free trial entitlement', () => {
  const base: EntitlementSnapshot = {
    workspace_exists: true,
    workspace_status: 'trial',
    workspace_type: 'creator',
    license_status: 'trialing',
    billing_provider: 'stripe',
    stripe_subscription_id: null,
    period_end: null,
  };
  const day = 86_400_000;

  it('an open trial allows teaching', () => {
    expect(evaluateTeachingEntitlement({ ...base, period_end: new Date(Date.now() + 5 * day) }).ok).toBe(true);
  });

  it('a fresh unpaid creator license (incomplete) is still blocked', () => {
    const r = evaluateTeachingEntitlement({ ...base, license_status: 'incomplete' });
    expect(r.ok).toBe(false);
  });

  it('an ended trial says so, not "pilot ended"', () => {
    const r = evaluateTeachingEntitlement({ ...base, period_end: new Date(Date.now() - day) });
    expect(r).toMatchObject({ ok: false, code: 'billing_required' });
    expect(!r.ok && r.reason).toMatch(/free trial has ended/i);

    const dept = evaluateTeachingEntitlement({
      ...base,
      workspace_type: 'department',
      billing_provider: 'manual',
      period_end: new Date(Date.now() - day),
    });
    expect(dept).toMatchObject({ ok: false, code: 'license_inactive' });
    expect(!dept.ok && dept.reason).toMatch(/free trial has ended/i);
  });
});
