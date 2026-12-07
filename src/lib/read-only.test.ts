import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReadOnly, READ_ONLY_MESSAGE, readOnlyRefusal } from "./read-only";

// If a guarded action ever reached the database, these mocks would show it.
const db = vi.hoisted(() => {
  const sql = Object.assign(
    vi.fn(() => Promise.reject(new Error("database should not be touched in read-only mode"))),
    { begin: vi.fn(), json: vi.fn() },
  );
  return { sql };
});
vi.mock("@/lib/db", () => db);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("redirect should not run in read-only mode");
  }),
}));

describe("isReadOnly", () => {
  it("is off unless READ_ONLY_DEMO is set to a true value", () => {
    expect(isReadOnly({})).toBe(false);
    expect(isReadOnly({ READ_ONLY_DEMO: "" })).toBe(false);
    expect(isReadOnly({ READ_ONLY_DEMO: "false" })).toBe(false);
    expect(isReadOnly({ READ_ONLY_DEMO: "0" })).toBe(false);
  });

  it("accepts true, 1 and yes, ignoring case and spaces", () => {
    expect(isReadOnly({ READ_ONLY_DEMO: "true" })).toBe(true);
    expect(isReadOnly({ READ_ONLY_DEMO: " TRUE " })).toBe(true);
    expect(isReadOnly({ READ_ONLY_DEMO: "1" })).toBe(true);
    expect(isReadOnly({ READ_ONLY_DEMO: "yes" })).toBe(true);
  });

  it("returns a friendly refusal only when on", () => {
    expect(readOnlyRefusal({})).toBeNull();
    expect(readOnlyRefusal({ READ_ONLY_DEMO: "true" })).toEqual({ ok: false, message: READ_ONLY_MESSAGE });
  });
});

const ACTION_FILES = ["products", "customers", "orders"];

describe("every data-changing Server Action checks read-only mode first", () => {
  // A static check, so a new action added later without the guard fails here.
  it.each(ACTION_FILES)("%s.ts", (name) => {
    const source = readFileSync(path.join(import.meta.dirname, "actions", `${name}.ts`), "utf8").replaceAll("\r\n", "\n");
    const actions = [...source.matchAll(/export async function (\w+)\([^]*?\{\n([^]*?)\n/g)];
    expect(actions.length).toBeGreaterThan(0);
    for (const [, fn, firstLine] of actions) {
      expect(firstLine.trim(), `${fn} must start with the read-only guard`).toBe("const refused = readOnlyRefusal();");
    }
  });
});

describe("guarded actions refuse without touching the database", () => {
  beforeEach(() => vi.stubEnv("READ_ONLY_DEMO", "true"));
  afterEach(() => {
    vi.unstubAllEnvs();
    // Each action returned before its first query.
    expect(db.sql).not.toHaveBeenCalled();
    expect(db.sql.begin).not.toHaveBeenCalled();
    db.sql.mockClear();
    db.sql.begin.mockClear();
  });

  const refusal = { ok: false, message: READ_ONLY_MESSAGE };

  it("products", async () => {
    const { saveProduct, deleteProduct, setProductActive } = await import("./actions/products");
    await expect(saveProduct(null, new FormData())).resolves.toEqual(refusal);
    await expect(saveProduct(1, new FormData())).resolves.toEqual(refusal);
    await expect(deleteProduct(1)).resolves.toEqual(refusal);
    await expect(setProductActive(1, false)).resolves.toEqual(refusal);
  });

  it("customers", async () => {
    const { saveCustomer, deleteCustomer } = await import("./actions/customers");
    await expect(saveCustomer(null, new FormData())).resolves.toEqual(refusal);
    await expect(deleteCustomer(1)).resolves.toEqual(refusal);
  });

  it("orders", async () => {
    const { saveOrder, deleteOrder } = await import("./actions/orders");
    await expect(saveOrder(null, new FormData())).resolves.toEqual(refusal);
    await expect(deleteOrder(1)).resolves.toEqual(refusal);
  });
});
