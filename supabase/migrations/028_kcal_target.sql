-- Daily calorie target: what the Fuel ring on /coach fills against.
alter table public.tri_profile add column if not exists kcal_target int;
