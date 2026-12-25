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

export interface Sessions {
  findCurrent(): Promise<ActorContext | null>;
  capture(email: string): Promise<Omit<LoginAttempt, "requestId"> | undefined>;
  issue(
    input: Credentials,
    attempt?: LoginAttempt,
  ): Promise<{ actor: ActorContext; cookies: string[] } | null>;
  revoke(sessionId: string): Promise<string[]>;
  allowLogin(source: string): Promise<boolean>;
}

export function accessOperations(
  sessions: Sessions,
  profiles: Profiles,
  now = Date.now,
) {
  return {
    allowLogin: sessions.allowLogin,
    async signIn(input: Credentials, requestId: string) {
      const snapshot = await sessions.capture(input.email);
      // Always invoke the provider, even without an eligible profile.
      const issued = await sessions.issue(
        input,
        snapshot && { ...snapshot, requestId },
      );
      // A session revoked during sign-in must give the same generic denial.
      if (!issued || sessionFailure(issued.actor, now())) return null;
      return issued;
    },
    async current() {
      return requireActive(await sessions.findCurrent(), now());
    },
    signOut(actor: ActorContext) {
      return sessions.revoke(actor.sessionId);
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
      return editProfile(profiles, policy, actor, target, patch, requestId);
    },
  };
}

export type Access = ReturnType<typeof accessOperations>;
