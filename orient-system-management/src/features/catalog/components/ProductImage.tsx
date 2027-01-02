import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ImageUploadField } from "../../../design-system";
import { useApiClient } from "../../../shared/api/context";
import { withRequestTimeout } from "../../../shared/api/transport";
import { privateQuery } from "../../auth";
import { catalogCopy } from "../copy";
import { productCopy as copy } from "../productCopy";
import type { Photo } from "../api/productWrites";
import { catalogKeys } from "../queries/keys";
import { optimizeImage, verifyPreview } from "../images";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";

function useObjectUrl(blob?: Blob) {
  const [preview, setPreview] = useState<{ blob: Blob; src: string }>();
  if (preview && preview.blob !== blob) setPreview(undefined);
  useLayoutEffect(() => {
    if (!blob) return;
    const src = URL.createObjectURL(blob);
    let live = true;
    queueMicrotask(() => {
      if (live) setPreview({ blob, src });
    });
    return () => {
      live = false;
      URL.revokeObjectURL(src);
    };
  }, [blob]);
  return preview && preview.blob === blob ? preview.src : undefined;
}
export function ProductImage({
  workflow,
  imageKey,
  photo,
  disabled,
  change,
}: {
  workflow: CatalogWorkflow;
  imageKey?: string | null;
  photo: Photo;
  disabled: boolean;
  change: (value: Photo) => void;
}) {
  const client = useQueryClient(),
    api = useApiClient();
  const key = photo === undefined ? imageKey : undefined;
  const query = useQuery({
    ...privateQuery(client, catalogKeys.preview(key ?? ""), (signal) =>
      withRequestTimeout(signal, async (inner) =>
        verifyPreview(await api.preview(key ?? "", inner), inner),
      ),
    ),
    enabled: !!key,
    subscribed: !!key,
    gcTime: 0,
    staleTime: Infinity,
  });
  const [error, setError] = useState(false);
  const task = useRef<AbortController | null>(null);
  const src = useObjectUrl(photo ?? (key ? query.data : undefined));
  const failed = !!key && (query.isError || query.isPaused);
  useEffect(
    () => () => {
      task.current?.abort();
      task.current = null;
    },
    [],
  );
  async function select(file: File) {
    if (disabled || workflow.loading) return;
    task.current?.abort();
    const owner = new AbortController();
    task.current = owner;
    workflow.setPreparing(true);
    setError(false);
    try {
      const result = await withRequestTimeout(owner.signal, (signal) =>
        optimizeImage(file, signal),
      );
      if (!owner.signal.aborted && workflow.discard(true)) change(result);
    } catch {
      if (!owner.signal.aborted) setError(true);
    } finally {
      if (task.current === owner) {
        task.current = null;
        workflow.setPreparing(false);
      }
    }
  }
  function remove(value: Photo) {
    if (disabled || workflow.loading || !workflow.discard()) return;
    setError(false);
    change(value);
  }
  return (
    <div className="grid gap-2">
      <ImageUploadField
        label={copy.image}
        selectLabel={copy.select}
        removeLabel={copy.remove}
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled}
        hasImage={!!key}
        hint={key && query.isFetching ? copy.previewLoading : undefined}
        error={
          error ? copy.invalidImage : failed ? copy.previewError : undefined
        }
        preview={src ? { src, alt: copy.image } : undefined}
        onSelect={(file) => void select(file)}
        onRemove={() => remove(photo ? undefined : null)}
      />
      {failed && (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {catalogCopy.retry}
        </Button>
      )}
      {photo === null && imageKey && !disabled && (
        <Button variant="secondary" onClick={() => remove(undefined)}>
          {copy.restore}
        </Button>
      )}
    </div>
  );
}
