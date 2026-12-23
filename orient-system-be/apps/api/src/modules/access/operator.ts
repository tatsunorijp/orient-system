// Separate entry point so provisioning cannot be registered by the Worker router.
import { provision, recover, type Accounts } from "./application/accounts.ts";
import { insertAccount, replaceCredential } from "./infrastructure/accounts.ts";
import {
  createInput,
  resetInput,
} from "../../../../../packages/contracts/access.ts";

function accounts(db: D1Database): Accounts {
  return {
    insert: (input, id, requestId) => insertAccount(db, input, id, requestId),
    replaceCredential: (input) => replaceCredential(db, input),
  };
}

export async function createAccount(
  db: D1Database,
  input: unknown,
  requestId = crypto.randomUUID(),
) {
  return provision(
    accounts(db),
    createInput.parse(input),
    crypto.randomUUID(),
    requestId,
  );
}

export async function resetPassword(db: D1Database, input: unknown) {
  return recover(accounts(db), resetInput.parse(input));
}
