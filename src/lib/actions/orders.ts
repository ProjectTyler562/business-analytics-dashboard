"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fieldErrors, orderFields, orderSchema } from "@/lib/validation";
import { ActionError, dbError, invalid, parseActionId, type ActionResult } from "./shared";
import { readOnlyRefusal } from "@/lib/read-only";

/**
 * Create or update an order and its line items in ONE transaction: either the
 * order and all of its lines are saved, or nothing is.
 *
 * Prices are never taken from the form. Each line's unit_price and unit_cost
 * are read from the products table on the server at the moment the product is
 * added. A line that was already on the order keeps the price it was sold at,
 * even if the product's price has changed since, so editing an old order
 * can't silently rewrite historical revenue.
 */
export async function saveOrder(id: number | null, formData: FormData): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const parsed = orderSchema.safeParse(orderFields(formData));
  if (!parsed.success) return invalid(fieldErrors(parsed.error));
  const o = parsed.data;
  const orderId = id === null ? null : parseActionId(id);
  if (id !== null && !orderId) return { ok: false, message: "Order not found." };

  const productIds = o.items.map((i) => i.productId);
  const quantities = o.items.map((i) => i.quantity);

  let savedId: number;
  try {
    savedId = await sql.begin(async (tx) => {
      let target: number;
      if (orderId === null) {
        const [row] = await tx<{ id: number }[]>`
          INSERT INTO orders (customer_id, order_date, status, channel)
          VALUES (${o.customerId}, ${o.orderDate}, ${o.status}, ${o.channel})
          RETURNING id
        `;
        target = row.id;
      } else {
        const updated = await tx`
          UPDATE orders
          SET customer_id = ${o.customerId}, order_date = ${o.orderDate},
              status = ${o.status}, channel = ${o.channel}, updated_at = now()
          WHERE id = ${orderId}
        `;
        if (updated.count === 0) throw new ActionError({ ok: false, message: "This order was deleted by someone else." });
        target = orderId;
      }

      // Products that are new to this order must exist and be active.
      // Lines already on the order may keep an inactive product.
      const unavailable = await tx<{ id: number; name: string | null }[]>`
        SELECT i.id, p.name
        FROM unnest(${productIds}::int[]) AS i(id)
        LEFT JOIN products p ON p.id = i.id
        WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = ${target} AND oi.product_id = i.id)
          AND (p.id IS NULL OR NOT p.is_active)
      `;
      if (unavailable.length > 0) {
        const names = unavailable.map((u) => u.name ?? `#${u.id}`).join(", ");
        throw new ActionError(invalid({ items: [`Not available for new orders: ${names}`] }));
      }

      // Remove lines that are no longer on the order...
      await tx`
        DELETE FROM order_items
        WHERE order_id = ${target} AND product_id <> ALL(${productIds}::int[])
      `;
      // ...then add new lines at today's price, and update quantities on
      // existing lines without touching their captured price.
      await tx`
        INSERT INTO order_items (order_id, product_id, quantity, unit_price, unit_cost)
        SELECT ${target}, p.id, i.quantity, p.price, p.cost
        FROM unnest(${productIds}::int[], ${quantities}::int[]) AS i(product_id, quantity)
        JOIN products p ON p.id = i.product_id
        ON CONFLICT (order_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity
      `;
      return target;
    });
  } catch (e) {
    if (e instanceof ActionError) return e.result;
    return dbError(e, { foreignKey: invalid({ customerId: ["That customer no longer exists"] }) });
  }

  revalidatePath("/", "layout");
  if (orderId === null) redirect(`/orders/${savedId}?notice=created`);
  return { ok: true, message: "Order saved." };
}

/** Deleting an order also deletes its line items (ON DELETE CASCADE). */
export async function deleteOrder(id: number): Promise<ActionResult> {
  const refused = readOnlyRefusal();
  if (refused) return refused;
  const orderId = parseActionId(id);
  if (!orderId) return { ok: false, message: "Order not found." };
  try {
    await sql`DELETE FROM orders WHERE id = ${orderId}`;
  } catch (e) {
    return dbError(e);
  }
  revalidatePath("/", "layout");
  redirect("/orders?notice=deleted");
}
