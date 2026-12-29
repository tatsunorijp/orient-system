import { expect, type Locator, type Page } from "@playwright/test";

export async function story(page: Page, id: string, theme = "light") {
  const response = await page.goto(
    "http://127.0.0.1:4174/iframe.html?viewMode=story&id=" +
      id +
      "&globals=theme:" +
      theme,
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  return response;
}

export function color(
  target: Locator,
  property = "color",
  pseudo: string | null = null,
) {
  return target.evaluate(
    (node, { property, pseudo }) =>
      getComputedStyle(node, pseudo).getPropertyValue(property),
    { property, pseudo },
  );
}

export function contrast(first: string, second: string) {
  function luminance(color: string) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (!rgb) throw new Error("Expected an opaque sRGB color, got " + color);
    const linear = (index: number) => {
      const c = Number(rgb[index]) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(1) + 0.7152 * linear(2) + 0.0722 * linear(3);
  }
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
