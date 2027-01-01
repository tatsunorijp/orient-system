export const categoriesPath = "/api/v1/admin/categories";

// Catalog validates before lowercasing. Unlike Access, Max must be lowercase.
export const catalogId =
  /^(?:[\da-fA-F]{8}-[\da-fA-F]{4}-[1-8][\da-fA-F]{3}-[89abAB][\da-fA-F]{3}-[\da-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;

export const productsPath = "/api/v1/admin/products";
export function isProductPath(path: string) {
  return (
    path === productsPath ||
    (path.startsWith(productsPath + "/") &&
      catalogId.test(path.slice(productsPath.length + 1)))
  );
}
export const mediaPath = "/api/v1/admin/media";
export const maxMediaBytes = 2_097_152;
export function isMediaType(type: string) {
  return ["image/webp", "image/jpeg", "image/png"].includes(type);
}
export function isMediaKey(key: unknown): key is string {
  return (
    typeof key === "string" && /^(?!\.{1,2}$)[A-Za-z0-9._~-]{1,1024}$/.test(key)
  );
}
export function isMediaPath(path: string) {
  return (
    path.startsWith(mediaPath + "/") &&
    isMediaKey(path.slice(mediaPath.length + 1))
  );
}
