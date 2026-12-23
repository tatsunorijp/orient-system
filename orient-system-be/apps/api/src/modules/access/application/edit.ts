import {
  type Profile,
  type ProfileChanges,
  AccessError,
  type ActorContext,
  type AuthorizationPolicy,
} from "../domain/policy.ts";

export interface Profiles {
  update(
    actor: ActorContext,
    target: string,
    patch: ProfileChanges,
    administrative: boolean,
    requestId: string,
  ): Promise<Profile>;
}

export function editProfile(
  profiles: Profiles,
  policy: AuthorizationPolicy,
  actor: ActorContext,
  target: string,
  patch: ProfileChanges,
  requestId: string,
) {
  const administrative = target !== "me";
  if (administrative && !policy.canManageUsers(actor))
    throw new AccessError("FORBIDDEN");
  if (
    !administrative &&
    (patch.role !== undefined || patch.isActive !== undefined)
  )
    throw new AccessError("FORBIDDEN");
  return profiles.update(
    actor,
    administrative ? target : actor.user.id,
    patch,
    administrative,
    requestId,
  );
}
