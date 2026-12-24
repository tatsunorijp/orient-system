export function Separator({
  orientation = "horizontal",
  contrast = "subtle",
}: {
  orientation?: "horizontal" | "vertical";
  contrast?: "subtle" | "strong";
}) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      data-ui="separator"
      data-contrast={contrast}
    />
  );
}
