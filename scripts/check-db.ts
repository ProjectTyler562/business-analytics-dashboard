// Run with: npm run db:check
// Confirms the app can reach the Neon database using DATABASE_URL.
import { sql } from "../src/lib/db";

async function main() {
  const [row] = await sql`SELECT version() AS version, now() AS server_time`;
  console.log("✓ Connected to PostgreSQL");
  console.log("  Version:    ", String(row.version).split(",")[0]);
  console.log("  Server time:", row.server_time);
  await sql.end();
}

main().catch(async (err) => {
  console.error("✗ Could not connect to the database:");
  console.error("  ", err instanceof Error ? err.message : err);
  await sql.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
});
