-- Payment terms on a lead: the percentage of the total the client pays up front.
-- The agreed (expected) amount is calculated from it. Empty = a custom amount typed by hand.
alter table public.b2g_leads add column if not exists advance_percent numeric
  check (advance_percent is null or (advance_percent > 0 and advance_percent <= 100));
