import { StrictMode } from "react";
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
import type { ApiClient } from "../shared/api/client";
import {
  authCopy,
  roles,
  sessionKey,
  privateQuery,
  runPrivateMutation,
  signIn,
} from "../features/auth";
import { catalogCopy } from "../features/catalog";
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

const deadline = new Date(Date.now() + 3600000).toISOString();
function success(profile = user, lifetime?: number) {
  return Response.json({
    data: {
      user: profile,
      expiresAt:
        lifetime === undefined
          ? deadline
          : new Date(Date.now() + lifetime).toISOString(),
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
  localStorage.removeItem("manager.theme");
  delete document.documentElement.dataset.theme;
  window.history.replaceState(null, "", "/");
});

test("keeps the not-found page independent of config and session requests", () => {
  const { mount, fetch } = start("/unknown");
  mount();
  const main = screen.getByRole("main");
  expect(
    within(main).getByRole("heading", { level: 1, name: copy.notFound }),
  ).toBeVisible();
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
  await screen.findByRole("heading", { name: authCopy.login });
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
    await screen.findByRole("heading", { name: authCopy.login });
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
  await screen.findByRole("heading", { name: authCopy.login });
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
  await screen.findByRole("heading", { name: authCopy.login });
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

const signedOut = () => failure(401, "UNAUTHENTICATED");
const signedIn = () =>
  Response.json({
    redirect: false,
    data: { user, expiresAt: new Date(Date.now() + 3600000).toISOString() },
  });

async function fillLogin(password = " x ") {
  const email = await screen.findByLabelText(authCopy.email);
  const secret = screen.getByLabelText(authCopy.password);
  fireEvent.change(email, { target: { value: user.email } });
  fireEvent.change(secret, { target: { value: password } });
  return {
    email,
    secret,
    submit: screen.getByRole("button", { name: authCopy.login }),
  };
}

test("checks the cookie on login, keeps credentials local and hands off to the requested account once", async () => {
  const { client, mount, fetch } = start("/account");
  const post = deferredResponse();
  fetch.mockResolvedValueOnce(signedOut()).mockReturnValueOnce(post.promise);
  mount();
  const { email, secret, submit } = await fillLogin();
  expect(location.pathname).toBe("/login");
  expect(email).toHaveAttribute("autocomplete", "username");
  expect(secret).toHaveAttribute("autocomplete", "current-password");
  expect(secret).toHaveAttribute("type", "password");
  expect(screen.queryByText(/recuperar|registrar/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: authCopy.show }));
  expect(secret).toHaveAttribute("type", "text");
  fireEvent.click(submit);
  expect(submit).toBeDisabled();
  expect(secret).toHaveAttribute("type", "password");
  expect(submit).toHaveTextContent(authCopy.signingIn);
  fireEvent.click(submit);
  expect(fetch.mock.calls[2]?.[1]?.body).toBe(
    JSON.stringify({ email: user.email, password: " x " }),
  );
  post.resolve(signedIn());
  await screen.findByRole("heading", { name: authCopy.account });
  expect(location.pathname).toBe("/account");
  expect(secret).toHaveValue("");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(history.state.usr).toBeNull();
});

function emptyPage(limit = 25) {
  return Response.json({
    data: [],
    pagination: { offset: 0, limit, total: 0 },
  });
}

test.each(["UNAUTHENTICATED", "SESSION_EXPIRED"])(
  "returns to Products after %s without retaining search, fragments or credentials",
  async (code) => {
    const { mount, fetch } = start("/products?token=private#secret");
    fetch
      .mockResolvedValueOnce(failure(401, code))
      .mockResolvedValueOnce(signedIn())
      .mockResolvedValueOnce(emptyPage())
      .mockResolvedValueOnce(emptyPage(50));
    mount();
    const { submit } = await fillLogin();
    expect(location.pathname).toBe("/login");
    expect(history.state.usr).toEqual({
      returnTo: "/products",
      expired: code === "SESSION_EXPIRED",
    });
    expect(screen.queryByText(copy.expired) !== null).toBe(
      code === "SESSION_EXPIRED",
    );
    fireEvent.click(submit);
    await screen.findByRole("heading", { name: catalogCopy.products });
    expect(location.pathname + location.search + location.hash).toBe(
      "/products",
    );
    expect(history.state.usr).toBeNull();
    await screen.findByText("Todavía no hay productos.");
    expect(fetch).toHaveBeenCalledTimes(5);
  },
);

test("withholds Products until configuration and session verification succeed", async () => {
  const { mount, fetch } = start("/products");
  const config = deferredResponse();
  const session = deferredResponse();
  fetch
    .mockReset()
    .mockReturnValueOnce(config.promise)
    .mockReturnValueOnce(session.promise)
    .mockResolvedValueOnce(success())
    .mockResolvedValueOnce(emptyPage())
    .mockResolvedValueOnce(emptyPage(50));
  mount();
  await screen.findByText(copy.loading);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("navigation")).toBeNull();
  config.resolve(Response.json({ apiBaseUrl: "https://api.example.com" }));
  await screen.findByText(copy.checking);
  expect(screen.queryByRole("tablist")).toBeNull();
  session.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  expect(await screen.findByRole("alert")).toHaveTextContent(copy.unavailable);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("tablist")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: copy.retry }));
  await screen.findByRole("heading", { name: catalogCopy.products });
  await screen.findByText("Todavía no hay productos.");
  expect(fetch).toHaveBeenCalledTimes(5);
});

