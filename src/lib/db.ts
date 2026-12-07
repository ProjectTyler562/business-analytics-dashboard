import postgres from "postgres";

/**
 * Single shared database connection for the whole app.
 *
 * `sql` is a tagged template: sql`SELECT * FROM products WHERE id = ${id}`
 * sends `id` as a separate parameter, never pasted into the SQL text,
 * which is what protects the app from SQL injection.
 */

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not set. Copy .env.example to .env.local and add your Neon connection string.",
  );
}

// In development, Next.js reloads modules on every save. Storing the client on
// globalThis stops each reload from opening a new pool of connections.
const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

export const sql =
  globalForDb.sql ??
  postgres(connectionString, {
    ssl: "require", // Neon only accepts encrypted connections
    max: 5, // small pool: plenty for a dashboard, friendly to the free tier
  });

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
