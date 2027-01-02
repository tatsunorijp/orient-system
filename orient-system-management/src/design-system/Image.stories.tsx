import { Image } from "./index";

export default { title: "Image", component: Image };

const landscape =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#97d3d6"/><circle cx="75" cy="26" r="14" fill="#ffe398"/><path d="M0 74L40 28L95 80H0" fill="#317877"/><path d="M10 80L92 42L120 65V80" fill="#173f42"/></svg>',
  );

export function States() {
  return (
    <div className="flex flex-wrap gap-4">
      <Image state="loading" label="Loading" />
      <Image state="ready" src={landscape} alt="Sun over the hills" />
      <Image state="error" label="Image unavailable" />
      <Image state="noImage" label="No image" />
    </div>
  );
}
