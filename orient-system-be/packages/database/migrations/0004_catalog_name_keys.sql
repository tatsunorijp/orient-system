-- Keep the referenced tables and their indexes in place. The application
-- computes Unicode keys. Reject empty keys even for direct SQL writes.
CREATE TRIGGER categories_name_key_insert BEFORE INSERT ON categories
WHEN length(trim(NEW.normalized_name)) = 0
BEGIN
  SELECT RAISE(ABORT, 'EMPTY_CATEGORY_NAME_KEY');
END;
--> statement-breakpoint
CREATE TRIGGER categories_name_key_update BEFORE UPDATE OF normalized_name ON categories
WHEN length(trim(NEW.normalized_name)) = 0
BEGIN
  SELECT RAISE(ABORT, 'EMPTY_CATEGORY_NAME_KEY');
END;
--> statement-breakpoint
CREATE TRIGGER products_name_key_insert BEFORE INSERT ON products
WHEN length(trim(NEW.normalized_name)) = 0
BEGIN
  SELECT RAISE(ABORT, 'EMPTY_PRODUCT_NAME_KEY');
END;
--> statement-breakpoint
CREATE TRIGGER products_name_key_update BEFORE UPDATE OF normalized_name ON products
WHEN length(trim(NEW.normalized_name)) = 0
BEGIN
  SELECT RAISE(ABORT, 'EMPTY_PRODUCT_NAME_KEY');
END;
