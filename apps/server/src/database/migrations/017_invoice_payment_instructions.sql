ALTER TABLE invoice_businesses
  ADD COLUMN IF NOT EXISTS bank_name varchar(120),
  ADD COLUMN IF NOT EXISTS account_number varchar(40);

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS payment_method varchar(30),
  ADD COLUMN IF NOT EXISTS payment_details varchar(1200);