import { expect, test } from "vitest";
import { isProtectedPath, safeReturnTo } from "./paths";

test("allows only exact known protected destinations", () => {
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
    "/dashboard?token=private",
    "/login?returnTo=/dashboard",
  ]) {
    expect(isProtectedPath(path)).toBe(false);
    expect(safeReturnTo(path)).toBe("/dashboard");
  }
});
