# Northside Analytics Dashboard

A business analytics dashboard for **Northside Coffee & Tea**, a fictional coffee and tea shop with about 18 months of sales data. It shows how the business is doing, lets you manage products, customers and orders, and uses Claude to explain the numbers in plain English. Every figure the AI writes is checked against the real data before you see it.

I built it as a portfolio project to show app development, data analysis and AI automation working together in one product.

**Live demo:** [northside-coffee-analytics.vercel.app](https://northside-coffee-analytics.vercel.app) (read-only: browse everything and try the AI, but saving and deleting are turned off)

![Sales dashboard with six KPI cards and a weekly revenue chart compared with the previous period](docs/screenshots/dashboard.png)

## What it does

- **Dashboard.** Revenue, orders, average order value, gross margin, customers and refund rate for any date range. Each one is compared with the previous period. There's a trend chart (switch between chart and table), sales by category and channel, top products, and the products rising or falling fastest. Filters live in the URL, so any view can be bookmarked or shared.
- **Products, customers and orders.** Search, sort, filter and page through each list. Create, edit and delete with checks on the server: prices come from the database, never the browser. A product that has sold can only be made inactive, and a customer with orders can't be deleted.
- **AI insights.** One click turns the current dashboard view into 3–6 prioritised findings. Each finding lists the facts it's based on and has a badge showing whether its numbers checked out.
- **Ask your data.** Ask a question in plain English, for example "Which category grew the most?". Claude answers using six read-only lookup tools and shows which lookups it used.

## Screenshots

**AI insights and Ask your data.** Each finding shows the figures it's based on and a "Numbers checked against the database" badge.

![AI insights page with six prioritised findings and an answer to "Which category grew the most?"](docs/screenshots/ai-insights.png)

<details>
<summary>Full dashboard, records and mobile</summary>

![Full dashboard: KPIs, revenue trend, revenue by category, sales channel split and top products](docs/screenshots/dashboard-full.png)

![Orders list with search, status filter and sortable columns](docs/screenshots/orders.png)

![Products list with SKU, category, price, margin and units sold](docs/screenshots/products.png)

<img src="docs/screenshots/dashboard-mobile.png" width="320" alt="Dashboard on a phone, with the navigation as five tabs across the top">

</details>

## How the AI is kept honest

Claude never writes or runs SQL. The app runs its own tested queries, then gives Claude either a fixed "fact sheet" (for insights) or a set of read-only tools (for questions). Every number in Claude's answer is pulled out and matched against those facts. Anything that doesn't match is flagged, and insights that cite no real fact are dropped. Results are cached, so asking for the same view twice costs nothing.

Because the public demo has no login, AI use is capped: each visitor gets 6 requests per 10 minutes and 30 per day, plus a shared daily spending limit. Visitors are counted by a hashed IP address, never the address itself.

## Tech stack

| Layer      | Choice                                                         |
| ---------- | -------------------------------------------------------------- |
| Framework  | Next.js 16 (App Router, Server Actions), React 19, TypeScript  |
| Database   | PostgreSQL on Neon, plain SQL with postgres.js and migrations |
| UI         | Tailwind CSS 4, shadcn/ui on Base UI, Recharts                 |
| Validation | Zod on every Server Action and AI tool input                   |
| AI         | Anthropic Claude via `@anthropic-ai/sdk`                       |
| Tests      | Vitest: 148 unit and database integration tests                |
| Hosting    | Vercel                                                         |

## Design decisions

- **Money is `NUMERIC(10,2)`, never floating point,** so cents don't drift.
- **Each order line stores the price it sold at,** so changing a product's price never rewrites past revenue.
- **The database enforces the rules too.** Foreign keys block deleting a product or customer with history, and `CHECK` constraints reject bad values even if the app has a bug.
- **Every dashboard number is tested twice.** An integration test recomputes all KPIs, trend buckets and breakdowns with separate SQL across 22 filter views and compares them to the cent.
- **Read-only demo mode.** `READ_ONLY_DEMO=true` hides every edit control, and every create, edit and delete action refuses on the server as well. A test fails if a future action forgets the check.
- **Accessible by default.** It works with the keyboard, has labelled controls, moves focus to the first error after a failed save, and fits a phone screen.

## Run it locally

You need Node.js 20 or later and a free [Neon](https://neon.tech) Postgres database. The Anthropic key is optional: without it, the AI page shows setup instructions and everything else works.

```bash
git clone https://github.com/ProjectTyler562/business-analytics-dashboard.git
cd business-analytics-dashboard
npm install
cp .env.example .env.local   # then fill in DATABASE_URL (and ANTHROPIC_API_KEY)
npm run db:setup             # create the tables and load the sample data
npm run dev                  # http://localhost:3000
```

### Environment variables

| Variable              | Purpose                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `DATABASE_URL`        | Neon pooled connection string                                                 |
| `ANTHROPIC_API_KEY`   | Enables AI insights and Ask your data                                         |
| `READ_ONLY_DEMO`      | `true` turns off create, edit and delete (rebuild after changing it)          |
| `AI_DAILY_BUDGET_USD` | Most the AI may spend per UTC day across all visitors (default `5`)           |

### Scripts

| Command                                    | What it does                                  |
| ------------------------------------------ | --------------------------------------------- |
| `npm run dev`                              | Development server                            |
| `npm test`                                 | Unit and integration tests                    |
| `npm run lint`                             | ESLint                                        |
| `npx next typegen && npx tsc --noEmit`     | Type check                                    |
| `npm run build`                            | Production build                              |
| `npm run db:check`                         | Test the database connection                  |
| `npm run db:migrate` / `npm run db:seed`   | Apply migrations / reload the sample data     |

Integration tests skip themselves when `DATABASE_URL` isn't set.

## Project structure

```
db/migrations/        SQL schema, AI cache and AI usage tables
scripts/              migrate, seed and connection check
src/app/              pages: dashboard, insights, orders, products, customers
src/components/       dashboard charts, record forms and lists, AI panel, UI kit
src/lib/queries/      all SQL for the dashboard and record lists
src/lib/actions/      Server Actions (validated create / edit / delete, AI)
src/lib/ai/           fact sheet, prompts, tools, number check, usage limits
```

## About the data

Northside Coffee & Tea isn't a real business. All customers, products and orders are generated by `scripts/seed.ts`.
