INSERT INTO menu_order (id, order_version, last_updated_at)
VALUES (1, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER))
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS preserve_menu_order BEFORE DELETE ON menu_order
BEGIN
  SELECT RAISE(ABORT, 'MENU_ORDER_REQUIRED');
END;
