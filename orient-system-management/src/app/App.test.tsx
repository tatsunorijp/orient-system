import {
  QueryClient,
  focusManager,
  onlineManager,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createThemeController } from "../design-system";
import { sessionKey } from "../features/auth";
import { App } from "./App";
import { copy } from "./copy";
import { ErrorBoundary } from "./providers/ErrorBoundary";

const user = {
  id: "5a26067f-82da-4993-9b8f-7df4dd45e153",
  name: "Example",
  email: "user@example.com",
  role: "user",
  isActive: true,
  lastLoginAt: null,
  createdAt: "2025-01-01T12:00:00Z",
  updatedAt: "2025-01-01T12:00:00Z",
};

function success(profile = user, lifetime = 3600000) {
  return Response.json({
    data: {
      user: profile,
      expiresAt: new Date(Date.now() + lifetime).toISOString(),
    },
  });
}

function failure(status: number, code: string) {
  return Response.json(
    {
      error: {
        code,
        message: "private details",
        requestId: "33af96ee-49b1-42d4-88d7-f07e5e42465c",
      },
    },
    { status },
  );
}

function deferredResponse() {
  let resolve: (response: Response) => void = () => {
    throw new Error("Missing request");
  };
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const lookup = { queryKey: sessionKey };
const privateKey = ["private", "example"];
function start(path = "/dashboard") {
  window.history.replaceState(null, "", path);
  const client = new QueryClient();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      Response.json({ apiBaseUrl: "https://api.example.com" }),
    );
  vi.stubGlobal("fetch", fetch);
  const mount = () =>
    render(<App client={client} theme={createThemeController()} />);
  return { client, fetch, mount };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  window.history.replaceState(null, "", "/");
});

