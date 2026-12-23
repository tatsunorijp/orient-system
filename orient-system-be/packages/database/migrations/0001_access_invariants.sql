-- Check the version observed before password verification inside the session write.
CREATE TRIGGER validate_login BEFORE INSERT ON auth_sessions
WHEN NOT EXISTS (
  SELECT 1 FROM staff_users WHERE auth_subject = NEW.user_id
    AND is_active = 1 AND access_version = NEW.access_version
)
BEGIN
  SELECT RAISE(ABORT, 'STALE_LOGIN');
END;
--> statement-breakpoint
CREATE TRIGGER record_login AFTER INSERT ON auth_sessions
BEGIN
  UPDATE staff_users SET failed_login_attempts = 0, last_login_at = NEW.created_at,
    updated_at = NEW.created_at WHERE auth_subject = NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER protect_owner BEFORE UPDATE OF is_active, role ON staff_users
WHEN OLD.role = 'owner' AND OLD.is_active = 1 AND NEW.locked_at IS NULL
  AND (NEW.role <> 'owner' OR NEW.is_active = 0)
  AND NOT EXISTS (SELECT 1 FROM staff_users WHERE role = 'owner' AND is_active = 1 AND id <> OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'LAST_OWNER');
END;
--> statement-breakpoint
CREATE TRIGGER require_recovery BEFORE UPDATE OF is_active ON staff_users
WHEN NEW.is_active = 1 AND NEW.locked_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'ACCOUNT_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER sync_name AFTER UPDATE OF name ON staff_users
WHEN NEW.name <> OLD.name
BEGIN
  UPDATE auth_users SET name = NEW.name, updated_at = NEW.updated_at WHERE id = NEW.auth_subject;
END;
--> statement-breakpoint
CREATE TRIGGER deactivate AFTER UPDATE OF is_active ON staff_users
WHEN OLD.is_active = 1 AND NEW.is_active = 0
BEGIN
  UPDATE staff_users SET access_version = access_version + 1 WHERE id = NEW.id;
  DELETE FROM auth_sessions WHERE user_id = NEW.auth_subject;
  INSERT INTO audit_logs (id, action, resource_id, request_id, created_at)
    SELECT lower(hex(randomblob(16))), 'account.locked', NEW.id, lower(hex(randomblob(16))), NEW.updated_at
    WHERE NEW.locked_at IS NOT NULL;
END;
--> statement-breakpoint
-- Better Auth performs the credential write. Reset and revocation share its transaction.
CREATE TRIGGER recover_account AFTER UPDATE OF password ON auth_accounts
WHEN NEW.password <> OLD.password
BEGIN
  SELECT RAISE(ABORT, 'PROFILE_MISSING') WHERE NOT EXISTS
    (SELECT 1 FROM staff_users WHERE auth_subject = NEW.user_id);
  UPDATE staff_users SET access_version = access_version + 1, failed_login_attempts = 0,
    is_active = CASE WHEN locked_at IS NULL THEN is_active ELSE 1 END,
    locked_at = NULL, updated_at = NEW.updated_at WHERE auth_subject = NEW.user_id;
  DELETE FROM auth_sessions WHERE user_id = NEW.user_id;
  INSERT INTO audit_logs (id, action, resource_id, request_id, created_at)
    SELECT lower(hex(randomblob(16))), 'password.reset', id, lower(hex(randomblob(16))), NEW.updated_at
    FROM staff_users WHERE auth_subject = NEW.user_id;
END;
