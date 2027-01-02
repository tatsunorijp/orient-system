import { useContext, useState, useCallback } from "react";
import { Image } from "../../../design-system";
import type { ProductDTO } from "../api/products";
import { useImagePreview } from "../hooks/useImagePreview";
import { PreviewContext } from "../hooks/previews";
import { productCopy } from "../productCopy";

function Thumbnail({ imageKey }: { imageKey: string }) {
  const { src, failed } = useImagePreview(imageKey, "thumbnail");
  if (failed) return <Image state="error" label={productCopy.previewError} />;
  return src ? (
    <Image
      state="ready"
      src={src}
      alt=""
      errorLabel={productCopy.previewError}
    />
  ) : (
    <Image state="loading" />
  );
}

export function MenuItem({ row }: { row: ProductDTO }) {
  const previews = useContext(PreviewContext);
  const [near, setNear] = useState(false);
  const observe = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) return previews?.observe(node, setNear);
    },
    [previews],
  );
  return (
    <div
      ref={row.imageKey ? observe : undefined}
      className="menu-item flex min-w-0 items-center gap-3"
    >
      {!row.imageKey ? (
        <Image state="noImage" />
      ) : typeof IntersectionObserver === "undefined" ? (
        <Image state="error" label={productCopy.previewError} />
      ) : near ? (
        <Thumbnail key={row.imageKey} imageKey={row.imageKey} />
      ) : (
        <Image state="loading" />
      )}
      <div className="min-w-0">
        <div className="text-label">{row.name}</div>
        {row.subtitle && (
          <div className="text-caption text-text-muted">{row.subtitle}</div>
        )}
      </div>
    </div>
  );
}
