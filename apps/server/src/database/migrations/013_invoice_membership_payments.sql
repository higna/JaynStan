CREATE TABLE IF NOT EXISTS invoice_membership_payments (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reference varchar(100) NOT NULL UNIQUE,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  currency varchar(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);

CREATE INDEX IF NOT EXISTS invoice_membership_payments_user_created_idx
  ON invoice_membership_payments (user_id, created_at DESC);
