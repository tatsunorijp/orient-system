import { useState } from "react";
import { Alert, Button, Card, Modal, TextField, Toast } from "./index";
export default { title: "Feedback" };
export function Cards() {
  return (
    <div className="grid gap-3 max-w-[324px]">
      {(["outlined", "elevated", "plain"] as const).map((variant) => (
        <Card
          key={variant}
          title="Item details"
          heading="h2"
          icon="Package"
          variant={variant}
        >
          A short description that wraps onto another line on narrow displays.
        </Card>
      ))}
    </div>
  );
}
function Message({ tone }: { tone: "success" | "error" }) {
  const [visible, setVisible] = useState(true);
  const success = tone === "success";
  return visible ? (
    <Toast
      tone={tone}
      title={success ? "Changes saved" : "Unable to save"}
      dismiss={{ label: "Dismiss " + tone, onClick: () => setVisible(false) }}
    >
      {success
        ? "Your changes are up to date."
        : "Check the required fields and try again."}
    </Toast>
  ) : (
    <Button onClick={() => setVisible(true)}>Show {tone}</Button>
  );
}
export function Toasts() {
  return (
    <div className="grid gap-3">
      <Message tone="success" />
      <Message tone="error" />
    </div>
  );
}
export function Dialogs() {
  const [dialog, setDialog] = useState<"alert" | "modal" | "notice" | null>(
    null,
  );
  const [count, setCount] = useState(0);
  const close = () => setDialog(null);
  return (
    <div className="flex flex-wrap gap-4">
      <Button onClick={() => setDialog("alert")}>Open alert</Button>
      <Button onClick={() => setDialog("modal")}>Open modal</Button>
      <Button onClick={() => setDialog("notice")}>Open notice</Button>
      <output>Confirmed {count}</output>
      <Alert
        open={dialog === "alert"}
        onClose={close}
        title="Apply changes?"
        subtitle="Review the selection"
        description="You can return to the previous step to make adjustments."
        closeLabel="Close"
        cancelLabel="Cancel"
        action={{
          label: "Confirm",
          onClick: () => {
            setCount(count + 1);
            close();
          },
        }}
      />
      <Alert
        open={dialog === "notice"}
        title="Changes saved"
        closeLabel="Close"
        onClose={close}
      />
      <Modal
        open={dialog === "modal"}
        title="Details"
        onClose={close}
        closeLabel="Close"
      >
        <TextField label="Name" />
        {Array.from({ length: 20 }, (_, i) => (
          <p className="mt-4 text-body" key={i}>
            The description can span multiple lines while the dialog scrolls
            independently.
          </p>
        ))}
      </Modal>
    </div>
  );
}