test.each(["owner", "admin", "user"])(
  "admits a verified %s to Products with product rows, category options and role-appropriate actions",
  async (role) => {
    const { fetch, mount, client } = start("/products");
    fetch
      .mockResolvedValueOnce(success({ ...user, role }))
      .mockResolvedValueOnce(emptyPage())
      .mockResolvedValueOnce(emptyPage(50));
    mount();
    await screen.findByRole("heading", {
      level: 1,
      name: catalogCopy.products,
    });
    const link = screen.getByRole("link", { name: catalogCopy.products });
    expect(link).toHaveAttribute("href", "/products");
    expect(link).toHaveAttribute("aria-current", "page");
    const main = within(screen.getByRole("main"));
    await main.findByText("Todavía no hay productos.");
    expect(main.getByRole("searchbox")).toBeEnabled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const create = main.queryByRole("button", { name: "Nuevo producto" });
    if (role === "user") expect(create).toBeNull();
    else expect(create).toBeEnabled();
    expect(
      client.getQueryCache().findAll({ queryKey: ["private"], type: "active" }),
    ).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(String(fetch.mock.calls[2]?.[0])).toBe(
      "https://api.example.com/api/v1/admin/products?offset=0&limit=25",
    );
  },
);

test.each([
  "/account",
  "https://example.com",
  "/account?secret=1",
  "/products?secret=1",
  "/login",
])(
  "restores existing cookies at login and validates %s before redirect",
  async (returnTo) => {
    const { fetch, mount } = start("/login");
    history.replaceState({ usr: { returnTo } }, "", "/login");
    fetch.mockResolvedValueOnce(success());
    mount();
    await screen.findByRole("heading", {
      name: returnTo === "/account" ? authCopy.account : copy.dashboard,
    });
    expect(location.pathname).toBe(
      returnTo === "/account" ? "/account" : "/dashboard",
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

test("shows the login form only after a confirmed denial and validates fields before dispatch", async () => {
  const { fetch, mount } = start("/login");
  fetch
    .mockRejectedValueOnce(new Error("private details"))
    .mockResolvedValueOnce(signedOut());
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent(copy.unavailable);
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: authCopy.verify }));
  const submit = await screen.findByRole("button", { name: authCopy.login });
  const email = screen.getByLabelText(authCopy.email);
  const password = screen.getByLabelText(authCopy.password);
  for (const value of ["", "bad", "a".repeat(250) + "@example.org"]) {
    fireEvent.change(email, { target: { value } });
    fireEvent.click(submit);
    expect(email).toHaveFocus();
    expect(email).toHaveAccessibleDescription(authCopy.invalidEmail);
    expect(password).toHaveAccessibleDescription(authCopy.invalidPassword);
  }
  await fillLogin("a".repeat(129));
  fireEvent.click(submit);
  expect(password).toHaveFocus();
  expect(fetch).toHaveBeenCalledTimes(3);
});

