/**
 * Feature flags.
 *
 * Flags are read from `process.env` and are safe to use from both server and
 * client code because `NEXT_PUBLIC_*` vars are inlined at build time.
 *
 * Defaults are chosen so the platform behaves as if the flag is OFF when the
 * env var is unset: production toggles are then a single env change, not a
 * code change.
 */

/**
 * When false, the Stripe paywall is fully bypassed:
 *   - middleware does not redirect unpaid students to `/payment`
 *   - server helpers (`requirePayment`) skip the paid check
 *   - the student enrollment API does not gate on `paid`
 *   - the `/payment` page redirects to the student dashboard
 *   - Navbar / Hero / Sidebar treat every signed-in student as entitled
 *
 * The Stripe code paths (`/api/stripe/*`, webhook idempotency, schema columns,
 * admin bulk import) remain wired so flipping this back on does not require a
 * data migration.
 */
export function paymentsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_PAYMENTS_ENABLED === "true";
}

/** Stripe checkout for Creator/Business workspaces (teaching subscriptions). */
export function workspaceBillingEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_WORKSPACE_BILLING_ENABLED === "true") return true;
  return paymentsEnabled();
}

/**
 * Canvas-like course LMS shell (Home, Modules, … Settings).
 * Default ON; set NEXT_PUBLIC_COURSE_LMS_SHELL=false to keep legacy hub tabs.
 */
export function courseLmsShellEnabled(): boolean {
  const v = process.env.NEXT_PUBLIC_COURSE_LMS_SHELL;
  if (v === "false" || v === "0") return false;
  return true;
}

/**
 * Is this user entitled to use student-paid features?
 *
 * - When payments are disabled (flag off), every authenticated student is
 *   entitled regardless of the `paid` column.
 * - When payments are enabled, behavior matches the `paid` column.
 */
export function isStudentEntitled(user: { paid?: boolean | null }): boolean {
  if (!paymentsEnabled()) return true;
  return Boolean(user.paid);
}
