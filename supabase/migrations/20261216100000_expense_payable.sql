-- Vendor payables: an expense can be "to be paid" (a bill we owe) as well as "paid".
-- Existing expenses stay "paid". Completing an order does not change these.
alter table public.b2g_expenses
  add column if not exists payment_status text not null default 'paid' check (payment_status in ('paid','pending')),
  add column if not exists due_date date;
