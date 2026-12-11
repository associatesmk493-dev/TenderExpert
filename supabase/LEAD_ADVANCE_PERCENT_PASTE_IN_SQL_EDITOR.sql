-- Paste this whole file in Supabase -> SQL Editor -> Run.
-- Adds "payment terms" (advance %) to leads so the agreed amount is calculated automatically.
alter table public.b2g_leads add column if not exists advance_percent numeric
  check (advance_percent is null or (advance_percent > 0 and advance_percent <= 100));
