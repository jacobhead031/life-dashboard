-- A goal measured by one number that fills toward a target (dollars invested, pounds lifted)
-- instead of a list. unit set = amount goal: count_current is now, lifetime_target the target.
alter table public.life_goal add column if not exists unit text check (unit in ('$', 'lb'));
