import { z } from "zod";

/**
 * Input validation for every create/update form.
 *
 * Server Actions are public HTTP endpoints, so anything can be posted to them,
 * not just what our forms send. Every action parses its FormData through one
 * of these schemas before touching the database. The database CHECK
 * constraints are the second line of defense; these give friendly messages.
 *
 * Money stays a string like "12.50" all the way to Postgres NUMERIC, so it is
 * never rounded through a JavaScript float.
 */

const text = (label: string, max = 100) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const id = (label: string) =>
  z.coerce
    .number({ error: `Choose a ${label}` })
    .int(`Choose a ${label}`)
    .positive(`Choose a ${label}`);

const money = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .transform((v) => v.replace(/^\$/, "").replaceAll(",", ""))
    .pipe(
      z
        .string()
        .min(1, `${label} is required`)
        .regex(/^\d{1,7}(\.\d{1,2})?$/, `${label} must be a dollar amount like 4.50`),
    );

const isoDate = z
  .string({ error: "Date is required" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required")
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "Not a valid date");

export const ORDER_STATUSES = {
  completed: "Completed",
  pending: "Pending",
  refunded: "Refunded",
  cancelled: "Cancelled",
} as const;
export type OrderStatus = keyof typeof ORDER_STATUSES;

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export const productSchema = z
  .object({
    sku: z
      .string({ error: "SKU is required" })
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{3,20}$/, "SKU must be 3–20 letters, numbers or dashes"),
    name: text("Name", 120),
    categoryId: id("category"),
    price: money("Price"),
    cost: money("Cost"),
    // An unchecked checkbox is simply missing from FormData.
    isActive: z
      .string()
      .optional()
      .transform((v) => v === "on" || v === "true"),
  })
  .refine((p) => Number(p.cost) <= Number(p.price), {
    path: ["cost"],
    message: "Cost can't be higher than the price",
  });
export type ProductInput = z.infer<typeof productSchema>;

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
export const customerSchema = z.object({
  firstName: text("First name", 60),
  lastName: text("Last name", 60),
  email: z
    .string({ error: "Email is required" })
    .trim()
    .min(1, "Email is required")
    .pipe(z.email("Enter a valid email address").max(254)),
  city: optionalText(80),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[A-Z]{2}$/.test(v), "Use a 2-letter state code, like WA"),
});
export type CustomerInput = z.infer<typeof customerSchema>;

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
export const MAX_LINE_QUANTITY = 999;

const lineItem = z.object({
  productId: id("product"),
  quantity: z.coerce
    .number({ error: "Enter a quantity" })
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1")
    .max(MAX_LINE_QUANTITY, `Quantity can be at most ${MAX_LINE_QUANTITY}`),
});

export const orderSchema = z.object({
  customerId: id("customer"),
  orderDate: isoDate,
  status: z.enum(Object.keys(ORDER_STATUSES) as [OrderStatus, ...OrderStatus[]], { error: "Choose a status" }),
  channel: z.enum(["online", "in_store"], { error: "Choose a channel" }),
  items: z
    .array(lineItem)
    .min(1, "Add at least one product")
    .max(50, "An order can have at most 50 lines")
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, {
      message: "Each product can appear only once. Change the quantity instead.",
    }),
});
export type OrderInput = z.infer<typeof orderSchema>;

// ---------------------------------------------------------------------------
// FormData helpers
// ---------------------------------------------------------------------------
type Fields = Record<string, string | undefined>;

/** Plain string fields from FormData (files and repeats are ignored). */
export function formFields(formData: FormData, names: readonly string[]): Fields {
  const out: Fields = {};
  for (const name of names) {
    const v = formData.get(name);
    if (typeof v === "string") out[name] = v;
  }
  return out;
}

/** Line items arrive as repeated `productId` / `quantity` fields, in order. */
export function orderFields(formData: FormData) {
  const productIds = formData.getAll("productId");
  const quantities = formData.getAll("quantity");
  return {
    ...formFields(formData, ["customerId", "orderDate", "status", "channel"]),
    items: productIds.map((productId, i) => ({ productId, quantity: quantities[i] })),
  };
}

export type FieldErrors = Record<string, string[] | undefined>;

/** Flatten Zod issues to { field: [messages] }, with form-level errors under "_form". */
export function fieldErrors(error: z.ZodError): FieldErrors {
  const flat = z.flattenError(error);
  const errors: FieldErrors = { ...flat.fieldErrors };
  if (flat.formErrors.length) errors._form = flat.formErrors;
  return errors;
}
