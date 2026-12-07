// Run with: npm run db:migrate
//
// Applies every .sql file in db/migrations that hasn't run yet, in filename
// order. Each file runs inside a transaction together with the row that
// records it, so a failed migration leaves the database unchanged.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "../src/lib/db";

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

async function main() {
  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  const applied = new Set(
    (await sql<{ name: string }[]>`SELECT name FROM schema_migrations`).map(
      (r) => r.name,
    ),
  );

  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const text = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    await sql.begin(async (tx) => {
      // unsafe() runs a multi-statement SQL file. It's only used for our own
      // migration files, never for anything a user typed.
      await tx.unsafe(text);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    console.log(`✓ Applied ${file}`);
    count++;
  }

  console.log(count ? `Done: ${count} migration(s) applied.` : "Database is up to date.");
  await sql.end();
}

main().catch(async (err) => {
  console.error("✗ Migration failed:", err instanceof Error ? err.message : err);
  await sql.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
});
