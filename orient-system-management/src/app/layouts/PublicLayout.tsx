import type { ReactNode } from "react";
import { Outlet } from "react-router";
import { Button } from "../../design-system";
import { copy } from "../copy";

export function PublicLayout({ children }: { children?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="grid max-w-md justify-items-center gap-4">
        {children ?? <Outlet />}
      </div>
    </main>
  );
}

export function Loading({ message }: { message: string }) {
  return (
    <PublicLayout>
      <p role="status" className="text-body">
        {message}
      </p>
    </PublicLayout>
  );
}

export function Failure({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <PublicLayout>
      <h1 className="text-heading-1">{copy.manager}</h1>
      <p role="alert" className="text-body">
        {message}
      </p>
      <Button onClick={retry}>{copy.retry}</Button>
    </PublicLayout>
  );
}
