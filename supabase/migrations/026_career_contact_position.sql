-- Outreach is ranked: lower = contact first. The Sunday agent writes the order (career_agent.py rank_contacts).
alter table public.career_contact add column if not exists position double precision not null default 0;