test.each([
  [401, "INVALID_EMAIL_OR_PASSWORD", authCopy.credentials],
  [422, "VALIDATION_ERROR", authCopy.invalid],
  [403, "CSRF_INVALID", authCopy.origin],
  [429, "RATE_LIMITED", authCopy.rateLimit],
] as const)(
  "localizes %s without disclosing server details or retrying",
  async (status, code, message) => {
    const { fetch, mount } = start("/login");
    fetch
      .mockResolvedValueOnce(signedOut())
      .mockResolvedValueOnce(
        status === 401
          ? Response.json({ code, message: "private details" }, { status })
          : failure(status, code),
      );
    mount();
    const { submit, email } = await fillLogin();
    fireEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByText("private details")).toBeNull();
    expect(email).toHaveValue(user.email);
    expect(submit).toBeEnabled();
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

test.each(["seconds", "date"])(
  "honors Retry-After in %s without replaying the password",
  async (format) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fetch, mount } = start("/login");
    const response = failure(429, "RATE_LIMITED");
    response.headers.set(
      "Retry-After",
      format === "seconds" ? "10" : new Date(Date.now() + 10000).toUTCString(),
    );
    fetch.mockResolvedValueOnce(signedOut()).mockResolvedValueOnce(response);
    mount();
    const { submit } = await fillLogin();
    fireEvent.click(submit);
    await screen.findByText(authCopy.rateLimit);
    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(submit).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(submit).toBeEnabled();
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

test.each(["503", "malformed", "network"])(
  "offers GET-only recovery after ambiguous sign-in on %s",
  async (reason) => {
    const { fetch, mount, client } = start("/login");
    fetch.mockResolvedValueOnce(signedOut());
    if (reason === "network")
      fetch.mockRejectedValueOnce(new Error("private details"));
    else
      fetch.mockResolvedValueOnce(
        reason === "503"
          ? failure(503, "SERVICE_UNAVAILABLE")
          : Response.json({ redirect: false }),
      );
    fetch.mockResolvedValueOnce(success());
    mount();
    const { submit } = await fillLogin();
    client.setQueryData(privateKey, "old");
    fireEvent.click(submit);
    const retry = await screen.findByRole("button", { name: authCopy.verify });
    expect(screen.getByRole("alert")).toHaveTextContent(
      reason === "503"
        ? authCopy.unavailable
        : reason === "network"
          ? authCopy.network
          : authCopy.uncertain,
    );
    expect(screen.queryByLabelText(authCopy.password)).toBeNull();
    expect(client.getQueryData(privateKey)).toBeUndefined();
    fireEvent.click(retry);
    await screen.findByRole("heading", { name: copy.dashboard });
    expect(fetch.mock.calls.slice(1).map(([, init]) => init?.method)).toEqual([
      "GET",
      "POST",
      "GET",
    ]);
  },
);

test.each(["owner", "admin", "user"] as const)(
  "shows the verified %s account and shares the theme controller",
  async (role) => {
    const { fetch, mount } = start();
    const profile = {
      ...user,
      role,
      name: "N".repeat(120),
      email: "x".repeat(200) + "@example.org",
    };
    fetch.mockResolvedValueOnce(success(profile));
    mount();
    const link = await screen.findByRole("link", { name: authCopy.account });
    expect(link).toHaveTextContent(profile.name);
    expect(link).toHaveTextContent(roles[role]);
    fireEvent.click(link);
    await screen.findByRole("heading", { name: authCopy.account });
    expect(link).toHaveAttribute("aria-current", "page");
    const data = within(screen.getByLabelText(authCopy.readOnly));
    for (const value of [profile.name, profile.email, roles[role]])
      expect(data.getByText(value)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    const toggle = screen.getByRole("switch", { name: authCopy.dark });
    expect(toggle).toHaveAccessibleDescription(authCopy.appearance);
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("manager.theme")).toBe("dark");
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

test.each(["success", "UNAUTHENTICATED", "SESSION_EXPIRED"])(
  "clears only private state after sign-out %s",
  async (outcome) => {
    const { fetch, mount, client } = start("/account");
    const pending = deferredResponse();
    fetch.mockResolvedValueOnce(success()).mockReturnValueOnce(pending.promise);
    mount();
    const logout = await screen.findByRole("button", { name: authCopy.logout });
    const config = client.getQueryData(["config"]);
    client.setQueryData(privateKey, "cached");
    fireEvent.click(logout);
    expect(logout).toBeDisabled();
    expect(logout).toHaveTextContent(authCopy.signingOut);
    fireEvent.click(logout);
    pending.resolve(
      outcome === "success"
        ? Response.json({ success: true })
        : failure(401, outcome),
    );
    await screen.findByLabelText(authCopy.email);
    expect(location.pathname).toBe("/login");
    expect(screen.queryByText(copy.expired) !== null).toBe(
      outcome === "SESSION_EXPIRED",
    );
    expect(client.getQueryState(privateKey)).toBeUndefined();
    expect(client.getQueryData(["config"])).toBe(config);
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

test.each(["active", "denied", "offline"])(
  "withholds the account after ambiguous logout and handles %s reconciliation",
  async (outcome) => {
    const { fetch, mount, client } = start("/account");
    const check = deferredResponse();
    fetch.mockResolvedValueOnce(success());
    if (outcome === "active")
      fetch.mockResolvedValueOnce(
        Response.json({ success: true, unexpected: 1 }),
      );
    else fetch.mockRejectedValueOnce(new Error("private details"));
    fetch.mockReturnValueOnce(check.promise);
    mount();
    const logout = await screen.findByRole("button", { name: authCopy.logout });
    client.setQueryData(privateKey, "cached");
    fireEvent.click(logout);
    await screen.findByText(copy.checking);
    expect(screen.queryByText(user.email)).toBeNull();
    expect(client.getQueryState(privateKey)).toBeUndefined();
    check.resolve(
      outcome === "active"
        ? success()
        : outcome === "denied"
          ? signedOut()
          : failure(503, "SERVICE_UNAVAILABLE"),
    );
    if (outcome === "offline") {
      expect(await screen.findByRole("alert")).toHaveTextContent(
        copy.logoutUnknown,
      );
      expect(screen.queryByText(user.email)).toBeNull();
      fetch.mockResolvedValueOnce(success());
      fireEvent.click(screen.getByRole("button", { name: copy.retry }));
    }
    expect(
      fetch.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);
    if (outcome !== "denied") {
      expect(await screen.findByText(authCopy.stillActive)).toHaveAttribute(
        "role",
        "alert",
      );
      fetch.mockResolvedValueOnce(Response.json({ success: true }));
      fireEvent.click(screen.getByRole("button", { name: authCopy.logout }));
    }
    await screen.findByLabelText(authCopy.email);
    expect(location.pathname).toBe("/login");
  },
);

test("consumes the login handoff once under root Strict Mode", async () => {
  window.history.replaceState(null, "", "/login");
  const client = new QueryClient();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async (url, init) => {
      if (String(url) === "/config.json")
        return Response.json({ apiBaseUrl: "https://api.example.com" });
      if (init?.method === "POST") return signedIn();
      return signedOut();
    });
  vi.stubGlobal("fetch", fetch);
  render(
    <StrictMode>
      <App client={client} theme={createThemeController()} />
    </StrictMode>,
  );
  const { submit } = await fillLogin();
  fetch.mockClear();
  fireEvent.click(submit);
  await screen.findByRole("heading", { name: copy.dashboard });
  await waitFor(() =>
    expect(client.getQueryData(sessionKey)).toEqual({
      status: "verified",
      session: expect.any(Object),
    }),
  );
  expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(["POST"]);
});

test("leaving login clears the password and an aborted POST cannot redirect an obsolete page", async () => {
  const { fetch, client, mount } = start("/login");
  const pending = deferredResponse();
  fetch.mockResolvedValueOnce(signedOut()).mockReturnValueOnce(pending.promise);
  const view = mount();
  const { secret, submit } = await fillLogin();
  fireEvent.click(submit);
  view.unmount();
  expect(secret).toHaveValue("");
  expect(fetch.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
  await waitFor(() =>
    expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" }),
  );
  window.history.replaceState(null, "", "/missing");
  mount();
  pending.resolve(signedIn());
  await screen.findByRole("heading", { name: copy.notFound });
  expect(location.pathname).toBe("/missing");
  expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
});

test("losing the sign-in response and failing reconciliation never resends credentials", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { fetch, mount } = start("/login");
  fetch
    .mockResolvedValueOnce(signedOut())
    .mockReturnValueOnce(deferredResponse().promise)
    .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
    .mockResolvedValueOnce(signedOut());
  mount();
  const { submit } = await fillLogin("a");
  fireEvent.click(submit);
  await act(() => vi.advanceTimersByTimeAsync(15001));
  await screen.findByText(authCopy.timeout);
  fireEvent.click(screen.getByRole("button", { name: authCopy.verify }));
  await screen.findByText(copy.unavailable);
  expect(screen.queryByLabelText(authCopy.password)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: authCopy.verify }));
  expect(await screen.findByLabelText(authCopy.email)).toHaveValue(user.email);
  expect(screen.getByLabelText(authCopy.password)).toHaveValue("");
  expect(fetch.mock.calls.slice(1).map(([, init]) => init?.method)).toEqual([
    "GET",
    "POST",
    "GET",
    "GET",
  ]);
});

class TabChannel {
  static connections: TabChannel[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage = vi.fn();
  close = vi.fn();
  constructor() {
    TabChannel.connections.push(this);
  }
  receive(data: unknown = "recheck") {
    this.onmessage?.({ data });
  }
}
function tabs() {
  TabChannel.connections = [];
  vi.stubGlobal("BroadcastChannel", TabChannel);
  return () => {
    const current = TabChannel.connections.at(-1);
    if (!current) throw new Error("Expected a connected tab");
    return current;
  };
}

test.each(["SESSION_EXPIRED", "UNAUTHENTICATED"])(
  "simultaneous private %s responses trigger one denial and keep the safe destination",
  async (code) => {
    const channel = tabs();
    const { mount, client, fetch } = start("/account?token=private#part");
    fetch.mockResolvedValueOnce(success());
    mount();
    await screen.findByText(user.email);
    const request = client.getQueryData<ApiClient>(["config"]);
    if (!request) throw new Error("Missing client");
    const pending = deferredResponse();
    fetch
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(failure(401, code))
      .mockResolvedValueOnce(failure(401, code));
    const obsolete = client.refetchQueries(lookup);
    const commit = vi.fn();
    await act(async () => {
      await Promise.allSettled([
        client.fetchQuery(
          privateQuery(client, ["example"], (signal) =>
            request(
              "/api/v1/admin/example",
              { method: "GET", signal },
              () => true,
            ),
          ),
        ),
        runPrivateMutation(
          client,
          (signal) =>
            request(
              "/api/v1/admin/example",
              { method: "DELETE", signal },
              "empty",
            ),
          commit,
        ),
      ]);
    });
    await screen.findByLabelText(authCopy.email);
    expect(location.pathname).toBe("/login");
    expect(history.state.usr).toEqual({
      returnTo: "/account",
      expired: code === "SESSION_EXPIRED",
    });
    expect(screen.queryByText(user.email)).toBeNull();
    expect(Boolean(screen.queryByText(copy.expired))).toBe(
      code === "SESSION_EXPIRED",
    );
    expect(channel().postMessage).toHaveBeenCalledExactlyOnceWith("recheck");
    expect(commit).not.toHaveBeenCalled();
    expect(fetch.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
    pending.resolve(success());
    await obsolete;
    expect(client.getQueryData(sessionKey)).toEqual({
      status: "denied",
      expired: code === "SESSION_EXPIRED",
    });
    expect(fetch).toHaveBeenCalledTimes(5);
  },
);

test("batches tab notices, hides private data, ignores a stale lookup and cleans up under Strict Mode", async () => {
  const channel = tabs();
  const { client, fetch } = start("/account");
  fetch.mockImplementation(async (input) =>
    String(input) === "/config.json"
      ? Response.json({ apiBaseUrl: "https://api.example.com" })
      : success(),
  );
  const view = render(
    <StrictMode>
      <App client={client} theme={createThemeController()} />
    </StrictMode>,
  );
  await screen.findByText(user.email);
  expect(TabChannel.connections[0]?.close).toHaveBeenCalledOnce();
  const stale = deferredResponse();
  const check = deferredResponse();
  fetch
    .mockClear()
    .mockReturnValueOnce(stale.promise)
    .mockReturnValueOnce(check.promise);
  client.setQueryData(privateKey, "sensitive");
  channel().receive({ authenticated: true });
  expect(client.getQueryData(privateKey)).toBe("sensitive");
  act(() => {
    channel().receive();
    channel().receive();
    channel().receive();
  });
  await screen.findByText(copy.checking);
  expect(screen.queryByText(user.email)).toBeNull();
  expect(client.getQueryData(privateKey)).toBeUndefined();
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  act(() => channel().receive());
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  check.resolve(
    success({
      ...user,
      id: "9344189d-0a43-4b5b-bc16-6b9d871771a5",
      email: "other@example.com",
    }),
  );
  await screen.findByText("other@example.com");
  await act(async () => stale.resolve(signedOut()));
  expect(screen.getByText("other@example.com")).toBeVisible();
  expect(channel().postMessage).not.toHaveBeenCalled();
  view.unmount();
  expect(channel().onmessage).toBeNull();
  expect(channel().close).toHaveBeenCalledOnce();
});

test("a remote change during local login waits for the writer and verifies the winning cookie once", async () => {
  const channel = tabs();
  const { mount, client, fetch } = start("/login");
  const post = deferredResponse();
  fetch
    .mockResolvedValueOnce(signedOut())
    .mockReturnValueOnce(post.promise)
    .mockResolvedValueOnce(success({ ...user, email: "winner@example.com" }));
  mount();
  await screen.findByLabelText(authCopy.email);
  const request = client.getQueryData<ApiClient>(["config"]);
  if (!request) throw new Error("Missing client");
  const login = signIn(
    client,
    request,
    { email: user.email, password: "fictional" },
    new AbortController().signal,
  );
  act(() => {
    channel().receive();
    channel().receive();
  });
  await screen.findByText(copy.checking);
  expect(fetch).toHaveBeenCalledTimes(3);
  await act(async () => {
    post.resolve(signedIn());
    await login;
  });
  await screen.findByRole("heading", { name: copy.dashboard });
  expect(client.getQueryData(sessionKey)).toMatchObject({
    session: { user: { email: "winner@example.com" } },
  });
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(channel().postMessage).toHaveBeenCalledExactlyOnceWith("recheck");
});

test("broadcasts only possible cookie changes, never credentials or a rejected login", async () => {
  const channel = tabs();
  const { mount, fetch } = start("/login");
  fetch
    .mockResolvedValueOnce(signedOut())
    .mockResolvedValueOnce(
      Response.json(
        { code: "INVALID_EMAIL_OR_PASSWORD", message: "Denied" },
        { status: 401 },
      ),
    )
    .mockRejectedValueOnce(new TypeError());
  mount();
  await fillLogin();
  fireEvent.click(screen.getByRole("button", { name: authCopy.login }));
  await screen.findByText(authCopy.credentials);
  expect(channel().postMessage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: authCopy.login }));
  await screen.findByText(authCopy.verify);
  expect(channel().postMessage).toHaveBeenCalledExactlyOnceWith("recheck");
});

test("without BroadcastChannel a visible login tab checks again and detaches on unmount", async () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const { mount, fetch } = start("/login");
  fetch.mockResolvedValueOnce(signedOut()).mockResolvedValueOnce(success());
  const view = mount();
  await screen.findByLabelText(authCopy.email);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await screen.findByRole("heading", { name: copy.dashboard });
  expect(fetch).toHaveBeenCalledTimes(3);
  view.unmount();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(fetch).toHaveBeenCalledTimes(3);
});
