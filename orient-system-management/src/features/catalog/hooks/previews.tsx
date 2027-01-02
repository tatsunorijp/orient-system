import { createContext, useState, type ReactNode } from "react";

// One instance per mounted Catalog (installation and Auth generation).
// TanStack Query owns the bytes and deduplicates keys before admission.
function createPreviews() {
  const targets = new Map<Element, (near: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  const waiting = new Map<string, () => void>();
  let running = 0;

  function observe(element: Element, change: (near: boolean) => void) {
    if (typeof IntersectionObserver === "undefined") return;
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          targets.get(entry.target)?.(entry.isIntersecting);
      },
      { rootMargin: "160px 0px" },
    );
    targets.set(element, change);
    observer.observe(element);
    return () => {
      targets.delete(element);
      observer?.unobserve(element);
      if (!targets.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  }

  async function acquire(key: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (running >= 4) {
      await new Promise<void>((resolve, reject) => {
        function cancel() {
          waiting.delete(key);
          reject(signal.reason);
        }
        waiting.set(key, () => {
          waiting.delete(key);
          signal.removeEventListener("abort", cancel);
          running++;
          resolve();
        });
        signal.addEventListener("abort", cancel, { once: true });
      });
    } else running++;
    return () => {
      running--;
      if (running < 4) waiting.values().next().value?.();
    };
  }

  return {
    observe,
    acquire,
    // An editor joining an already queued query can start it immediately.
    prioritize(key: string) {
      waiting.get(key)?.();
    },
  };
}

export const PreviewContext = createContext<ReturnType<
  typeof createPreviews
> | null>(null);

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [previews] = useState(createPreviews);
  return <PreviewContext value={previews}>{children}</PreviewContext>;
}
