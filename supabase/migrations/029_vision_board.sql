-- Vision board on Today: one focus per month with rotating lines, and the photos
-- Jacob uploads for that month. Photos belong to the month, lines to the focus goal.
alter table public.monthly_goal
  add column if not exists is_focus boolean not null default false,
  add column if not exists lines text[] not null default '{}';

create unique index if not exists monthly_goal_one_focus
  on public.monthly_goal (user_id, month) where is_focus;

create table if not exists public.month_photo (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  month      text not null check (month ~ '^\d{4}-\d{2}$'),
  path       text not null, -- goal-photos bucket: <user_id>/month-<YYYY-MM>/<ts>-<filename>
  created_at timestamptz not null default now()
);
create index if not exists month_photo_month_idx on public.month_photo (user_id, month, created_at);

alter table public.month_photo enable row level security;

drop policy if exists month_photo_own on public.month_photo;
create policy month_photo_own on public.month_photo
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
