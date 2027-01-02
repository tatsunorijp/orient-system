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

export const menuPath = "/api/v1/admin/menu";
export const orderPath = "/api/v1/admin/menu/order";
export const maxMenuEntities = 1500;
export type MenuOrder = {
  readonly expectedOrderVersion: number;
  readonly categories: readonly {
    readonly categoryId: string | null;
    readonly productIds: readonly string[];
  }[];
};

export function validMenuOrder(value: MenuOrder) {
  const { expectedOrderVersion, categories } = value;
  if (
    Object.keys(value).length !== 2 ||
    !Number.isSafeInteger(expectedOrderVersion) ||
    expectedOrderVersion < 1 ||
    expectedOrderVersion === Number.MAX_SAFE_INTEGER ||
    !Array.isArray(categories) ||
    categories.length > maxMenuEntities + 1
  )
    return false;
  const groups = new Set<string>();
  const products = new Set<string>();
  function add(ids: Set<string>, id: unknown) {
    if (
      typeof id !== "string" ||
      id !== id.toLowerCase() ||
      !catalogId.test(id) ||
      ids.has(id)
    )
      return false;
    ids.add(id);
    return true;
  }
  for (const [index, group] of categories.entries()) {
    if (
      !group ||
      Object.keys(group).length !== 2 ||
      !Array.isArray(group.productIds)
    )
      return false;
    if (group.categoryId === null) {
      if (index !== categories.length - 1 || !group.productIds.length)
        return false;
    } else if (!add(groups, group.categoryId)) return false;
    if (groups.size + products.size + group.productIds.length > maxMenuEntities)
      return false;
    for (const id of group.productIds) if (!add(products, id)) return false;
  }
  return true;
}
