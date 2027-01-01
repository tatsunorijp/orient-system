import { expect, test } from "vitest";
import { normalizedName, validCategorySearch } from "./fields";
import { categoryWrite, validateDraft } from "./categoryWrites";
import { pageOffset } from "../queries/catalog";

test("validates trimmed UTF-16 units without flattening description lines", () => {
  const name = "🍱".repeat(50);
  const description = "🍵".repeat(500);
  expect(validateDraft(" " + name + " ", description)).toEqual({
    fields: { name, description },
  });
  expect(validateDraft(name + "a", "")).toMatchObject({ invalidName: true });
  expect(validateDraft(name, description + "a")).toMatchObject({
    invalidDescription: true,
  });
  expect(validateDraft("  Café  ", "  \n ")).toEqual({
    fields: { name: "Café", description: null },
  });
  expect(validateDraft("A", " a\nb ")).toEqual({
    fields: { name: "A", description: "a\nb" },
  });
  for (const value of [
    "",
    "   ",
    "\u0301",
    "a\tb",
    "a\u007fb",
    "a\u2028b",
    "a\u2029b",
  ])
    expect(validateDraft(value, "")).toMatchObject({ invalidName: true });
  expect(normalizedName("  CAFe\u0301  %_ ")).toBe("cafe  %_");
  expect(validCategorySearch(" \u0301 ")).toBe(false);
  expect(validCategorySearch("  " + description)).toBe(true);
  expect(validCategorySearch(description + "a")).toBe(false);
});

test("rejects unsafe offsets and snapshots the PATCH identity and fields", () => {
  expect(pageOffset(3, 25)).toBe(50);
  for (const invalid of [0, 1.5, Number.MAX_SAFE_INTEGER, Infinity])
    expect(() => pageOffset(invalid, 10)).toThrow();
  const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
  const draft = {
    method: "PATCH" as const,
    id: id.toUpperCase(),
    expectedVersion: 4,
    name: "Tea",
    description: null,
  };
  const write = categoryWrite(draft, () => undefined);
  draft.id = "other";
  draft.name = "Changed";
  draft.expectedVersion = 9;
  expect(write.path).toBe("/api/v1/admin/categories/" + id);
  expect(write.json).toEqual({
    expectedVersion: 4,
    name: "Tea",
    description: null,
  });
});

test("rejects lone surrogates before building a write or a search, preserving supplementary pairs", () => {
  for (const invalid of ["a\ud800", "\udfffA"]) {
    expect(validCategorySearch(invalid)).toBe(false);
    expect(validateDraft(invalid, invalid)).toEqual({
      invalidName: true,
      invalidDescription: true,
    });
    for (const fields of [
      { name: invalid, description: null },
      { name: "日本", description: invalid },
    ]) {
      expect(() =>
        categoryWrite({ method: "POST", ...fields }, () => undefined),
      ).toThrow();
      expect(() =>
        categoryWrite(
          {
            method: "PATCH",
            id: "715aa502-3805-4b2b-9acd-53ec251462d1",
            expectedVersion: 1,
            ...fields,
          },
          () => undefined,
        ),
      ).toThrow();
    }
  }
  const text = "日本🍱 Café Cafe\u0301";
  expect(validCategorySearch(text)).toBe(true);
  expect(validateDraft(text, text + "\n🍵").fields).toEqual({
    name: text,
    description: text + "\n🍵",
  });
});
