import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    // Loads .env.local so integration tests can reach the database.
    // Tests that need DATABASE_URL skip themselves when it's missing.
    env: loadEnv("test", process.cwd(), ""),
    testTimeout: 30_000,
  },
});
