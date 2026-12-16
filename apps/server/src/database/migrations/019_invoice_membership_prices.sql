CREATE TABLE IF NOT EXISTS invoice_membership_prices (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  monthly_price_ngn numeric(12,2) NOT NULL CHECK (monthly_price_ngn > 0),
  annual_price_ngn numeric(12,2) NOT NULL CHECK (annual_price_ngn > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
