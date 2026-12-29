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
} from "../src/features/operations";
import { createApiClient, isRecord } from "../src/shared/api/client";
import { ApiClientContext } from "../src/shared/api/context";
import { apiBaseUrl } from "./api";

const api = createApiClient({ apiBaseUrl });

function Editor({
  onCommit,
  onClose,
}: {
  onCommit: () => void;
  onClose: () => void;
}) {
  const operation = useBlockingOperation();
  const [draft, setDraft] = useState("");
  const needsReview = operation.state.phase === "needsReconciliation";
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (
      operation.state.phase === "needsReconciliation" &&
      !operation.state.showAlert
    )
      input.current?.focus();
  }, [operation.state]);

  function save() {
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
      <Modal open title="Editor" closeLabel="Close editor" onClose={onClose}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save();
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
          {needsReview && <p>Review required</p>}
        </form>
      </Modal>
      <OperationFeedback {...operation} />
    </>
  );
}

function Workflow() {
  const client = useQueryClient();
  const session = useSession();
  const [editing, setEditing] = useState(false);
  const [commits, setCommits] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const open = editing && session.status === "verified";
  useLayoutEffect(() => {
    if (!open && document.activeElement === document.body)
      opener.current?.focus();
  }, [open]);
  return (
    <>
      <button ref={opener} onClick={() => setEditing(true)}>
        Open editor
      </button>
      <button onClick={() => setEditing(false)}>Unmount editor</button>
      <button
        onClick={() => void signOut(client, api, new AbortController().signal)}
      >
        Retire session
      </button>
      <output>Commits {commits}</output>
      {open && (
        <Editor
          onClose={() => setEditing(false)}
          onCommit={() => {
            setCommits((count) => count + 1);
            setEditing(false);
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
        <Workflow />
      </ApiClientContext>
    </QueryClientProvider>
  );
}
