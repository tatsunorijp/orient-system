import { useContext, useEffect, useLayoutEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApiClient } from "../../../shared/api/context";
import { withRequestTimeout } from "../../../shared/api/transport";
import { privateQuery } from "../../auth";
import { catalogKeys } from "../queries/keys";
import { verifyPreview } from "../images";
import { PreviewContext } from "./previews";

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

export function useImagePreview(
  key: string | null | undefined,
  usage: "thumbnail" | "editor",
  local?: Blob | null,
) {
  const client = useQueryClient();
  const api = useApiClient();
  const previews = useContext(PreviewContext);
  const query = useQuery({
    ...privateQuery(client, catalogKeys.preview(key ?? ""), async (signal) => {
      if (!key) throw new Error("Missing preview key");
      const release =
        usage === "thumbnail"
          ? await previews?.acquire(key, signal)
          : undefined;
      if (signal.aborted) {
        release?.();
        signal.throwIfAborted();
      }
      return withRequestTimeout(signal, async (inner) => {
        try {
          return await verifyPreview(await api.preview(key, inner), inner);
        } finally {
          // Native bitmap decoding may finish after cancellation. Keep its
          // slot until verification has closed any late bitmap.
          release?.();
        }
      });
    }),
    enabled: !!key,
    subscribed: !!key,
    gcTime: 0,
    staleTime: Infinity,
    ...(usage === "thumbnail" && {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retryOnMount: false,
    }),
  });
  useEffect(() => {
    if (usage === "editor" && key) previews?.prioritize(key);
  }, [previews, key, usage]);
  const failed = !!key && (query.isError || query.isPaused);
  const src = useObjectUrl(local ?? (key && !failed ? query.data : undefined));
  return { src, failed, query };
}
