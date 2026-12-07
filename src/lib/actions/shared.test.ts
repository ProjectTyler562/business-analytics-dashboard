import { afterEach, describe, expect, it, vi } from "vitest";
import { dbError } from "./shared";

describe("dbError", () => {
  const inUse = { ok: false, message: "Still in use." } as const;
  const taken = { ok: false, message: "Already taken." } as const;
  afterEach(() => vi.restoreAllMocks());

  it("explains a delete blocked by an ON DELETE RESTRICT key (23001) or a plain foreign key (23503)", () => {
    expect(dbError({ code: "23001" }, { foreignKey: inUse })).toBe(inUse);
    expect(dbError({ code: "23503" }, { foreignKey: inUse })).toBe(inUse);
  });

  it("explains duplicates and rejected values", () => {
    expect(dbError({ code: "23505" }, { unique: taken })).toBe(taken);
    expect(dbError({ code: "23514" })).toMatchObject({ ok: false, message: expect.stringContaining("aren't allowed") });
  });

  it("hides anything else behind a generic message and logs it on the server", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(dbError(new Error("connection reset"))).toEqual({ ok: false, message: "Something went wrong saving your changes. Please try again." });
    expect(dbError({ code: "23001" })).toMatchObject({ message: expect.stringContaining("Something went wrong") });
    expect(log).toHaveBeenCalledTimes(2);
  });
});
