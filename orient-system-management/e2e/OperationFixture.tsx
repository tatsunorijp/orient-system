import { useLayoutEffect, useRef, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { Button, Modal, TextField } from "../src/design-system";
import { signOut, useSession } from "../src/features/auth";
import {
  OperationFeedback,
  useBlockingOperation,
  type OperationState,
} from "../src/features/operations";
import { createApiClient, isRecord } from "../src/shared/api/client";
import { ApiClientContext } from "../src/shared/api/context";
import { apiBaseUrl } from "./api";

const api = createApiClient({ apiBaseUrl });

function Editor({
  state,
  onSave,
  onClose,
  onResolve,
}: {
  state: OperationState;
  onSave: (draft: string) => void;
  onClose: () => void;
  onResolve: () => void;
}) {
  const [draft, setDraft] = useState("");
  const needsReview = state.phase === "needsReconciliation";
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (state.phase === "needsReconciliation" && !state.showAlert)
      input.current?.focus();
  }, [state]);

  return (
    <Modal open title="Editor" closeLabel="Close editor" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave(draft);
        }}
      >
        <TextField
          ref={input}
          label="Draft"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" disabled={needsReview}>
          Save
        </Button>
        {needsReview && (
          <>
            <p>Review required</p>
            <Button
              onClick={() => {
                onResolve();
                input.current?.focus();
              }}
            >
              Resolve reconciliation
            </Button>
          </>
        )}
      </form>
    </Modal>
  );
}

function Workflow({
  editing,
  onCommit,
  onClose,
}: {
  editing: boolean;
  onCommit: () => void;
  onClose: () => void;
}) {
  const operation = useBlockingOperation();

  function save(draft: string) {
    operation.submit({
      method: "POST",
      path: "/api/v1/admin/categories",
      json: { name: draft },
      decode: (value) =>
        isRecord(value) && value.saved === true ? true : undefined,
      commit: () => {
        onCommit();
      },
    });
  }

  return (
    <>
      {editing && (
        <Editor
          state={operation.state}
          onSave={save}
          onClose={onClose}
          onResolve={operation.resolveReconciliation}
        />
      )}
      <OperationFeedback {...operation} />
    </>
  );
}

function Caller() {
  const client = useQueryClient();
  const session = useSession();
  const [view, setView] = useState<"away" | "closed" | "editing">("closed");
  const [commits, setCommits] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const mounted = view !== "away" && session.status === "verified";
  const open = mounted && view === "editing";
  useLayoutEffect(() => {
    if (!open && document.activeElement === document.body)
      opener.current?.focus();
  }, [open]);
  return (
    <>
      <button ref={opener} onClick={() => setView("editing")}>
        Open editor
      </button>
      <button onClick={() => setView("away")}>Unmount workflow</button>
      <button
        onClick={() => void signOut(client, api, new AbortController().signal)}
      >
        Retire session
      </button>
      <output>Commits {commits}</output>
      {mounted && (
        <Workflow
          editing={open}
          onClose={() => setView("closed")}
          onCommit={() => {
            setCommits((count) => count + 1);
            setView("closed");
          }}
        />
      )}
    </>
  );
}

export function OperationFixture() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <ApiClientContext value={api}>
        <Caller />
      </ApiClientContext>
    </QueryClientProvider>
  );
}
