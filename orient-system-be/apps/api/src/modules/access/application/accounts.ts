import type { Profile } from "../domain/policy.ts";
import type { Credentials } from "./access.ts";
export type { Credentials };
export type NewAccount = Credentials & Pick<Profile, "name" | "role">;

type State = Pick<Profile, "id" | "isActive"> & {
  accessVersion: number;
  failedLoginAttempts: number;
  lockedAt: Date | null;
};

export interface Accounts {
  insert(
    input: NewAccount,
    id: string,
    requestId: string,
  ): Promise<(State & Pick<Profile, "role" | "lastLoginAt">) | undefined>;
  replaceCredential(input: Credentials): Promise<{
    before: State;
    after?: State;
    sessions: number | null;
    verified: boolean;
    auditId: string | null;
  }>;
}

export async function provision(
  accounts: Pick<Accounts, "insert">,
  input: NewAccount,
  id: string,
  requestId: string,
) {
  const created = await accounts.insert(input, id, requestId);
  if (
    created?.id !== id ||
    !created.isActive ||
    created.role !== input.role ||
    created.failedLoginAttempts !== 0 ||
    created.lockedAt !== null ||
    created.lastLoginAt !== null
  )
    throw new Error("Provisioning verification failed");
  return id;
}

export async function recover(
  accounts: Pick<Accounts, "replaceCredential">,
  input: Credentials,
) {
  const { before, after, sessions, verified, auditId } =
    await accounts.replaceCredential(input);
  if (
    !after ||
    after.id !== before.id ||
    after.accessVersion !== before.accessVersion + 1 ||
    after.failedLoginAttempts !== 0 ||
    after.lockedAt !== null ||
    after.isActive !== (before.isActive || before.lockedAt !== null) ||
    sessions !== 0 ||
    !verified ||
    !auditId
  )
    throw new Error("Recovery verification failed");
  return { id: after.id, requestId: auditId };
}
