import type { FieldErrors } from "@/lib/validation";

/**
 * What every Server Action sends back to its form. Only UI-shaped data goes
 * over the wire: a message and per-field errors, never raw database errors.
 */
export type ActionResult = { ok: true; message: string } | { ok: false; message: string; errors?: FieldErrors };

export const invalid = (errors: FieldErrors): ActionResult => ({
  ok: false,
  message: "Please fix the highlighted fields.",
  errors,
});

/**
 * Postgres error codes we expect and can explain to a user. A delete blocked
 * by an ON DELETE RESTRICT key raises 23001 (restrict_violation), not 23503,
 * so both count as "still referenced".
 */
const PG = { uniqueViolation: "23505", foreignKeyViolation: "23503", restrictViolation: "23001", checkViolation: "23514" } as const;

type PgError = { code: string; constraint_name?: string };
const isPgError = (e: unknown): e is PgError =>
  typeof e === "object" && e !== null && typeof (e as PgError).code === "string" && /^\d{2}[0-9A-Z]{3}$/.test((e as PgError).code);

/**
 * Turn a database error into a friendly result. Constraints back up the Zod
 * validation (and handle races, like two people saving the same SKU at once),
 * so we map the ones a user can cause. Anything else is logged on the server
 * and the user sees a generic message, with no internal details leaked.
 */
export function dbError(
  e: unknown,
  known: { unique?: ActionResult; foreignKey?: ActionResult } = {},
): ActionResult {
  if (isPgError(e)) {
    if (e.code === PG.uniqueViolation && known.unique) return known.unique;
    if ((e.code === PG.foreignKeyViolation || e.code === PG.restrictViolation) && known.foreignKey) return known.foreignKey;
    if (e.code === PG.checkViolation) return { ok: false, message: "Some values aren't allowed. Check the form and try again." };
  }
  console.error("Database error in server action:", e);
  return { ok: false, message: "Something went wrong saving your changes. Please try again." };
}

/** Thrown inside a transaction to abort it with a user-facing result. */
export class ActionError extends Error {
  constructor(public result: ActionResult) {
    super(result.message);
  }
}

export function parseActionId(id: unknown): number | null {
  return typeof id === "number" && Number.isInteger(id) && id > 0 ? id : null;
}
