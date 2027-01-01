import { ApiError } from "../../../shared/api/client";
import { categoriesPath } from "../../../shared/api/catalog";
import type { WriteAction } from "../../operations";
import { decodeCategory, type CategoryDTO } from "./categories";
import { itemId, validName, validText } from "./fields";

type Fields = Pick<CategoryDTO, "name" | "description">;
type Target = { id: string; expectedVersion: number };

export type CategoryIntent =
  | ({ method: "POST" } & Fields)
  | ({ method: "PATCH" } & Target & Fields)
  | ({ method: "DELETE"; name: string } & Target);

export function validateDraft(name: string, description: string) {
  const fields = { name: name.trim(), description: description.trim() || null };
  const invalidName = !validName(fields.name);
  const invalidDescription = !validText(fields.description ?? "", 1000);
  if (invalidName || invalidDescription)
    return { invalidName, invalidDescription };
  return { fields };
}

export function categoryWrite(
  intent: CategoryIntent,
  commit: (category?: CategoryDTO) => undefined,
): WriteAction<CategoryDTO> {
  const { method } = intent;
  const fields =
    method === "DELETE"
      ? undefined
      : validateDraft(intent.name, intent.description ?? "").fields;
  if (method !== "DELETE" && !fields) throw new ApiError("request");
  if (method === "POST")
    return {
      method,
      path: categoriesPath,
      json: { ...fields },
      decode: decodeCategory,
      commit,
    };

  const id = itemId(intent.id);
  const path = `${categoriesPath}/${id}` as const;
  const { expectedVersion } = intent;
  if (method === "DELETE")
    return {
      method,
      path,
      query: { expectedVersion },
      decode: "empty",
      commit: () => commit(),
    };
  return {
    method,
    path,
    json: { expectedVersion, ...fields },
    decode(body) {
      const category = decodeCategory(body);
      if (category?.id === id) return category;
    },
    commit,
  };
}
