ALTER TABLE invoice_businesses
  ADD COLUMN IF NOT EXISTS show_watermark boolean NOT NULL DEFAULT false;
