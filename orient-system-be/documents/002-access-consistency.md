# 002 — Better Auth and atomic D1 writes

**Accepted**

Better Auth owns credential hashing, verification and session issuance. D1 constraints, triggers and conditional batches enforce profile consistency across those library calls. Capture an access version before password verification and check it at the write. Critical audit failures must roll back the mutation.

A precheck followed by an independent insert could admit a stale login. A batch alone cannot detect a conditional update that changes zero rows. A custom authentication implementation would duplicate security-sensitive provider behavior.

Use parameterized SQL when the ORM cannot express a guard clearly. Preserve migration history and test the database boundaries against domain constants. Keep the provider-specific cookie, hook, staging and recovery integrations isolated. Recheck [these behaviors](../../specifications/login/BE/04-Architecture.md#sessions-and-better-auth) on every provider upgrade. Local emulation cannot establish remote operational readiness.
