"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { customerSchema, fieldErrors, formFields } from "@/lib/validation";
import { dbError, invalid, parseActionId, type ActionResult } from "./shared";
import { readOnlyRefusal } from "@/lib/read-only";

const FIELDS = ["firstName", "lastName", "email", "city", "state"] as const;
const EMAIL_TAKEN: ActionResult = invalid({ email: ["Another customer already uses this email"] });

export async function saveCustomer(id: number | null, formData: FormData): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const parsed = customerSchema.safeParse(formFields(formData, FIELDS));
  if (!parsed.success) return invalid(fieldErrors(parsed.error));
  const c = parsed.data;

  let createdId: number | null = null;
  try {
    if (id === null) {
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO customers (first_name, last_name, email, city, state)
        VALUES (${c.firstName}, ${c.lastName}, ${c.email}, ${c.city}, ${c.state})
        RETURNING id
      `;
      createdId = row.id;
    } else {
      const customerId = parseActionId(id);
      if (!customerId) return { ok: false, message: "Customer not found." };
      const updated = await sql`
        UPDATE customers
        SET first_name = ${c.firstName}, last_name = ${c.lastName}, email = ${c.email},
            city = ${c.city}, state = ${c.state}, updated_at = now()
        WHERE id = ${customerId}
      `;
      if (updated.count === 0) return { ok: false, message: "This customer was deleted by someone else." };
    }
  } catch (e) {
    // The unique index is on lower(email), so Ann@x.com and ann@x.com collide.
    return dbError(e, { unique: EMAIL_TAKEN });
  }

  revalidatePath("/", "layout");
  if (createdId !== null) redirect(`/customers/${createdId}?notice=created`);
  return { ok: true, message: "Customer saved." };
}

/** Customers with orders can't be deleted: their orders would lose their owner. */
export async function deleteCustomer(id: number): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const customerId = parseActionId(id);
  if (!customerId) return { ok: false, message: "Customer not found." };
  try {
    await sql`DELETE FROM customers WHERE id = ${customerId}`;
  } catch (e) {
    return dbError(e, {
      foreignKey: { ok: false, message: "This customer has orders, so they can't be deleted. Delete their orders first." },
    });
  }
  revalidatePath("/", "layout");
  redirect("/customers?notice=deleted");
}
