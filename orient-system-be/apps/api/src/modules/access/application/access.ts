import {
  AccessError,
  policy,
  requireActive,
  sessionFailure,
  type ActorContext,
  type ProfileChanges,
} from "../domain/policy.ts";
import { editProfile, type Profiles } from "./edit.ts";

export type LoginAttempt = {
  subject: string;
  version: number;
  requestId?: string;
};
export type Credentials = { email: string; password: string };

// Both operations address only the new issuance. Its credential stays in the adapter.
export interface IssuedSession {
  load(): Promise<{ actor: ActorContext | null; cookies: string[] }>;
  discard(): Promise<void>;
}

interface SignInPorts {
  capture(email: string): Promise<Omit<LoginAttempt, "requestId"> | undefined>;
  issue(
    input: Credentials,
    attempt?: LoginAttempt,
  ): Promise<IssuedSession | null>;
}

export function createSignIn(login: SignInPorts, now = Date.now) {
  return async function signIn<T>(
    input: Credentials,
    requestId: string,
    prepare: (actor: ActorContext, cookies: string[]) => T,
    onDiscardFailure: () => void,
  ): Promise<T | null> {
    const snapshot = await login.capture(input.email);
    // Always verify. A rejection or an ambiguous provider failure gives us
    // no confirmed session to discard.
    const issued = await login.issue(
      input,
      snapshot && { ...snapshot, requestId },
    );
    if (!issued) return null;

    let prepared = false;
    try {
      const { actor, cookies } = await issued.load();
      if (!actor || sessionFailure(actor, now())) return null;
      const result = await prepare(actor, cookies);
      prepared = true;
      return result;
    } finally {
      if (!prepared) {
        try {
          await issued.discard();
        } catch {
          onDiscardFailure();
        }
      }
    }
  };
}

interface AccessPorts {
  login: SignInPorts;
  profiles: Profiles;
  readSession(): Promise<ActorContext | null>;
  revokeSession(sessionId: string): Promise<string[]>;
  allowLogin(source: string): Promise<boolean>;
}

export function accessOperations(ports: AccessPorts, now = Date.now) {
  return {
    allowLogin: ports.allowLogin,
    signIn: createSignIn(ports.login, now),
    async current() {
      return requireActive(await ports.readSession(), now());
    },
    signOut(actor: ActorContext) {
      return ports.revokeSession(actor.sessionId);
    },
    requireAdministrator(actor: ActorContext) {
      if (!policy.canManageUsers(actor)) throw new AccessError("FORBIDDEN");
    },
    edit(
      actor: ActorContext,
      target: string,
      patch: ProfileChanges,
      requestId: string,
    ) {
      return editProfile(
        ports.profiles,
        policy,
        actor,
        target,
        patch,
        requestId,
      );
    },
  };
}

export type Access = ReturnType<typeof accessOperations>;
