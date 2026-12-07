import { describe, expect, it } from "vitest";
import { likePattern, listHref, pageCount, parseListParams } from "./list-params";
import {
  customerSchema,
  fieldErrors,
  orderFields,
  orderSchema,
  productSchema,
} from "./validation";

const validProduct = { sku: "cof-101", name: " House Blend ", categoryId: "1", price: "$14.50", cost: "6", isActive: "on" };

describe("productSchema", () => {
  it("normalizes valid input and keeps money as a string", () => {
    const r = productSchema.parse(validProduct);
    expect(r).toEqual({ sku: "COF-101", name: "House Blend", categoryId: 1, price: "14.50", cost: "6", isActive: true });
  });

  it("treats a missing checkbox as inactive", () => {
    const { isActive: _, ...rest } = validProduct;
    expect(productSchema.parse(rest).isActive).toBe(false);
  });

  it("rejects bad SKUs, money with 3 decimals and missing category", () => {
    const r = productSchema.safeParse({ ...validProduct, sku: "a!", price: "1.234", categoryId: "" });
    expect(r.success).toBe(false);
    const errors = fieldErrors(r.error!);
    expect(errors.sku?.[0]).toMatch(/SKU/);
    expect(errors.price?.[0]).toMatch(/dollar amount/);
    expect(errors.categoryId?.[0]).toMatch(/category/);
  });

  it("rejects cost above price", () => {
    const r = productSchema.safeParse({ ...validProduct, price: "5", cost: "6" });
    expect(fieldErrors(r.error!).cost?.[0]).toMatch(/higher than the price/);
  });
});

describe("customerSchema", () => {
  it("accepts optional city/state and uppercases state", () => {
    const r = customerSchema.parse({ firstName: "Ann", lastName: "Lee", email: " ann@example.com ", state: "wa" });
    expect(r).toEqual({ firstName: "Ann", lastName: "Lee", email: "ann@example.com", city: null, state: "WA" });
  });

  it("rejects bad email and state", () => {
    const r = customerSchema.safeParse({ firstName: "Ann", lastName: "", email: "nope", state: "Wash" });
    const errors = fieldErrors(r.error!);
    expect(Object.keys(errors).sort()).toEqual(["email", "lastName", "state"]);
  });
});

describe("orderSchema", () => {
  const form = (items: [string, string][]) => {
    const fd = new FormData();
    fd.set("customerId", "7");
    fd.set("orderDate", "2026-11-02");
    fd.set("status", "completed");
    fd.set("channel", "online");
    for (const [p, q] of items) {
      fd.append("productId", p);
      fd.append("quantity", q);
    }
    return orderFields(fd);
  };

  it("parses repeated line-item fields in order", () => {
    const r = orderSchema.parse(form([["3", "2"], ["5", "1"]]));
    expect(r.items).toEqual([
      { productId: 3, quantity: 2 },
      { productId: 5, quantity: 1 },
    ]);
  });

  it("requires at least one line and unique products", () => {
    expect(fieldErrors(orderSchema.safeParse(form([])).error!).items?.[0]).toMatch(/at least one/);
    expect(fieldErrors(orderSchema.safeParse(form([["3", "1"], ["3", "2"]])).error!).items?.[0]).toMatch(/only once/);
  });

  it("rejects zero, fractional and huge quantities, and unknown statuses", () => {
    for (const q of ["0", "1.5", "1000"]) expect(orderSchema.safeParse(form([["3", q]])).success).toBe(false);
    expect(orderSchema.safeParse({ ...form([["3", "1"]]), status: "shipped" }).success).toBe(false);
  });
});

describe("list params", () => {
  const keys = ["name", "price"] as const;
  const defaults = { sort: "name" as const, dir: "asc" as const };

  it("falls back to defaults for unknown or malicious values", () => {
    expect(parseListParams({ sort: "price; DROP TABLE x", page: "-2", dir: "sideways" }, keys, defaults)).toEqual({
      q: "",
      sort: "name",
      dir: "asc",
      page: 1,
    });
  });

  it("reads valid values", () => {
    expect(parseListParams({ q: " tea ", sort: "price", dir: "desc", page: "3" }, keys, defaults)).toEqual({
      q: "tea",
      sort: "price",
      dir: "desc",
      page: 3,
    });
  });

  it("builds clean hrefs and escapes LIKE wildcards", () => {
    expect(listHref("/products", { q: "tea", page: 1, sort: "name" }, { page: 1, sort: "name" })).toBe("/products?q=tea");
    expect(listHref("/products", { q: "" })).toBe("/products");
    expect(likePattern("50%_off")).toBe("%50\\%\\_off%");
    expect(pageCount(0)).toBe(1);
    expect(pageCount(41)).toBe(3);
  });
});
