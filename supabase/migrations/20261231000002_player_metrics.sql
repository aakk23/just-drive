-- Just Drive: Extended Player Metrics (basis for achievements & hidden awards)
-- RLS enabled with TO authenticated + cached (select auth.uid()); zero anon access.

create table if not exists public.player_metrics (
  user_id uuid primary key references auth.users(id) on delete cascade,
  car_crashes integer not null default 0 check (car_crashes >= 0),
  rail_crashes integer not null default 0 check (rail_crashes >= 0),
  reverse_distance_m numeric(12, 2) not null default 0 check (reverse_distance_m >= 0),
  ghost_encounters integer not null default 0 check (ghost_encounters >= 0),
  forest_distance_m numeric(14, 2) not null default 0 check (forest_distance_m >= 0),
  mountain_pass_distance_m numeric(14, 2) not null default 0 check (mountain_pass_distance_m >= 0),
  top_speed_kmh numeric(6, 1) not null default 0 check (top_speed_kmh >= 0 and top_speed_kmh <= 250),
  updated_at timestamptz not null default now()
);

revoke all on public.player_metrics from public, anon;
grant select, insert, update, delete on public.player_metrics to authenticated;

alter table public.player_metrics enable row level security;

create policy "player_metrics_select_own" on public.player_metrics
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "player_metrics_insert_own" on public.player_metrics
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "player_metrics_update_own" on public.player_metrics
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "player_metrics_delete_own" on public.player_metrics
  for delete to authenticated
  using ((select auth.uid()) = user_id);
