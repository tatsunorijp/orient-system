import { expect, test } from "vitest";
import { ApiError } from "../../shared/api/client";
import { failedAttempt } from "./outcome";
import { retryTiming, retryWindowMs } from "./retryWindow";

test.each([
  [400, "IDEMPOTENCY_KEY_REQUIRED"],
  [400, "INVALID_IDEMPOTENCY_KEY"],
  [400, "INVALID_JSON"],
  [403, "FORBIDDEN"],
  [403, "CSRF_INVALID"],
  [404, "NOT_FOUND"],
  [409, "CATEGORY_NAME_CONFLICT"],
  [409, "VERSION_CONFLICT"],
  [409, "CATALOG_CONFLICT"],
  [413, "FILE_TOO_LARGE"],
  [415, "UNSUPPORTED_MEDIA_TYPE"],
  [422, "VALIDATION_ERROR"],
] as const)(
  "only the first %s %s rejection resolves the action",
  (status, code) => {
    const error = new ApiError(
      "http",
      status,
      code,
      "request",
      undefined,
      "application",
    );
    expect(failedAttempt("PATCH", error, false)).toEqual({
      phase: "rejected",
      status,
      code,
      requestId: "request",
    });
    expect(failedAttempt("PATCH", error, true)).toMatchObject({
      phase: "needsReconciliation",
      reason: code,
    });
    for (const other of [
      new ApiError("http", 500, code, "request", undefined, "application"),
      new ApiError("http", status, code, "request", undefined, "native"),
      new ApiError(
        "http",
        status,
        "UNKNOWN",
        "request",
        undefined,
        "application",
      ),
    ])
      expect(failedAttempt("PATCH", other, false).phase).toBe("recovery");
  },
);

test.each([
  ["POST", 404, "NOT_FOUND"],
  ["POST", 409, "VERSION_CONFLICT"],
  ["DELETE", 409, "CATEGORY_NAME_CONFLICT"],
  ["DELETE", 400, "INVALID_JSON"],
  ["DELETE", 415, "UNSUPPORTED_MEDIA_TYPE"],
  ["POST", 429, "RATE_LIMITED"],
] as const)(
  "ignores %s %s %s from another contract",
  (method, status, code) => {
    expect(
      failedAttempt(
        method,
        new ApiError("http", status, code, undefined, undefined, "application"),
        false,
      ).phase,
    ).toBe("recovery");
  },
);

const clock = (elapsed: number) => ({
  wall: Date.UTC(2026, 0, 1) + elapsed,
  ticks: elapsed,
});
const start = clock(0);
const last = clock(2000);
test("the original deadline never moves and both clocks must be trustworthy", () => {
  expect(retryTiming(start, last, last, clock(retryWindowMs - 1))).toEqual({
    canRetry: true,
    checkIn: 1,
  });
  for (const now of [
    clock(retryWindowMs),
    clock(retryWindowMs + 1),
    clock(1999),
    { ...last, ticks: 50 },
    { ...last, wall: NaN },
    { ...last, ticks: Infinity },
    { ...last, ticks: 90_000 },
    { ...last, wall: start.wall + retryWindowMs },
  ])
    expect(retryTiming(start, last, last, now)).toBeUndefined();
});

test("Retry-After can postpone admission but never extends retention", () => {
  for (const after of ["3", new Date(clock(5000).wall).toUTCString()]) {
    expect(retryTiming(start, last, last, clock(4999), after)).toEqual({
      canRetry: false,
      checkIn: 1,
    });
    expect(retryTiming(start, last, last, clock(5000), after)?.canRetry).toBe(
      true,
    );
  }
  expect(retryTiming(start, last, last, last, "86400")).toBeUndefined();
});

test("limits media conflicts to that resource and never settles earlier uncertainty", () => {
  const error = (code: string) =>
    new ApiError("http", 409, code, undefined, undefined, "application");
  const used = error("MEDIA_IN_USE");
  expect(failedAttempt("DELETE", used, false, "media").phase).toBe("rejected");
  expect(failedAttempt("DELETE", used, true, "media").phase).toBe(
    "needsReconciliation",
  );
  expect(failedAttempt("POST", used, false, "media").phase).toBe("recovery");
  expect(failedAttempt("DELETE", used, false, "product").phase).toBe(
    "recovery",
  );
  expect(
    failedAttempt("POST", error("CATEGORY_NAME_CONFLICT"), false, "product")
      .phase,
  ).toBe("recovery");
  expect(
    failedAttempt("DELETE", error("VERSION_CONFLICT"), false, "media").phase,
  ).toBe("recovery");
});

test("capacity is definitive only on the first trusted category create or product POST/PATCH", () => {
  const error = new ApiError(
    "http",
    422,
    "MENU_CAPACITY_EXCEEDED",
    "request",
    undefined,
    "application",
  );
  for (const resource of ["category", "product", "menu", "media"] as const)
    for (const method of ["POST", "PATCH", "DELETE"] as const) {
      const valid =
        resource === "category"
          ? method === "POST"
          : resource === "product" && method !== "DELETE";
      expect(failedAttempt(method, error, false, resource).phase).toBe(
        valid ? "rejected" : "recovery",
      );
      expect(failedAttempt(method, error, true, resource).phase).toBe(
        valid ? "needsReconciliation" : "recovery",
      );
    }
  expect(
    failedAttempt(
      "POST",
      new ApiError("http", 422, error.code, "request", undefined, "native"),
      false,
      "product",
    ).phase,
  ).toBe("recovery");
  expect(
    failedAttempt(
      "PATCH",
      new ApiError(
        "http",
        404,
        "NOT_FOUND",
        "request",
        undefined,
        "application",
      ),
      false,
      "menu",
    ).phase,
  ).toBe("recovery");
});
