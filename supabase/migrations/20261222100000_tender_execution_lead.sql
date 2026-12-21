-- Tender execution: a lead can point to an approved tender.
alter table public.b2g_leads add column if not exists tender_opportunity_id uuid;
notify pgrst, 'reload schema';
