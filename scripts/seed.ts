// Run with: npm run db:seed            (only on an empty database)
//           npm run db:seed -- --reset (wipes all data and reseeds)
//
// Generates ~18 months of realistic sales for "Northside Coffee & Tea", a
// fictional online + in-store retailer. A fixed random seed means every run
// produces exactly the same data, so numbers in tests and screenshots match.
//
// Patterns planted on purpose, so the dashboard (and later the AI) has real
// stories to find:
//   1. Steady growth (~30-40% year over year), weekends busier than weekdays.
//   2. Seasonality: big Nov/Dec holiday peak, Black Friday spikes, a January dip.
//   3. Tea is the fastest-growing category.
//   4. The French Press is a declining product.
//   5. Refund spike in March 2026: a bad batch of ceramic pour-over drippers.
//   6. Coffee bean prices rose 8% on 2026-02-01 (supplier costs rose 10%).
//      Old orders keep their old price, which is why order_items stores it.
//   7. Gift sets sell almost only in Nov/Dec; cold brew items peak in summer.
//   8. A limited "Holiday Blend 2025" was sold Nov-Dec 2025, then discontinued.
//   9. The online share of orders grows over time.
import { sql } from "../src/lib/db";

// ---------------------------------------------------------------------------
// Deterministic random numbers (mulberry32). Same seed -> same data.
// ---------------------------------------------------------------------------
let state = 20250601;
function rand(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
function gauss(): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}
function poisson(lambda: number): number {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = rand();
  while (p > limit) {
    k++;
    p *= rand();
  }
  return k;
}
function weightedIndex(weights: readonly number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

// ---------------------------------------------------------------------------
// Dates (all UTC, stored as plain YYYY-MM-DD)
// ---------------------------------------------------------------------------
const START = "2025-06-01";
const END = "2026-11-30";
const DAY_MS = 86_400_000;
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => fmt(new Date(toDate(s).getTime() + n * DAY_MS));
const TOTAL_DAYS = (toDate(END).getTime() - toDate(START).getTime()) / DAY_MS;

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------
const CATEGORIES = [
  "Coffee Beans",
  "Tea",
  "Brewing Equipment",
  "Accessories",
  "Snacks",
  "Gift Sets",
] as const;
type Category = (typeof CATEGORIES)[number];

type ProductSpec = {
  sku: string;
  name: string;
  category: Category;
  price: number; // current price
  cost: number; // current unit cost
  weight: number; // base popularity
  from?: string; // first day on sale
  to?: string; // last day on sale (then discontinued)
  trend?: (t: number) => number; // t = 0 at START, 1 at END
  summer?: boolean;
};

const PRODUCTS: ProductSpec[] = [
  // Coffee Beans
  { sku: "CB-HOUSE-12", name: "House Blend 12oz", category: "Coffee Beans", price: 15.99, cost: 6.2, weight: 3.4 },
  { sku: "CB-ESPR-12", name: "Espresso Roast 12oz", category: "Coffee Beans", price: 16.99, cost: 6.6, weight: 2.8 },
  { sku: "CB-COLOM-12", name: "Colombian Single Origin 12oz", category: "Coffee Beans", price: 18.99, cost: 7.4, weight: 2.2 },
  { sku: "CB-ETHI-12", name: "Ethiopian Yirgacheffe 12oz", category: "Coffee Beans", price: 21.99, cost: 8.9, weight: 1.6 },
  { sku: "CB-SUMA-12", name: "Sumatra Mandheling 12oz", category: "Coffee Beans", price: 19.99, cost: 7.9, weight: 1.3 },
  { sku: "CB-GUAT-12", name: "Guatemala Antigua 12oz", category: "Coffee Beans", price: 18.99, cost: 7.5, weight: 1.2 },
  { sku: "CB-DECAF-12", name: "Decaf House Blend 12oz", category: "Coffee Beans", price: 16.49, cost: 6.5, weight: 1.0 },
  { sku: "CB-FRENCH-12", name: "French Roast 12oz", category: "Coffee Beans", price: 15.99, cost: 6.2, weight: 1.5 },
  { sku: "CB-BFAST-12", name: "Breakfast Blend 12oz", category: "Coffee Beans", price: 14.99, cost: 5.8, weight: 1.7 },
  { sku: "CB-COLD-2LB", name: "Cold Brew Blend 2lb", category: "Coffee Beans", price: 34.99, cost: 14.1, weight: 0.7, summer: true },
  { sku: "CB-HOLIDAY-25", name: "Holiday Blend 2025", category: "Coffee Beans", price: 19.99, cost: 7.8, weight: 4.0, from: "2025-11-01", to: "2025-12-31" },
  { sku: "CB-KENYA-12", name: "Kenya AA 12oz", category: "Coffee Beans", price: 22.99, cost: 9.3, weight: 1.4, from: "2026-04-01" },
  // Tea
  { sku: "TEA-ENGB-50", name: "English Breakfast (50 bags)", category: "Tea", price: 9.99, cost: 3.1, weight: 1.6 },
  { sku: "TEA-EARL-50", name: "Earl Grey (50 bags)", category: "Tea", price: 10.99, cost: 3.4, weight: 1.5 },
  { sku: "TEA-JASM-100G", name: "Jasmine Green Loose Leaf 100g", category: "Tea", price: 11.99, cost: 3.9, weight: 1.1 },
  { sku: "TEA-MATCHA-30G", name: "Ceremonial Matcha 30g", category: "Tea", price: 29.99, cost: 11.5, weight: 1.0, trend: (t) => 0.6 + 1.6 * t },
  { sku: "TEA-CHAM-40", name: "Chamomile (40 bags)", category: "Tea", price: 8.99, cost: 2.7, weight: 0.9 },
  { sku: "TEA-CHAI-100G", name: "Chai Masala Loose Leaf 100g", category: "Tea", price: 10.99, cost: 3.6, weight: 1.2 },
  { sku: "TEA-MINT-40", name: "Peppermint (40 bags)", category: "Tea", price: 8.49, cost: 2.5, weight: 0.8 },
  { sku: "TEA-SENCHA-100G", name: "Sencha Loose Leaf 100g", category: "Tea", price: 12.99, cost: 4.4, weight: 0.7 },
  { sku: "TEA-OOLONG-100G", name: "Oolong Loose Leaf 100g", category: "Tea", price: 14.99, cost: 5.2, weight: 0.6 },
  // Brewing Equipment
  { sku: "EQ-POUR-CER", name: "Ceramic Pour-Over Dripper", category: "Brewing Equipment", price: 24.99, cost: 9.5, weight: 1.5 },
  { sku: "EQ-FPRESS-1L", name: "French Press 1L", category: "Brewing Equipment", price: 34.99, cost: 13.0, weight: 1.2, trend: (t) => 1.7 - 1.45 * t },
  { sku: "EQ-GRIND-BURR", name: "Conical Burr Grinder", category: "Brewing Equipment", price: 89.99, cost: 41.0, weight: 0.45 },
  { sku: "EQ-KETTLE-GN", name: "Gooseneck Kettle", category: "Brewing Equipment", price: 64.99, cost: 27.5, weight: 0.5 },
  { sku: "EQ-IMMERSION", name: "Immersion Brewer", category: "Brewing Equipment", price: 39.99, cost: 15.5, weight: 0.6 },
  { sku: "EQ-COLDBREW", name: "Cold Brew Maker 1.5L", category: "Brewing Equipment", price: 29.99, cost: 11.2, weight: 0.5, summer: true },
  { sku: "EQ-TAMPER", name: "Espresso Tamper 58mm", category: "Brewing Equipment", price: 19.99, cost: 6.8, weight: 0.3 },
  { sku: "EQ-SCALE", name: "Digital Brew Scale", category: "Brewing Equipment", price: 27.99, cost: 10.9, weight: 0.5 },
  // Accessories
  { sku: "AC-FILTER-100", name: "Paper Filters (100 ct)", category: "Accessories", price: 6.99, cost: 1.9, weight: 1.6 },
  { sku: "AC-MUG-TRAVEL", name: "Insulated Travel Mug", category: "Accessories", price: 22.99, cost: 8.1, weight: 0.8 },
  { sku: "AC-MUG-CER", name: "Stoneware Mug", category: "Accessories", price: 14.99, cost: 4.6, weight: 0.9 },
  { sku: "AC-FROTHER", name: "Handheld Milk Frother", category: "Accessories", price: 24.99, cost: 8.8, weight: 0.5 },
  { sku: "AC-FILTER-RE", name: "Reusable Metal Filter", category: "Accessories", price: 12.99, cost: 4.2, weight: 0.5 },
  { sku: "AC-CARAFE", name: "Glass Carafe 800ml", category: "Accessories", price: 28.99, cost: 10.7, weight: 0.35 },
  { sku: "AC-INFUSER", name: "Stainless Tea Infuser", category: "Accessories", price: 7.99, cost: 2.2, weight: 0.6, trend: (t) => 0.7 + 1.0 * t },
  // Snacks
  { sku: "SN-BISCOTTI", name: "Almond Biscotti (6 pk)", category: "Snacks", price: 6.99, cost: 2.6, weight: 1.4 },
  { sku: "SN-CHOC-DARK", name: "Dark Chocolate Bar 70%", category: "Snacks", price: 4.99, cost: 1.8, weight: 1.3 },
  { sku: "SN-SHORTBREAD", name: "Butter Shortbread Tin", category: "Snacks", price: 11.99, cost: 4.5, weight: 0.6 },
  { sku: "SN-GRANOLA", name: "Maple Granola 12oz", category: "Snacks", price: 8.99, cost: 3.3, weight: 0.7 },
  // Gift Sets
  { sku: "GS-COFFEE-BOX", name: "Coffee Lover Gift Box", category: "Gift Sets", price: 59.99, cost: 26.0, weight: 0.3 },
  { sku: "GS-TEA-SAMPLER", name: "Tea Sampler Gift Set", category: "Gift Sets", price: 44.99, cost: 18.5, weight: 0.25 },
  { sku: "GS-STARTER-KIT", name: "Brew Starter Kit", category: "Gift Sets", price: 99.99, cost: 45.0, weight: 0.2 },
];

const BEAN_PRICE_CHANGE = "2026-02-01";
const DEFECT_SKU = "EQ-POUR-CER";
const DEFECT_FROM = "2026-03-01";
const DEFECT_TO = "2026-04-10";
const BLACK_FRIDAYS = new Set(["2025-11-28", "2026-11-27"]);

// Category-level demand over time and by month (1-12).
function categoryMultiplier(category: Category, t: number, month: number): number {
  switch (category) {
    case "Tea":
      return 0.65 + 1.1 * t; // fastest-growing category
    case "Gift Sets":
      return month === 12 ? 9 : month === 11 ? 6 : 0.4;
    case "Snacks":
      return month === 12 ? 1.4 : 1;
    default:
      return 1;
  }
}

// Store-wide seasonality by month (Jan..Dec).
const MONTH_FACTOR = [0.78, 0.84, 0.95, 0.96, 0.98, 0.92, 0.86, 0.9, 1.0, 1.05, 1.32, 1.55];
// Day of week (Sun..Sat).
const DOW_FACTOR = [1.2, 0.82, 0.9, 0.95, 1.0, 1.12, 1.35];

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
const FIRST_NAMES = ["Olivia", "Liam", "Emma", "Noah", "Ava", "Elijah", "Sophia", "James", "Isabella", "Lucas", "Mia", "Mateo", "Amelia", "Benjamin", "Harper", "Henry", "Evelyn", "Theo", "Aaliyah", "Daniel", "Priya", "Wei", "Fatima", "Diego", "Hana", "Omar", "Grace", "Samuel", "Chloe", "Jackson", "Zoe", "Aiden", "Nora", "Ravi", "Lena", "Marcus", "Ines", "Kenji", "Sara", "Tyrone", "Maya", "Caleb", "Lucia", "Andre", "Ruby", "Jonah", "Aisha", "Felix"];
const LAST_NAMES = ["Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller", "Davis", "Rodriguez", "Martinez", "Hernandez", "Lopez", "Gonzalez", "Wilson", "Anderson", "Thomas", "Taylor", "Moore", "Jackson", "Martin", "Lee", "Perez", "Thompson", "White", "Harris", "Clark", "Lewis", "Robinson", "Walker", "Young", "Allen", "King", "Wright", "Scott", "Nguyen", "Hill", "Flores", "Green", "Adams", "Nelson", "Baker", "Hall", "Rivera", "Campbell", "Mitchell", "Carter", "Patel", "Kim"];
const CITIES: [string, string, number][] = [
  // [city, state, weight] - the store is based in Chicago, so local cities dominate.
  ["Chicago", "IL", 9], ["Evanston", "IL", 3], ["Oak Park", "IL", 2.5], ["Naperville", "IL", 2],
  ["Milwaukee", "WI", 2], ["Madison", "WI", 1.2], ["Indianapolis", "IN", 1.2], ["Detroit", "MI", 1],
  ["Minneapolis", "MN", 1.2], ["St. Louis", "MO", 1], ["Columbus", "OH", 1], ["Denver", "CO", 0.8],
  ["Austin", "TX", 0.8], ["Seattle", "WA", 0.7], ["Brooklyn", "NY", 0.8], ["Portland", "OR", 0.6],
];

const CUSTOMER_COUNT = 620;
const EXISTING_CUSTOMERS = 140; // signed up before the data period starts

type Customer = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  city: string;
  state: string;
  signup: string;
  loyalty: number;
};

