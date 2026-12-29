import { StrictMode, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Alert,
  Button,
  LoadingModal,
  Modal,
  Pagination,
} from "../src/design-system";
import { OperationFixture } from "./OperationFixture";
import "../src/styles.css";

function Dialogs() {
  const editorOpener = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"editor" | "alert" | "finished" | null>(
    null,
  );
  useLayoutEffect(() => {
    if (dialog === "finished" && document.activeElement === document.body) {
      editorOpener.current?.focus();
    }
  }, [dialog]);
  const [loading, setLoading] = useState(false);
  const [newer, setNewer] = useState(false);
  const [action, setAction] = useState<"ready" | "disabled" | "removed">(
    "ready",
  );
  const close = () => setDialog(null);
  const start = () => setLoading(true);

  return (
    <>
      <button ref={editorOpener} onClick={() => setDialog("editor")}>
        Open editor
      </button>
      <button onClick={() => setDialog("alert")}>Open alert</button>
      <button onClick={() => setLoading(false)}>Finish</button>
      <button
        onClick={() => {
          setLoading(false);
          setDialog("finished");
        }}
      >
        Finish both
      </button>
      <button onClick={() => setAction("disabled")}>Disable action</button>
      <button onClick={() => setAction("removed")}>Remove action</button>
      <button onClick={() => setNewer(true)}>Open newer</button>
      <button onClick={() => root.unmount()}>Unmount</button>
      <Modal
        open={dialog === "editor"}
        title="Editor"
        closeLabel="Close"
        onClose={close}
      >
        {action !== "removed" && (
          <Button disabled={action === "disabled"} onClick={start}>
            Save
          </Button>
        )}
      </Modal>
      <Alert
        open={dialog === "alert"}
        title="Confirmation"
        closeLabel="Close"
        onClose={close}
        cancelLabel="Cancel"
        action={{ label: "Save", onClick: start }}
      />
      {(loading || location.search === "?controlled") && (
        <LoadingModal open={loading} title="Working" />
      )}
      <Modal
        open={newer}
        title="Newer"
        closeLabel="Close newer"
        onClose={() => setNewer(false)}
      />
    </>
  );
}

function ControlledPages() {
  const [page, setPage] = useState(2);
  const [requested, setRequested] = useState(page);
  const [total, setTotal] = useState(30);
  const [size, setSize] = useState(10);
  return (
    <>
      <Pagination
        page={page}
        totalItems={total}
        pageSize={size}
        pageSizes={[10, 25]}
        onPageChange={setRequested}
        onPageSizeChange={setSize}
        labels={{
          navigation: "Pages",
          pageSize: "Size",
          previous: "Previous",
          next: "Next",
          page: (number) => "Page " + number,
        }}
      />
      <output>{requested}</output>
      <button onClick={() => setPage(requested)}>Accept</button>
      <button onClick={() => setTotal(20)}>Reduce total</button>
      <button onClick={() => setSize(25)}>Increase size</button>
    </>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing test root");
const root = createRoot(container);
root.render(
  <StrictMode>
    {location.search === "?operation" ? (
      <OperationFixture />
    ) : location.search === "?pages" ? (
      <ControlledPages />
    ) : (
      <Dialogs />
    )}
  </StrictMode>,
);
