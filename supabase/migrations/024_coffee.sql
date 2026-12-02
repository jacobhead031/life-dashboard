-- Coffee (/coffee): my coffee shops, visited and want-to-go, with hours, a rating and a study-spot ranking.
-- Mine only (the coffee sub-tab on /dates stays the shared date-cafe list).
-- The Sunday agent (~/health-coach/coffee_recs.py) inserts recommendations with source = 'agent'.

create table if not exists public.coffee_shop (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users on delete cascade,
  name          text not null,
  neighbourhood text,
  address       text,
  maps_url      text,
  hours         jsonb not null default '{}', -- {"1":["07:00","18:00"], ...} ISO weekday 1=Mon..7=Sun; missing day = closed
  visited_on    date,                        -- null = want to go
  rating        int check (rating between 1 and 10),
  study_score   int check (study_score between 1 and 10), -- null = not a study spot
  wifi          boolean,
  outlets       boolean,
  noise         text check (noise in ('quiet', 'medium', 'loud')),
  seating       text check (seating in ('few', 'some', 'lots')),
  go_to_order   text,
  price         text check (price in ('free', '$', '$$', '$$$')),
  review        text,
  why           text,                        -- the agent's one-line reason
  source        text not null default 'manual' check (source in ('manual', 'agent')),
  position      double precision not null default 0, -- lower = higher in "want to go"
  created_at    timestamptz not null default now()
);
create index if not exists coffee_shop_user_idx on public.coffee_shop (user_id, position);

create table if not exists public.coffee_media (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.coffee_shop on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  path       text not null, -- goal-photos bucket: <user_id>/<shop_id>/<ts>-<filename> (its policy keys on the uid segment)
  kind       text not null check (kind in ('image', 'video')),
  created_at timestamptz not null default now()
);
create index if not exists coffee_media_shop_idx on public.coffee_media (shop_id, created_at);

alter table public.coffee_shop enable row level security;
alter table public.coffee_media enable row level security;

drop policy if exists "users manage own coffee_shop" on public.coffee_shop;
create policy "users manage own coffee_shop" on public.coffee_shop
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "users manage own coffee_media" on public.coffee_media;
create policy "users manage own coffee_media" on public.coffee_media
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
