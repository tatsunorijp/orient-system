import { categoriesPath } from "../../../shared/api/catalog";
import type { WriteAction } from "../../operations";
import {
  categoryId,
  decodeCategory,
  validName,
  type CategoryDTO,
} from "./categories";

type Fields = Pick<CategoryDTO, "name" | "description">;
type Target = { id: string; expectedVersion: number };

export type CategoryIntent =
  | ({ method: "POST" } & Fields)
  | ({ method: "PATCH" } & Target & Fields)
  | ({ method: "DELETE"; name: string } & Target);

export function validateDraft(name: string, description: string) {
  const fields = { name: name.trim(), description: description.trim() || null };
  if (!validName(fields.name)) return { error: "name" } as const;
  if (fields.description && fields.description.length > 1000)
    return { error: "description" } as const;
  return { fields };
}

export function categoryWrite(
  intent: CategoryIntent,
  commit: () => undefined,
): WriteAction<CategoryDTO> {
  const { method, name } = intent;
  if (method === "POST")
    return {
      method,
      path: categoriesPath,
      json: { name, description: intent.description },
      decode: decodeCategory,
      commit,
    };

  const id = categoryId(intent.id);
  const path = `${categoriesPath}/${id}` as const;
  const { expectedVersion } = intent;
  if (method === "DELETE")
    return {
      method,
      path,
      query: { expectedVersion },
      decode: "empty",
      commit,
    };
  return {
    method,
    path,
    json: { expectedVersion, name, description: intent.description },
    decode(body) {
      const category = decodeCategory(body);
      if (category?.id === id) return category;
    },
    commit,
  };
}
