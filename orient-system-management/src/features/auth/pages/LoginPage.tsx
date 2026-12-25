import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, TextField } from "../../../design-system";
import { ApiError } from "../../../shared/api/client";
import { useApiClient } from "../../../shared/api/context";
import { signInRejection } from "../api/session";
import { authCopy as copy } from "../copy";
import { useAuthAction } from "../hooks/useAuthAction";
import { AuthBusyError, signIn } from "../hooks/useSession";

function clearOnUnmount(input: HTMLInputElement | null) {
  if (input)
    return () => {
      input.value = "";
    };
}

function signInMessage(error: unknown) {
  if (error instanceof AuthBusyError) return copy.busy;
  const rejection = signInRejection(error);
  if (rejection) return copy[rejection];
  if (error instanceof ApiError) {
    if (error.kind === "timeout" || error.kind === "network")
      return copy[error.kind];
    if (error.status === 503) return copy.unavailable;
    if (error.status === 403) return copy.origin;
  }
  return copy.uncertain;
}

function retryDelay(value: string) {
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Math.min(Math.max(delay, 0), 2147483647);
}

export function LoginPage({
  brand,
  expired,
  checking,
  failure,
}: {
  brand: ReactNode;
  expired?: string;
  checking?: string;
  failure?: { message: string; retry: () => void };
}) {
  const request = useApiClient();
  const client = useQueryClient();
  const { pending, run } = useAuthAction();
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>(
    {},
  );
  const [message, setMessage] = useState("");
  const [limited, setLimited] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || limited) return;
    const address = event.currentTarget.elements.namedItem("email");
    const secret = event.currentTarget.elements.namedItem("password");
    if (
      !(address instanceof HTMLInputElement) ||
      !(secret instanceof HTMLInputElement)
    )
      return;
    const invalidEmail = !address.validity.valid || address.value.length > 254;
    const invalidPassword = !secret.value || secret.value.length > 128;
    setErrors({
      email: invalidEmail ? copy.invalidEmail : undefined,
      password: invalidPassword ? copy.invalidPassword : undefined,
    });
    setMessage("");
    if (invalidEmail || invalidPassword) {
      (invalidEmail ? address : secret).focus();
      return;
    }
    void run(
      async (signal) => {
        await signIn(
          client,
          request,
          { email: address.value, password: secret.value },
          signal,
        );
        secret.value = "";
      },
      (error) => {
        setMessage(signInMessage(error));
        if (
          error instanceof ApiError &&
          signInRejection(error) === "rateLimit" &&
          error.retryAfter
        ) {
          const delay = retryDelay(error.retryAfter);
          if (delay > 0) {
            setLimited(true);
            timer.current = window.setTimeout(() => {
              setLimited(false);
              setMessage("");
            }, delay);
          }
        }
      },
    );
  }

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="grid w-full min-w-0 max-w-96 gap-8">
        <div className="flex justify-center">{brand}</div>
        {checking ? (
          <p role="status" className="text-body text-center">
            {checking}
          </p>
        ) : (
          <>
            <div className="grid gap-2 text-center">
              <h1 className="text-display">{copy.login}</h1>
              <p className="text-body text-text-muted">{copy.introduction}</p>
              {expired && (
                <p role="status" className="text-body-small">
                  {expired}
                </p>
              )}
            </div>
            {failure ? (
              <div className="grid gap-5">
                <p role="alert" className="text-body-small text-error">
                  {message || failure.message}
                </p>
                <Button
                  onClick={() => {
                    setMessage("");
                    failure.retry();
                  }}
                >
                  {copy.verify}
                </Button>
              </div>
            ) : (
              <form
                noValidate
                onSubmit={submit}
                className="grid min-w-0 gap-8"
                aria-busy={pending}
              >
                <div className="grid min-w-0 gap-5">
                  <TextField
                    name="email"
                    label={copy.email}
                    type="email"
                    required
                    autoComplete="username"
                    placeholder={copy.emailHint}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    error={errors.email}
                    disabled={pending}
                  />
                  <TextField
                    name="password"
                    ref={clearOnUnmount}
                    type="password"
                    required
                    autoComplete="current-password"
                    label={copy.password}
                    placeholder={copy.passwordHint}
                    showPasswordLabel={copy.show}
                    hidePasswordLabel={copy.hide}
                    error={errors.password}
                    disabled={pending}
                  />
                </div>
                <div className="grid gap-2">
                  {message && (
                    <p role="alert" className="text-body-small text-error">
                      {message}
                    </p>
                  )}
                  <Button
                    type="submit"
                    size="large"
                    disabled={pending || limited}
                  >
                    <span aria-live="polite">
                      {pending ? copy.signingIn : copy.login}
                    </span>
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
