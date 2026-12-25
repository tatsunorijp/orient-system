import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { Lookup } from "./api/session";
import { lifecycle, recheckSession, sessionKey } from "./sessionLifecycle";

const channelName = "orient-manager:session:v1";
const notice = "recheck";

export function connectSessionTabs(client: QueryClient) {
  const state = lifecycle(client);
  let channel: BroadcastChannel | undefined;
  let timer: number | undefined;
  let release: (() => void) | undefined;

  function receive() {
    if (state.tabBatch || state.recheck) return;
    // Invalidate immediately, but let notifications queued together share a GET.
    // A later event supersedes a read sent before the next cookie change.
    if (state.writer) state.recheck = true;
    state.tabBatch = new Promise<void>((resolve) => {
      release = resolve;
      timer = window.setTimeout(() => {
        delete state.tabBatch;
        resolve();
      }, 0);
    });
    recheckSession(client);
  }

  function resume(event: PageTransitionEvent) {
    if (event.persisted) receive();
  }
  function visibility() {
    // Verified sessions already revalidate through TanStack Query on focus.
    if (
      document.visibilityState === "visible" &&
      client.getQueryData<Lookup>(sessionKey)?.status === "denied"
    )
      receive();
  }

  try {
    channel = new BroadcastChannel(channelName);
    channel.onmessage = ({ data }) => {
      if (data === notice) receive();
    };
    state.notify = () => {
      try {
        channel?.postMessage(notice);
      } catch {
        // Channel availability must never change a confirmed POST outcome.
      }
    };
  } catch {
    document.addEventListener("visibilitychange", visibility);
  }
  window.addEventListener("pageshow", resume);
  return () => {
    window.clearTimeout(timer);
    delete state.tabBatch;
    release?.();
    window.removeEventListener("pageshow", resume);
    document.removeEventListener("visibilitychange", visibility);
    delete state.notify;
    if (channel) {
      channel.onmessage = null;
      channel.close();
    }
  };
}

export function useSessionSync(client: QueryClient) {
  useEffect(() => connectSessionTabs(client), [client]);
}
