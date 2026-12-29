import type { Route } from "@playwright/test";

export const apiBaseUrl = "https://api-staging.example.test";
export const sessionUrl = apiBaseUrl + "/api/v1/admin/session";

export function reply(route: Route, status: number, json: unknown) {
  return route.fulfill({
    status,
    json,
    headers: {
      "Access-Control-Allow-Origin": new URL(route.request().frame().url())
        .origin,
      "Access-Control-Allow-Credentials": "true",
      "Cache-Control": "no-store",
    },
  });
}

export function sessionDocument() {
  return {
    data: {
      user: {
        id: "8ee7d05f-74ca-4c67-9b14-b758686bbc2d",
        name: "Example",
        email: "user@example.com",
        role: "admin",
        isActive: true,
        lastLoginAt: null,
        createdAt: "2025-01-01T00:00:00Z",
        updatedAt: "2025-01-01T00:00:00Z",
      },
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    },
  };
}
