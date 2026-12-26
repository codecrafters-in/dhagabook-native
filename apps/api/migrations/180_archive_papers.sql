-- Saved bills, orders, returns, payments and challans cannot be deleted, because other records depend on them. Archiving only takes
-- them out of the lists: they keep counting in balances, reports and GST. purged_at is never set on them; it is here because the
-- Archive reads every table the same way.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sales_docs','payments','purchase_orders','delivery_challans'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS archived_at timestamptz, ADD COLUMN IF NOT EXISTS archived_by uuid, ADD COLUMN IF NOT EXISTS purged_at timestamptz', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_archived_stamp', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OF archived ON %I FOR EACH ROW WHEN (NEW.archived AND NOT OLD.archived) EXECUTE FUNCTION archived_stamp()', t || '_archived_stamp', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (team_id, archived_at DESC) WHERE archived', t || '_archived_idx', t);
  END LOOP;
END $$;
