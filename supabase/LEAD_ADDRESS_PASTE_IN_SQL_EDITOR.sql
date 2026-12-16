-- Paste this whole file in Supabase -> SQL Editor -> Run.
-- Adds a full "Address" field to leads.
alter table public.b2g_leads add column if not exists address text;
