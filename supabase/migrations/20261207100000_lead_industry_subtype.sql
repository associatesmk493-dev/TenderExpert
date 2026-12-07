-- Optional type / sub-category under a lead's industry (e.g. Manufacturing -> Valves).
alter table public.b2g_leads add column if not exists industry_sub text;
