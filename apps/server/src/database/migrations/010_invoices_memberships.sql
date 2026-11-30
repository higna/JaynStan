ALTER TABLE users
  ADD COLUMN IF NOT EXISTS activation_pending boolean NOT NULL DEFAULT false;

UPDATE users
SET activation_pending = true
WHERE email_verified = false AND password_hash IS NOT NULL AND google_subject IS NULL;

CREATE TABLE IF NOT EXISTS invoice_memberships (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  paid_through timestamptz,
  admin_access_until timestamptz,
  admin_access_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((trial_started_at IS NULL) = (trial_ends_at IS NULL))
);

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

CREATE TABLE IF NOT EXISTS invoice_businesses (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  business_name varchar(180) NOT NULL,
  logo_url text,
  contact_email varchar(320),
  phone varchar(40),
  address text,
  currency varchar(3) NOT NULL DEFAULT 'NGN',
  tax_percentage numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percentage BETWEEN 0 AND 100),
  show_business_name boolean NOT NULL DEFAULT true,
  show_logo boolean NOT NULL DEFAULT true,
  include_tax boolean NOT NULL DEFAULT true,
  template varchar(20) NOT NULL DEFAULT 'classic' CHECK (template IN ('classic', 'modern', 'minimal', 'bold', 'elegant')),
  invoice_sequence integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoice_services (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES invoice_businesses(id) ON DELETE CASCADE,
  name varchar(180) NOT NULL,
  description text,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_services_business_idx ON invoice_services (business_id, is_active, name);

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES invoice_businesses(id) ON DELETE CASCADE,
  invoice_number varchar(40) NOT NULL,
  client_name varchar(180) NOT NULL,
  client_email varchar(320),
  client_address text,
  issue_date date NOT NULL,
  due_date date,
  currency varchar(3) NOT NULL,
  items jsonb NOT NULL,
  subtotal numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  tax_percentage numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percentage BETWEEN 0 AND 100),
  tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total numeric(14,2) NOT NULL CHECK (total >= 0),
  notes text,
  business_snapshot jsonb NOT NULL,
  template varchar(20) NOT NULL CHECK (template IN ('classic', 'modern', 'minimal', 'bold', 'elegant')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS invoices_business_created_idx ON invoices (business_id, created_at DESC);
