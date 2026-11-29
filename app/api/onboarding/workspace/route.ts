import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { readJsonBody } from '@/lib/api/readJsonBody';
import { extractRequestMeta, logAudit } from '@/lib/audit';
import { getOrCreateUser } from '@/lib/getOrCreateUser';
import { listBoundWorkspaceIds } from '@/lib/authz/gates';
import { sendWelcomeTeacherEmail } from '@/lib/email/onboarding';
import {
  ACTIVE_WORKSPACE_COOKIE,
  FREE_TRIAL_DAYS,
  grantWorkspaceCompAccess,
  personalCreatorSlug,
  provisionWorkspace,
} from '@/lib/workspace';

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  path: z.enum(['teach', 'department']),
  name: z.string().min(1).max(120).optional(),
  departmentName: z.string().min(1).max(120).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getOrCreateUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = bodySchema.safeParse(await readJsonBody(req));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  // Onboarding is a one-time step. Anyone who already teaches somewhere goes
  // back to the dashboard router (also stops minting fresh trials).
  if ((await listBoundWorkspaceIds(user.id)).length > 0) {
    return NextResponse.json(
      { error: 'You already have a workspace.', code: 'already_onboarded', redirectTo: '/dashboard' },
      { status: 409 },
    );
  }

  const isTeach = parsed.data.path === 'teach';
  const displayName =
    parsed.data.departmentName?.trim() ||
    parsed.data.name?.trim() ||
    (isTeach
      ? [user.firstName, user.lastName].filter(Boolean).join(' ') ||
        'My workspace'
      : 'Department workspace');

  const slug = isTeach
    ? personalCreatorSlug(user.id)
    : `dept-${user.id.slice(0, 8)}-${Date.now().toString(36)}`;

  const { workspace, created } = await provisionWorkspace({
    slug,
    name: isTeach ? `${displayName} (Creator)` : displayName,
    type: isTeach ? 'creator' : 'department',
    ownerUserId: user.id,
    actorUserId: user.id,
    actorClerkId: user.clerkId,
  });

  // Every self-serve workspace starts on a free trial so a new professor can
  // build and teach right away (Creator would otherwise start `incomplete`
  // and be blocked until billing). Only a brand-new workspace gets one.
  let trialEndsAt: Date | null = null;
  if (created) {
    ({ periodEnd: trialEndsAt } = await grantWorkspaceCompAccess({
      workspaceId: workspace.id,
      days: FREE_TRIAL_DAYS,
    }));
  }

  // Authority is role_bindings (owner written by provisionWorkspace). Global
  // STUDENT/PROFESSOR shells are no longer promoted on onboarding.

  const meta = extractRequestMeta(req);
  await logAudit({
    actorUserId: user.id,
    actorClerkId: user.clerkId,
    action: 'onboarding.workspace',
    targetType: 'workspace',
    targetId: workspace.id,
    tenantId: workspace.id,
    metadata: {
      path: parsed.data.path,
      slug: workspace.slug,
      trialEndsAt: trialEndsAt?.toISOString() ?? null,
    },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  if (created) {
    await sendWelcomeTeacherEmail({
      email: user.email,
      firstName: user.firstName,
      trialEndsAt,
    });
  }

  const res = NextResponse.json({
    success: true,
    workspace: { id: workspace.id, slug: workspace.slug, name: workspace.name },
    redirectTo: '/dashboard/professor',
  });
  res.cookies.set(ACTIVE_WORKSPACE_COOKIE, workspace.id, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
