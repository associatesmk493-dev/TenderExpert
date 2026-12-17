-- "Collaboration with whom": the partner a lead came through, and the sharing / expense terms agreed with them.
alter table public.b2g_leads add column if not exists collaboration_partner text;
alter table public.b2g_leads add column if not exists collaboration_terms text;
