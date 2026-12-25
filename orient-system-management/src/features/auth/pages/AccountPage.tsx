import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Button,
  Card,
  Icon,
  Separator,
  Switch,
  useTheme,
} from "../../../design-system";
import { useApiClient } from "../../../shared/api/context";
import type { Session } from "../api/session";
import { authCopy as copy, roles } from "../copy";
import { useAuthAction } from "../hooks/useAuthAction";
import { AuthBusyError, signOut } from "../hooks/useSession";

export function AccountPage({
  user,
  signOutFailed,
}: {
  user: Session["user"];
  signOutFailed?: boolean;
}) {
  const { theme, setPreference } = useTheme();
  const client = useQueryClient();
  const request = useApiClient();
  const { pending, run } = useAuthAction();
  const [busy, setBusy] = useState(false);
  const role = roles[user.role];

  function logout() {
    setBusy(false);
    void run(
      (signal) => signOut(client, request, signal),
      (error) => setBusy(error instanceof AuthBusyError),
    );
  }

  return (
    <div className="grid min-w-0 max-w-[760px] gap-5">
      <h1 className="text-heading-1">{copy.account}</h1>
      <Card title={copy.personal} heading="h2">
        <div className="grid gap-(--space-10)">
          <div className="flex items-center gap-4">
            <Avatar name={user.name} size="large" />
            <div className="grid min-w-0 gap-1">
              <p className="text-heading-3 text-text">{user.name}</p>
              <p>{role}</p>
            </div>
          </div>
          <Separator />
          <dl aria-label={copy.readOnly} className="grid gap-3">
            {[
              [copy.fullName, user.name],
              [copy.email, user.email],
              [copy.role, role],
            ].map(([label, value]) => (
              <div className="grid gap-1" key={label}>
                <dt>{label}</dt>
                <dd className="text-body text-text">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Card>
      <Card title={copy.preferences} heading="h2">
        <div className="flex items-center gap-3">
          <span className="text-icon">
            <Icon name="Moon" />
          </span>
          <div className="grid min-w-0 grow gap-1">
            <label htmlFor="dark-mode" className="text-label text-text">
              {copy.dark}
            </label>
            <p id="theme-help">{copy.appearance}</p>
          </div>
          <Switch
            id="dark-mode"
            label=""
            aria-describedby="theme-help"
            checked={theme === "dark"}
            onChange={(event) =>
              setPreference(event.target.checked ? "dark" : "light")
            }
          />
        </div>
      </Card>
      <Card title={copy.session} heading="h2">
        <div className="grid justify-items-start gap-(--space-10)">
          <p>{copy.device}</p>
          {(busy || signOutFailed) && !pending && (
            <p role="alert" className="text-error">
              {busy ? copy.busy : copy.stillActive}
            </p>
          )}
          <Button variant="danger" disabled={pending} onClick={logout}>
            <span aria-live="polite">
              {pending ? copy.signingOut : copy.logout}
            </span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
