-- Paste this whole file in Supabase -> SQL Editor -> Run.
-- Lets an expense be marked "to be paid" (vendor balance) with a due date. Existing expenses stay "paid".
alter table public.b2g_expenses
  add column if not exists payment_status text not null default 'paid' check (payment_status in ('paid','pending')),
  add column if not exists due_date date;
