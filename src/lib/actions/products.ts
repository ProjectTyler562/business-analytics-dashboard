"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fieldErrors, formFields, productSchema } from "@/lib/validation";
import { dbError, invalid, parseActionId, type ActionResult } from "./shared";
import { readOnlyRefusal } from "@/lib/read-only";

const FIELDS = ["sku", "name", "categoryId", "price", "cost", "isActive"] as const;
const SKU_TAKEN: ActionResult = invalid({ sku: ["Another product already uses this SKU"] });
const NO_CATEGORY: ActionResult = invalid({ categoryId: ["That category no longer exists"] });

/**
 * Create or update a product. `id` is bound on the client with
 * saveProduct.bind(null, id), so the form can't send a different one.
 */
export async function saveProduct(id: number | null, formData: FormData): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const parsed = productSchema.safeParse(formFields(formData, FIELDS));
  if (!parsed.success) return invalid(fieldErrors(parsed.error));
  const p = parsed.data;

  let createdId: number | null = null;
  try {
    if (id === null) {
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO products (sku, name, category_id, price, cost, is_active)
        VALUES (${p.sku}, ${p.name}, ${p.categoryId}, ${p.price}, ${p.cost}, ${p.isActive})
        RETURNING id
      `;
      createdId = row.id;
    } else {
      const productId = parseActionId(id);
      if (!productId) return { ok: false, message: "Product not found." };
      const updated = await sql`
        UPDATE products
        SET sku = ${p.sku}, name = ${p.name}, category_id = ${p.categoryId},
            price = ${p.price}, cost = ${p.cost}, is_active = ${p.isActive}, updated_at = now()
        WHERE id = ${productId}
      `;
      if (updated.count === 0) return { ok: false, message: "This product was deleted by someone else." };
    }
  } catch (e) {
    return dbError(e, { unique: SKU_TAKEN, foreignKey: NO_CATEGORY });
  }

  // Price changes affect only future orders (order_items keeps the sale
  // price), but names and categories show up everywhere, so refresh it all.
  revalidatePath("/", "layout");
  if (createdId !== null) redirect(`/products/${createdId}?notice=created`);
  return { ok: true, message: "Product saved." };
}

/**
 * Delete a product that has never been sold. Sold products are referenced by
 * order history (ON DELETE RESTRICT), so they are deactivated instead.
 */
export async function deleteProduct(id: number): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const productId = parseActionId(id);
  if (!productId) return { ok: false, message: "Product not found." };
  try {
    await sql`DELETE FROM products WHERE id = ${productId}`;
  } catch (e) {
    return dbError(e, {
      foreignKey: { ok: false, message: "This product has sales history, so it can't be deleted. Mark it inactive instead." },
    });
  }
  revalidatePath("/", "layout");
  redirect("/products?notice=deleted");
}

export async function setProductActive(id: number, isActive: boolean): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const productId = parseActionId(id);
  if (!productId || typeof isActive !== "boolean") return { ok: false, message: "Product not found." };
  try {
    await sql`UPDATE products SET is_active = ${isActive}, updated_at = now() WHERE id = ${productId}`;
  } catch (e) {
    return dbError(e);
  }
  revalidatePath("/", "layout");
  return { ok: true, message: isActive ? "Product reactivated." : "Product marked inactive. It stays in past orders and reports." };
}
