import type { ActionResult } from "@/lib/actions/shared";

/**
 * Read-only demo mode. Set READ_ONLY_DEMO=true to let people browse every
 * page while create, edit and delete are turned off.
 *
 * Two layers, on purpose:
 *  - The UI hides the buttons and locks the forms (a convenience).
 *  - Every Server Action that changes data calls readOnlyRefusal() first
 *    (the real protection), so a hand-crafted request is refused too.
 *
 * Read on the server only. Pages that render at build time pick up the value
 * when you run `next build`, so redeploy after changing it; the actions read
 * it on every request, so they're always correct.
 */
export function isReadOnly(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.READ_ONLY_DEMO?.trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

export const READ_ONLY_MESSAGE = "This is a read-only demo, so changes are turned off.";

/** Returns a refusal when read-only mode is on, or null when changes are allowed. */
export function readOnlyRefusal(env?: Record<string, string | undefined>): ActionResult | null {
  return isReadOnly(env) ? { ok: false, message: READ_ONLY_MESSAGE } : null;
}
