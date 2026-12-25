import { useEffect, useRef, useState } from "react";

// The form owns the request lifetime. The session query owns the outcome.
export function useAuthAction() {
  const current = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => () => current.current?.abort(), []);

  async function run(
    action: (signal: AbortSignal) => Promise<void>,
    onError: (error: unknown) => void,
  ) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setPending(true);
    try {
      await action(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) onError(error);
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return { pending, run };
}
