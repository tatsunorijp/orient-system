const graphemes = new Intl.Segmenter("es", { granularity: "grapheme" });

function initial(part: string) {
  // Uppercasing can expand a single letter into multiple characters.
  const first = graphemes.segment(part).containing(0)?.segment ?? "";
  return graphemes.segment(first.toUpperCase()).containing(0)?.segment ?? "";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/u);
  const first = parts[0];
  if (!first) return "?";
  return initial(first) + (parts.length > 1 ? initial(parts.at(-1) ?? "") : "");
}

export function Avatar({
  name,
  size = "medium",
}: {
  name: string;
  size?: "small" | "medium" | "large";
}) {
  return (
    <span aria-hidden="true" data-ui="avatar" data-size={size}>
      {initials(name)}
    </span>
  );
}
