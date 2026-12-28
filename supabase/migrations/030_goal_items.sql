-- Goals redesign: a goal's list (songs, dishes, milestones) is its life_counter_entry rows.
-- Each can be planned for a month and ticked when done; its album holds the proof.
-- Existing rows were all things already done, so they backfill as done.
alter table public.life_counter_entry
  add column if not exists month text check (month ~ '^\d{4}-\d{2}$'),
  add column if not exists done boolean not null default true;
alter table public.life_counter_entry alter column done set default false;
create index if not exists life_counter_entry_month_idx on public.life_counter_entry (user_id, month) where goal_id is not null;
