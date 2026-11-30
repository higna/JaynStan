ALTER TABLE invoice_membership_payments
  ADD COLUMN IF NOT EXISTS membership_period varchar(10) NOT NULL DEFAULT 'yearly'
  CHECK (membership_period IN ('monthly', 'yearly'));