function buildCustomers(): Customer[] {
  const usedEmails = new Set<string>();
  const raw: Omit<Customer, "id">[] = [];
  for (let i = 0; i < CUSTOMER_COUNT; i++) {
    const firstName = pick(FIRST_NAMES);
    const lastName = pick(LAST_NAMES);
    let email = `${firstName}.${lastName}`.toLowerCase();
    let n = 1;
    while (usedEmails.has(email)) email = `${firstName}.${lastName}${++n}`.toLowerCase();
    usedEmails.add(email);
    const [city, state] = CITIES[weightedIndex(CITIES.map((c) => c[2]))];
    // Existing customers joined in the 17 months before START; new ones join
    // throughout the period, a bit more often later (the business is growing).
    const signup =
      i < EXISTING_CUSTOMERS
        ? addDays(START, -randInt(1, 520))
        : addDays(START, Math.floor(Math.pow(rand(), 0.8) * (TOTAL_DAYS - 3)));
    raw.push({
      firstName,
      lastName,
      email: `${email}@example.com`,
      city,
      state,
      signup,
      // A few loyal regulars, many occasional buyers (capped so no one is absurd).
      loyalty: Math.min(Math.exp(0.8 * gauss()), 4),
    });
  }
  // IDs follow signup order, like a real table would.
  raw.sort((a, b) => a.signup.localeCompare(b.signup));
  return raw.map((c, i) => ({ ...c, id: i + 1 }));
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
type OrderRow = { id: number; customerId: number; date: string; status: string; channel: string; createdAt: string };
type ItemRow = { orderId: number; productId: number; quantity: number; unitPrice: string; unitCost: string };

function buildOrders(customers: Customer[]) {
  const orders: OrderRow[] = [];
  const items: ItemRow[] = [];

  // First orders: most new customers buy within a week of signing up.
  const firstOrders = new Map<string, number[]>();
  for (const c of customers) {
    if (c.signup < START || rand() > 0.88) continue;
    const day = addDays(c.signup, randInt(0, 6));
    if (day > END) continue;
    firstOrders.set(day, [...(firstOrders.get(day) ?? []), c.id]);
  }

  // Running prefix sums over customers (sorted by signup) for weighted picks.
  const cumulative: number[] = [];
  let eligible = 0;

  for (let day = 0; day <= TOTAL_DAYS; day++) {
    const date = addDays(START, day);
    const d = toDate(date);
    const month = d.getUTCMonth() + 1;
    const t = day / TOTAL_DAYS;

    while (eligible < customers.length && customers[eligible].signup <= date) {
      cumulative.push((cumulative.at(-1) ?? 0) + customers[eligible].loyalty);
      eligible++;
    }

    // Which products are on sale today, and how popular each one is.
    const weights = PRODUCTS.map((p) => {
      if ((p.from && date < p.from) || (p.to && date > p.to)) return 0;
      let w = p.weight * categoryMultiplier(p.category, t, month);
      if (p.trend) w *= p.trend(t);
      if (p.summer) w *= month >= 5 && month <= 8 ? 2.6 : 0.6;
      // The defective batch went out during a spring promotion, so it sold well.
      if (p.sku === DEFECT_SKU && date >= DEFECT_FROM && date <= DEFECT_TO) w *= 3;
      return w;
    });

    let lambda = 4.6 * (1 + 0.75 * t) * MONTH_FACTOR[month - 1] * DOW_FACTOR[d.getUTCDay()];
    if (BLACK_FRIDAYS.has(date)) lambda *= 3.2;
    const repeatCount = poisson(lambda);

    const buyers: number[] = [...(firstOrders.get(date) ?? [])];
    for (let i = 0; i < repeatCount; i++) {
      const r = rand() * cumulative[eligible - 1];
      let lo = 0;
      let hi = eligible - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cumulative[mid] < r) lo = mid + 1;
        else hi = mid;
      }
      buyers.push(customers[lo].id);
    }

    for (const customerId of buyers) {
      const orderId = orders.length + 1;

      // 1-4 different products per order.
      const lineCount = 1 + weightedIndex([46, 30, 16, 8]);
      const chosen = new Set<number>();
      for (let tries = 0; chosen.size < lineCount && tries < 20; tries++) {
        chosen.add(weightedIndex(weights));
      }

      let hasDefect = false;
      for (const idx of chosen) {
        const p = PRODUCTS[idx];
        const oldBeanPrice = p.category === "Coffee Beans" && date < BEAN_PRICE_CHANGE;
        const cheapItem = p.price < 10;
        const quantity = 1 + weightedIndex(cheapItem ? [55, 28, 12, 5] : [78, 17, 5]);
        items.push({
          orderId,
          productId: idx + 1,
          quantity,
          unitPrice: money(oldBeanPrice ? p.price / 1.08 : p.price),
          unitCost: money(oldBeanPrice ? p.cost / 1.1 : p.cost),
        });
        if (p.sku === DEFECT_SKU) hasDefect = true;
      }

      const daysFromEnd = TOTAL_DAYS - day;
      const inDefectWindow = hasDefect && date >= DEFECT_FROM && date <= DEFECT_TO;
      const r = rand();
      let status = "completed";
      if (daysFromEnd < 3 && r < 0.6) status = "pending";
      else if (inDefectWindow && r < 0.85) status = "refunded";
      else if (r < 0.018) status = "refunded";
      else if (r < 0.035) status = "cancelled";

      const onlineShare = 0.55 + 0.17 * t;
      const hour = randInt(7, 20);
      const minute = randInt(0, 59);
      orders.push({
        id: orderId,
        customerId,
        date,
        status,
        channel: rand() < onlineShare ? "online" : "in_store",
        createdAt: `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`,
      });
    }
  }
  return { orders, items };
}

