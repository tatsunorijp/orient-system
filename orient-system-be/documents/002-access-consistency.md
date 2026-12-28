# 002 — Better Auth and atomic D1 writes

**Accepted**

Better Auth owns credential hashing, verification and session issuance. D1 constraints, triggers and conditional batches enforce profile consistency across those library calls. Capture an access version before password verification and check it at the write. Critical audit failures must roll back the mutation.

A precheck followed by an independent insert could admit a stale login. A batch alone cannot detect a conditional update that changes zero rows. A custom authentication implementation would duplicate security-sensitive provider behavior.

Use parameterized SQL when the ORM cannot express a guard clearly. Preserve migration history and test the database boundaries against domain constants. Keep the provider-specific cookie, hook, staging and recovery integrations isolated. Local emulation cannot establish remote operational readiness.

## Provider upgrades

Check the adapter schema and run the [Access tests](testing.md#access-verification) on every Better Auth upgrade.

- Verify that only eligible failed password checks count toward lockout. Session creation must match the original subject and access version. Keep the seven-day deadline fixed, with refresh and cookie caching disabled.
- Check signed cookies with the configured name and secret before expired rows can be discarded. Test tampering, independent secrets and expiry before and after cleanup.
- Validate the [sign-in response before forwarding the cookie](003-session-delivery.md#issuance-boundary). Native logout can hide adapter errors. Confirm the row is absent before clearing the cookie or reporting success.
- Stage signup in memory with automatic sign-in disabled. Check that duplicate emails and failed audits roll back creation. For operator recovery, verify password replacement, access version, lock state, audit and revocation together, including locked and manually deactivated accounts.
