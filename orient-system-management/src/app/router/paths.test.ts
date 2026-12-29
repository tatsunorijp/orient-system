import { expect, test } from "vitest";
import { isProtectedPath, safeReturnTo } from "./paths";

test("allows only exact known protected destinations", () => {
  expect(safeReturnTo("/account")).toBe("/account");
  expect(isProtectedPath("/products")).toBe(true);
  expect(safeReturnTo("/products")).toBe("/products");
  expect(isProtectedPath("/dashboard")).toBe(true);
  expect(safeReturnTo("/dashboard")).toBe("/dashboard");
  for (const path of [
    null,
    undefined,
    {},
    ["//example.org"],
    "",
    "/",
    "/login",
    "/LOGIN",
    "/unknown",
    "https://example.org/dashboard",
    "javascript:alert(1)",
    "//example.org",
    "/\\example.org",
    "/../dashboard",
    "/dashboard/..",
    "/%2f%2fevil",
    "/%252f%252fevil",
    "/dashboard/%zz",
    "/dashboard\n",
    "/dashboard#fragment",
    "/account?token=private",
    "/account#fragment",
    "/account/",
    "/Products",
    "/products/",
    "/products/categories",
    "/products?token=private",
    "/products#categories",
    "/products/../account",
    "/dashboard/../products",
    "/%70roducts",
    "%2Fproducts",
    "/products%2f",
    "/products/%zz",
    "/products\n",
    "//example.org/products",
    "https://example.org/products",
    "/dashboard?token=private",
    "/login?returnTo=/dashboard",
  ]) {
    expect(isProtectedPath(path)).toBe(false);
    expect(safeReturnTo(path)).toBe("/dashboard");
  }
});
