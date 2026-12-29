export const dashboard = "/dashboard";
export const products = "/products";
export const account = "/account";
export const login = "/login";

// No protected route currently accepts search parameters or fragments.
const protectedPaths = new Set([dashboard, products, account]);

export function isProtectedPath(value: unknown): value is string {
  return typeof value === "string" && protectedPaths.has(value);
}

export function safeReturnTo(value: unknown) {
  return isProtectedPath(value) ? value : dashboard;
}
