import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Toast } from "../../../design-system";
import { catalogCopy as copy } from "../copy";

export function CategoryToast({
  title,
  covered,
  dismiss,
}: {
  title: string;
  covered: boolean;
  dismiss: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const remaining = useRef(4500);
  // A newer dialog covers the existing popover. Don't promote or announce
  // it again when that dialog closes, and count only time in the foreground.
  const [shown, setShown] = useState(false);
  if (!covered && !shown) setShown(true);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    return () => {
      const focused = element.contains(document.activeElement);
      element.hidePopover?.();
      if (focused) previous.current?.focus({ preventScroll: true });
    };
  }, [shown]);

  // Promote only after the containing dialog has run its showModal effect.
  useEffect(() => {
    if (shown) host.current?.showPopover?.();
  }, [shown]);

  useEffect(() => {
    if (!shown || covered) return;
    const start = performance.now();
    const timer = window.setTimeout(dismiss, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current -= performance.now() - start;
    };
  }, [shown, covered, dismiss]);

  if (!shown) return null;
  return (
    <div
      ref={host}
      popover={
        typeof HTMLElement.prototype.showPopover === "function"
          ? "manual"
          : undefined
      }
      className="category-toast"
      onFocus={(event) => {
        if (event.relatedTarget instanceof HTMLElement)
          previous.current = event.relatedTarget;
      }}
    >
      <Toast
        title={title}
        tone="success"
        dismiss={{ label: copy.dismiss, onClick: dismiss }}
      />
    </div>
  );
}
