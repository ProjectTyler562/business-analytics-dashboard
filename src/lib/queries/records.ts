import { sql } from "@/lib/db";
import { likePattern, PAGE_SIZE, type ListParams } from "@/lib/list-params";
import type { OrderStatus } from "@/lib/validation";

/**
 * Read queries for the Products, Customers and Orders screens.
 *
 * Sorting: the URL picks a sort *key*; each key maps to a fixed SQL fragment
 * here, so user input never becomes SQL text. Search terms are bound
 * parameters. `count(*) OVER ()` returns the total row count alongside one
 * page of rows, so pagination needs a single query.
 */

const direction = (dir: "asc" | "desc") => (dir === "desc" ? sql`DESC` : sql`ASC`);
const offset = (page: number) => (page - 1) * PAGE_SIZE;

export type Page<T> = { rows: T[]; total: number };

function toPage<T extends { totalCount: number }>(rows: readonly T[]): Page<Omit<T, "totalCount">> {
  return {
    total: rows[0]?.totalCount ?? 0,
    rows: rows.map(({ totalCount: _, ...row }) => row),
  };
}

// ---------------------------------------------------------------------------
// Shared form options
// ---------------------------------------------------------------------------
export type CategoryOption = { id: number; name: string };
export type ProductOption = { id: number; name: string; sku: string; price: number; isActive: boolean };
export type CustomerOption = { id: number; name: string; email: string };

export async function getCategories(): Promise<CategoryOption[]> {
  return [...(await sql<CategoryOption[]>`SELECT id, name FROM categories ORDER BY name`)];
}

export async function getProductOptions(): Promise<ProductOption[]> {
  return [
    ...(await sql<ProductOption[]>`
      SELECT id, name, sku, price::float8 AS price, is_active AS "isActive"
      FROM products ORDER BY name
    `),
  ];
}