test("identifies the Manager on the public route without config, forms or session requests", () => {
  const { mount, fetch } = start("/login");
  mount();
  const main = screen.getByRole("main");
  expect(
    within(main).getByRole("heading", {
      level: 1,
      name: "Orient System Manager",
    }),
  ).toBeVisible();
  expect(screen.getByText(copy.login)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test("waits for identity on root redirect and re-entry, reusing only the installation config", async () => {
  const { mount, fetch } = start("/");
  const first = deferredResponse();
  const second = deferredResponse();
  fetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const app = mount();
  await screen.findByText(copy.checking);
  expect(location.pathname).toBe("/dashboard");
  expect(screen.queryByRole("navigation")).toBeNull();
  first.resolve(success());
  await screen.findByRole("heading", { name: copy.dashboard });
  app.unmount();
  mount();
  await screen.findByText(copy.checking);
  expect(screen.queryByRole("navigation")).toBeNull();
  second.resolve(failure(401, "UNAUTHENTICATED"));
  await screen.findByText(copy.login);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test.each(["UNAUTHENTICATED", "SESSION_EXPIRED"])(
  "replaces cached access after %s and discards late private results",
  async (code) => {
    const { mount, client, fetch } = start("/dashboard?token=private#secret");
    const pending = deferredResponse();
    fetch.mockResolvedValueOnce(success()).mockReturnValueOnce(pending.promise);
    mount();
    await screen.findByRole("heading", { name: copy.dashboard });
    const obsolete = deferredResponse();
    const abort = vi.fn();
    const work = client.prefetchQuery({
      queryKey: privateKey,
      queryFn: ({ signal }) => {
        signal.addEventListener("abort", abort);
        return obsolete.promise;
      },
    });
    act(() => {
      void client.refetchQueries(lookup);
    });
    expect(screen.getByRole("heading", { name: copy.dashboard })).toBeVisible();
    pending.resolve(failure(401, code));
    await screen.findByText(copy.login);
    expect(screen.queryByText(copy.expired) !== null).toBe(
      code === "SESSION_EXPIRED",
    );
    expect(location.pathname).toBe("/login");
    expect(history.state.usr).toEqual({
      returnTo: "/dashboard",
      expired: code === "SESSION_EXPIRED",
    });
    expect(client.getQueryData(sessionKey)).toEqual({
      status: "denied",
      expired: code === "SESSION_EXPIRED",
    });
    expect(abort).toHaveBeenCalledOnce();
    obsolete.resolve(success());
    await work;
    expect(client.getQueryState(privateKey)).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

test.each([
  ["FORBIDDEN", 403],
  ["CSRF_INVALID", 403],
  ["SERVICE_UNAVAILABLE", 503],
  ["network", 0],
] as const)(
  "blocks cached success on %s, preserves identity and waits for manual retry",
  async (code, status) => {
    const { mount, client, fetch } = start();
    fetch.mockResolvedValueOnce(success());
    if (status) fetch.mockResolvedValueOnce(failure(status, code));
    else fetch.mockRejectedValueOnce(new Error("private details"));
    fetch.mockResolvedValueOnce(success());
    mount();
    await screen.findByRole("heading", { name: copy.dashboard });
    client.setQueryData(privateKey, "cached");
    await act(async () => {
      await client.refetchQueries(lookup);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      status === 403 ? copy.access : copy.unavailable,
    );
    expect(location.pathname).toBe("/dashboard");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByText("private details")).toBeNull();
    expect(client.getQueryData(privateKey)).toBe("cached");
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    await screen.findByRole("heading", { name: copy.dashboard });
    expect(fetch).toHaveBeenCalledTimes(4);
  },
);

test.each([
  [
    "native-shaped session denial",
    () =>
      Response.json(
        { code: "SESSION_EXPIRED", message: "unexpected" },
        { status: 401 },
      ),
  ],
  ["unknown denial", () => failure(401, "OTHER")],
  ["non-JSON denial", () => new Response("unexpected", { status: 401 })],
  ["inactive profile", () => success({ ...user, isActive: false })],
  ["malformed profile", () => success({ ...user, role: "other" })],
  ["expired success", () => success(user, -1)],
  [
    "invalid JSON",
    () =>
      new Response("{", { headers: { "Content-Type": "application/json" } }),
  ],
] as const)("never restores stale data after %s", async (_, response) => {
  const { mount, client, fetch } = start();
  fetch.mockResolvedValueOnce(success()).mockResolvedValueOnce(response());
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  client.setQueryData(privateKey, "cached");
  await act(async () => {
    await client.refetchQueries(lookup);
  });
  await screen.findByRole("alert");
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByText(copy.expired)).toBeNull();
  expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
  expect(client.getQueryState(privateKey)).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("focus and reconnect revalidate access and identity changes clear private queries", async () => {
  const { mount, client, fetch } = start();
  fetch
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(
      success({ ...user, id: "9344189d-0a43-4b5b-bc16-6b9d871771a5" }),
    );
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  client.setQueryData(privateKey, "cached");
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(client.getQueryData(privateKey)).toBe("cached");
  onlineManager.setOnline(false);
  onlineManager.setOnline(true);
  await waitFor(() => expect(client.getQueryState(privateKey)).toBeUndefined());
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("cancels an obsolete session lookup before a new denial wins", async () => {
  const { mount, client, fetch } = start();
  const pending = deferredResponse();
  fetch
    .mockResolvedValueOnce(success())
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(failure(401, "UNAUTHENTICATED"));
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  const old = client.refetchQueries(lookup);
  const signal = fetch.mock.calls[2]?.[1]?.signal;
  await act(async () => {
    await client.invalidateQueries(lookup);
  });
  await screen.findByText(copy.login);
  expect(signal?.aborted).toBe(true);
  pending.resolve(success());
  await old;
  expect(client.getQueryData(sessionKey)).toEqual({
    status: "denied",
    expired: false,
  });
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("hides the shell at the fixed deadline and lets only the server identify expiry", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { mount, fetch } = start();
  const next = deferredResponse();
  fetch
    .mockResolvedValueOnce(success(user, 60000))
    .mockReturnValueOnce(next.promise);
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60010);
  });
  await screen.findByText(copy.checking);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByText(copy.expired)).toBeNull();
  next.resolve(failure(401, "UNAUTHENTICATED"));
  await screen.findByText(copy.login);
  expect(screen.queryByText(copy.expired)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("recovers from an unexpected render failure without exposing the exception", () => {
  let broken = true;
  function Page() {
    if (broken) throw new Error("private details");
    return <p>Recovered</p>;
  }
  render(
    <ErrorBoundary>
      <Page />
    </ErrorBoundary>,
    { onCaughtError: () => undefined },
  );
  expect(screen.getByRole("alert")).toHaveTextContent(copy.unexpected);
  expect(screen.queryByText("private details")).toBeNull();
  broken = false;
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Recovered")).toBeVisible();
});

test("role changes cancel private work and evict data for the same user", async () => {
  const { mount, client, fetch } = start();
  fetch
    .mockResolvedValueOnce(success({ ...user, role: "admin" }))
    .mockResolvedValueOnce(success());
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  client.setQueryData(privateKey, "admin data");
  const pending = deferredResponse();
  const abort = vi.fn();
  const work = client.prefetchQuery({
    queryKey: privateKey,
    queryFn: ({ signal }) => {
      signal.addEventListener("abort", abort);
      return pending.promise;
    },
  });
  await act(async () => {
    await client.refetchQueries(lookup);
  });
  expect(abort).toHaveBeenCalledOnce();
  expect(client.getQueryState(privateKey)).toBeUndefined();
  pending.resolve(success());
  await work;
  expect(client.getQueryState(privateKey)).toBeUndefined();
  expect(client.getQueryData(sessionKey)).toMatchObject({
    status: "verified",
    session: { user },
  });
  expect(screen.getByRole("heading", { name: copy.dashboard })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("profile edits with unchanged identity and role retain private data", async () => {
  const { mount, client, fetch } = start();
  fetch
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(success({ ...user, name: "New name" }));
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  client.setQueryData(privateKey, "cached");
  await act(async () => {
    await client.refetchQueries(lookup);
  });
  expect(client.getQueryData(privateKey)).toBe("cached");
  expect(client.getQueryData(sessionKey)).toMatchObject({
    session: { user: { name: "New name" } },
  });
});

test("session timeout withholds the shell and recovers with the same identity on manual retry", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { mount, client, fetch } = start();
  fetch
    .mockResolvedValueOnce(success())
    .mockReturnValueOnce(deferredResponse().promise)
    .mockResolvedValueOnce(success());
  mount();
  await screen.findByRole("heading", { name: copy.dashboard });
  client.setQueryData(privateKey, "cached");
  await act(async () => {
    const lookupWork = client.refetchQueries(lookup);
    await vi.advanceTimersByTimeAsync(15001);
    await lookupWork;
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(copy.unavailable);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(client.getQueryData(privateKey)).toBe("cached");
  expect(fetch).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole("button", { name: copy.retry }));
  await screen.findByRole("heading", { name: copy.dashboard });
  expect(fetch).toHaveBeenCalledTimes(4);
});
