ALTER TABLE invoice_services
  ADD COLUMN IF NOT EXISTS parent_service_id uuid REFERENCES invoice_services(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS pricing_mode varchar(10) NOT NULL DEFAULT 'bundle'
    CHECK (pricing_mode IN ('bundle', 'items'));

CREATE INDEX IF NOT EXISTS invoice_services_parent_idx
  ON invoice_services (parent_service_id, is_active, name);