export async function getCustomerOptions(): Promise<CustomerOption[]> {
  return [
    ...(await sql<CustomerOption[]>`
      SELECT id, first_name || ' ' || last_name AS name, email
      FROM customers ORDER BY last_name, first_name
    `),
  ];
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export const PRODUCT_SORTS = ["name", "sku", "category", "price", "margin", "units"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export type ProductListRow = {
  id: number;
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  isActive: boolean;
  units: number;
};

export async function listProducts(p: ListParams<ProductSort> & { status: "all" | "active" | "inactive" }) {
  const orderBy = {
    name: sql`p.name`,
    sku: sql`p.sku`,
    category: sql`c.name`,
    price: sql`p.price`,
    margin: sql`(p.price - p.cost) / NULLIF(p.price, 0)`,
    units: sql`units`,
  }[p.sort];
  const rows = await sql<(ProductListRow & { totalCount: number })[]>`
    SELECT p.id, p.sku, p.name, c.name AS category,
           p.price::float8 AS price, p.cost::float8 AS cost, p.is_active AS "isActive",
           coalesce(s.units, 0)::int AS units,
           count(*) OVER ()::int AS "totalCount"
    FROM products p
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN (
      SELECT oi.product_id, sum(oi.quantity) AS units
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status = 'completed'
      GROUP BY oi.product_id
    ) s ON s.product_id = p.id
    WHERE true
      ${p.q ? sql`AND (p.name ILIKE ${likePattern(p.q)} OR p.sku ILIKE ${likePattern(p.q)})` : sql``}
      ${p.status === "all" ? sql`` : sql`AND p.is_active = ${p.status === "active"}`}
    ORDER BY ${orderBy} ${direction(p.dir)} NULLS LAST, p.id
    LIMIT ${PAGE_SIZE} OFFSET ${offset(p.page)}
  `;
  return toPage(rows);
}

export type ProductDetail = {
  id: number;
  sku: string;
  name: string;
  categoryId: number;
  price: string;
  cost: string;
  isActive: boolean;
  /** Line items referencing this product. If > 0 it can't be deleted. */
  salesLines: number;
};

export async function getProduct(id: number): Promise<ProductDetail | null> {
  const [row] = await sql<ProductDetail[]>`
    SELECT p.id, p.sku, p.name, p.category_id AS "categoryId",
           p.price::text AS price, p.cost::text AS cost, p.is_active AS "isActive",
           (SELECT count(*)::int FROM order_items WHERE product_id = p.id) AS "salesLines"
    FROM products p WHERE p.id = ${id}
  `;
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
export const CUSTOMER_SORTS = ["name", "email", "location", "orders", "revenue", "lastOrder"] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export type CustomerListRow = {
  id: number;
  name: string;
  email: string;
  city: string | null;
  state: string | null;
  orders: number;
  revenue: number;
  lastOrder: string | null;
};

export async function listCustomers(p: ListParams<CustomerSort>) {
  const orderBy = {
    name: sql`c.last_name ${direction(p.dir)}, c.first_name`,
    email: sql`c.email`,
    location: sql`c.state ${direction(p.dir)}, c.city`,
    orders: sql`orders`,
    revenue: sql`revenue`,
    lastOrder: sql`"lastOrder"`,
  }[p.sort];
  const rows = await sql<(CustomerListRow & { totalCount: number })[]>`
    WITH order_totals AS (
      SELECT o.customer_id, o.order_date, o.status, sum(oi.quantity * oi.unit_price) AS total
      FROM orders o JOIN order_items oi ON oi.order_id = o.id
      GROUP BY o.id
    )
    SELECT c.id, c.first_name || ' ' || c.last_name AS name, c.email, c.city, c.state,
           count(t.*) FILTER (WHERE t.status = 'completed')::int AS orders,
           coalesce(sum(t.total) FILTER (WHERE t.status = 'completed'), 0)::float8 AS revenue,
           max(t.order_date)::text AS "lastOrder",
           count(*) OVER ()::int AS "totalCount"
    FROM customers c
    LEFT JOIN order_totals t ON t.customer_id = c.id
    WHERE true
      ${
        p.q
          ? sql`AND (c.first_name || ' ' || c.last_name ILIKE ${likePattern(p.q)} OR c.email ILIKE ${likePattern(p.q)})`
          : sql``
      }
    GROUP BY c.id
    ORDER BY ${orderBy} ${direction(p.dir)} NULLS LAST, c.id
    LIMIT ${PAGE_SIZE} OFFSET ${offset(p.page)}
  `;
  return toPage(rows);
}

export type CustomerDetail = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  city: string | null;
  state: string | null;
  createdAt: string;
  orders: number;
  completedOrders: number;
  revenue: number;
  firstOrder: string | null;
  lastOrder: string | null;
};

export async function getCustomer(id: number): Promise<CustomerDetail | null> {
  const [row] = await sql<CustomerDetail[]>`
    SELECT c.id, c.first_name AS "firstName", c.last_name AS "lastName", c.email, c.city, c.state,
           c.created_at::date::text AS "createdAt",
           (SELECT count(*)::int FROM orders WHERE customer_id = c.id) AS orders,
           (SELECT count(*)::int FROM orders WHERE customer_id = c.id AND status = 'completed') AS "completedOrders",
           (SELECT coalesce(sum(oi.quantity * oi.unit_price), 0)::float8
              FROM orders o JOIN order_items oi ON oi.order_id = o.id
             WHERE o.customer_id = c.id AND o.status = 'completed') AS revenue,
           (SELECT min(order_date)::text FROM orders WHERE customer_id = c.id) AS "firstOrder",
           (SELECT max(order_date)::text FROM orders WHERE customer_id = c.id) AS "lastOrder"
    FROM customers c WHERE c.id = ${id}
  `;
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
export const ORDER_SORTS = ["date", "id", "customer", "total", "items"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export type OrderListRow = {
  id: number;
  orderDate: string;
  status: OrderStatus;
  channel: "online" | "in_store";
  customerId: number;
  customer: string;
  items: number;
  total: number;
};

export async function listOrders(
  p: ListParams<OrderSort> & { status: OrderStatus | null; customerId: number | null },
) {
  const orderBy = {
    date: sql`o.order_date ${direction(p.dir)}, o.id`,
    id: sql`o.id`,
    customer: sql`c.last_name ${direction(p.dir)}, c.first_name`,
    total: sql`total`,
    items: sql`items`,
  }[p.sort];
  // "#1234" or "1234" searches by order number; anything else by customer.
  const idMatch = /^#?(\d{1,9})$/.exec(p.q);
  const rows = await sql<(OrderListRow & { totalCount: number })[]>`
    SELECT o.id, o.order_date::text AS "orderDate", o.status, o.channel,
           c.id AS "customerId", c.first_name || ' ' || c.last_name AS customer,
           coalesce(t.items, 0)::int AS items, coalesce(t.total, 0)::float8 AS total,
           count(*) OVER ()::int AS "totalCount"
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    LEFT JOIN (
      SELECT order_id, sum(quantity) AS items, sum(quantity * unit_price) AS total
      FROM order_items GROUP BY order_id
    ) t ON t.order_id = o.id
    WHERE true
      ${
        idMatch
          ? sql`AND o.id = ${Number(idMatch[1])}`
          : p.q
            ? sql`AND (c.first_name || ' ' || c.last_name ILIKE ${likePattern(p.q)} OR c.email ILIKE ${likePattern(p.q)})`
            : sql``
      }
      ${p.status ? sql`AND o.status = ${p.status}` : sql``}
      ${p.customerId ? sql`AND o.customer_id = ${p.customerId}` : sql``}
    ORDER BY ${orderBy} ${direction(p.dir)} NULLS LAST, o.id DESC
    LIMIT ${PAGE_SIZE} OFFSET ${offset(p.page)}
  `;
  return toPage(rows);
}

export type OrderDetail = {
  id: number;
  customerId: number;
  customer: string;
  orderDate: string;
  status: OrderStatus;
  channel: "online" | "in_store";
  createdAt: string;
  items: {
    productId: number;
    name: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
  }[];
};

export async function getOrder(id: number): Promise<OrderDetail | null> {
  const [order] = await sql<Omit<OrderDetail, "items">[]>`
    SELECT o.id, o.customer_id AS "customerId", c.first_name || ' ' || c.last_name AS customer,
           o.order_date::text AS "orderDate", o.status, o.channel, o.created_at::date::text AS "createdAt"
    FROM orders o JOIN customers c ON c.id = o.customer_id
    WHERE o.id = ${id}
  `;
  if (!order) return null;
  const items = await sql<OrderDetail["items"]>`
    SELECT oi.product_id AS "productId", p.name, p.sku, oi.quantity,
           oi.unit_price::float8 AS "unitPrice", oi.unit_cost::float8 AS "unitCost"
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ${id}
    ORDER BY oi.id
  `;
  return { ...order, items: [...items] };
}

/** Parse a route `[id]` segment; anything but a positive integer is "not found". */
export function parseId(raw: string): number | null {
  return /^\d{1,9}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}
