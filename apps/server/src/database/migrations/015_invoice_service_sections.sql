ALTER TABLE invoice_services
  ADD COLUMN IF NOT EXISTS section_name varchar(100) NOT NULL DEFAULT 'Services';

ALTER TABLE invoice_services
  ADD CONSTRAINT invoice_services_section_name_check
  CHECK (length(trim(section_name)) BETWEEN 1 AND 100);

CREATE INDEX IF NOT EXISTS invoice_services_business_section_idx
  ON invoice_services (business_id, section_name, is_active DESC, name);
