import { productParams, type ProductQuery } from "../api/products";
import { categoryListParams } from "../api/categories";
import { itemId, type ListQuery } from "../api/fields";

const root = ["catalog"] as const;
const products = [...root, "products"] as const;
const categories = [...root, "categories"] as const;
const categoryLists = [...categories, "list"] as const;
const categoryDetails = [...categories, "detail"] as const;

export const catalogKeys = {
  root,
  menu: [...root, "menu"] as const,
  products,
  productLists: [...products, "list"] as const,
  productList: (query: ProductQuery) =>
    [...products, "list", productParams(query)] as const,
  productDetail: (id: string) => [...products, "detail", itemId(id)] as const,
  options: [...root, "options"] as const,
  preview: (key: string) => [...root, "preview", key] as const,
  categories,
  categoryLists,
  categoryDetails,
  categoryList: (query: ListQuery) =>
    [...categoryLists, categoryListParams(query)] as const,
  categoryDetail: (id: string) => [...categoryDetails, itemId(id)] as const,
};
