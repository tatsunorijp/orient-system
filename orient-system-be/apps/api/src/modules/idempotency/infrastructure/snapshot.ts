import { maxResponseBytes } from "../../../../../../packages/idempotency/policy.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import type { Snapshot } from "../application/write.ts";
import type { Operation } from "../domain/request.ts";

export function snapshot(
  operation: Operation,
  status: unknown,
  body: unknown,
): Snapshot {
  if (status === operation.status) {
    if (operation.status === 204) {
      if (body === null) return { status: 204, body };
    } else if (
      typeof body === "string" &&
      body.length <= maxResponseBytes &&
      new TextEncoder().encode(body).length <= maxResponseBytes
    ) {
      try {
        const value: unknown = JSON.parse(body);
        if (
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          JSON.stringify(value) === body &&
          operation.accepts(value)
        )
          return { status: operation.status, body };
      } catch {
        // Never propagate parser details or a decoder's validation data.
      }
    }
  }
  throw new OperationFailure("contract_serialization");
}
