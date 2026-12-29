import {
  categoryId,
  categoryListParams,
  type CategoryListQuery,
} from "../api/categories";

const root = ["catalog"] as const;
const categories = [...root, "categories"] as const;
const categoryLists = [...categories, "list"] as const;
const categoryDetails = [...categories, "detail"] as const;

export const catalogKeys = {
  root,
  categories,
  categoryLists,
  categoryDetails,
  categoryList: (query: CategoryListQuery) =>
    [...categoryLists, categoryListParams(query)] as const,
  categoryDetail: (id: string) => [...categoryDetails, categoryId(id)] as const,
};
