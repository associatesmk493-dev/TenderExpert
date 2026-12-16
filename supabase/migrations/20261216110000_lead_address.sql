-- Full address of a lead (office / plant), shown on the lead page next to city and state.
alter table public.b2g_leads add column if not exists address text;