// ---------------------------------------------------------------------------
// Write to the database
// ---------------------------------------------------------------------------
async function main() {
  const reset = process.argv.includes("--reset");
  const [{ count }] = await sql<{ count: number }[]>`SELECT count(*)::int AS count FROM orders`;
  if (count > 0 && !reset) {
    console.error(`✗ The database already has ${count} orders. Run "npm run db:seed -- --reset" to wipe and reseed.`);
    await sql.end();
    process.exit(1);
  }

  const customers = buildCustomers();
  const { orders, items } = buildOrders(customers);
  const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  await sql.begin(async (tx) => {
    await tx`TRUNCATE order_items, orders, customers, products, categories RESTART IDENTITY CASCADE`;

    // unnest() turns parallel arrays into rows: one query per table, with
    // every value sent as a parameter. OVERRIDING SYSTEM VALUE lets us set
    // the IDs ourselves so order_items can reference orders directly.
    await tx`
      INSERT INTO categories (id, name, created_at) OVERRIDING SYSTEM VALUE
      SELECT * FROM unnest(${ids(CATEGORIES.length)}::int[], ${[...CATEGORIES]}::text[],
                           ${CATEGORIES.map(() => "2024-01-01T00:00:00Z")}::timestamptz[])
    `;

    await tx`
      INSERT INTO products (id, sku, name, category_id, price, cost, is_active, created_at, updated_at)
      OVERRIDING SYSTEM VALUE
      SELECT id, sku, name, category_id, price, cost, is_active, created_at, created_at
      FROM unnest(
        ${ids(PRODUCTS.length)}::int[],
        ${PRODUCTS.map((p) => p.sku)}::text[],
        ${PRODUCTS.map((p) => p.name)}::text[],
        ${PRODUCTS.map((p) => CATEGORIES.indexOf(p.category) + 1)}::int[],
        ${PRODUCTS.map((p) => money(p.price))}::numeric[],
        ${PRODUCTS.map((p) => money(p.cost))}::numeric[],
        ${PRODUCTS.map((p) => !p.to)}::bool[],
        ${PRODUCTS.map((p) => `${p.from ?? "2024-01-15"}T09:00:00Z`)}::timestamptz[]
      ) AS t(id, sku, name, category_id, price, cost, is_active, created_at)
    `;

    await tx`
      INSERT INTO customers (id, first_name, last_name, email, city, state, created_at, updated_at)
      OVERRIDING SYSTEM VALUE
      SELECT id, first_name, last_name, email, city, state, created_at, created_at
      FROM unnest(
        ${customers.map((c) => c.id)}::int[],
        ${customers.map((c) => c.firstName)}::text[],
        ${customers.map((c) => c.lastName)}::text[],
        ${customers.map((c) => c.email)}::text[],
        ${customers.map((c) => c.city)}::text[],
        ${customers.map((c) => c.state)}::text[],
        ${customers.map((c) => `${c.signup}T12:00:00Z`)}::timestamptz[]
      ) AS t(id, first_name, last_name, email, city, state, created_at)
    `;

    await tx`
      INSERT INTO orders (id, customer_id, order_date, status, channel, created_at, updated_at)
      OVERRIDING SYSTEM VALUE
      SELECT id, customer_id, order_date, status, channel, created_at, created_at
      FROM unnest(
        ${orders.map((o) => o.id)}::int[],
        ${orders.map((o) => o.customerId)}::int[],
        ${orders.map((o) => o.date)}::date[],
        ${orders.map((o) => o.status)}::text[],
        ${orders.map((o) => o.channel)}::text[],
        ${orders.map((o) => o.createdAt)}::timestamptz[]
      ) AS t(id, customer_id, order_date, status, channel, created_at)
    `;

    await tx`
      INSERT INTO order_items (order_id, product_id, quantity, unit_price, unit_cost)
      SELECT * FROM unnest(
        ${items.map((i) => i.orderId)}::int[],
        ${items.map((i) => i.productId)}::int[],
        ${items.map((i) => i.quantity)}::int[],
        ${items.map((i) => i.unitPrice)}::numeric[],
        ${items.map((i) => i.unitCost)}::numeric[]
      )
    `;

    // We inserted explicit IDs, so move each ID counter past the highest one.
    for (const table of ["categories", "products", "customers", "orders"]) {
      await tx`SELECT setval(pg_get_serial_sequence(${table}, 'id'), (SELECT max(id) FROM ${tx(table)}))`;
    }
  });

  const [summary] = await sql`
    SELECT
      (SELECT count(*) FROM categories)::int  AS categories,
      (SELECT count(*) FROM products)::int    AS products,
      (SELECT count(*) FROM customers)::int   AS customers,
      (SELECT count(*) FROM orders)::int      AS orders,
      (SELECT count(*) FROM order_items)::int AS order_items,
      (SELECT sum(oi.quantity * oi.unit_price) FROM order_items oi
         JOIN orders o ON o.id = oi.order_id WHERE o.status = 'completed') AS completed_revenue
  `;
  console.log("✓ Seeded Northside Coffee & Tea", `(${START} to ${END})`);
  console.table(summary);
  await sql.end();
}

main().catch(async (err) => {
  console.error("✗ Seed failed:", err instanceof Error ? err.message : err);
  await sql.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
});
