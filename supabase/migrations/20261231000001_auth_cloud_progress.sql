-- Just Drive: Auth & Cloud Progress Schema
-- Security model:
--   * Guest gameplay runs locally in IndexedDB; zero anon access to player tables.
--   * RLS enabled on every table with TO authenticated + cached (select auth.uid()).
--   * UPDATE policies include both USING and WITH CHECK.
--   * Functions use SECURITY INVOKER with empty search_path (no RLS bypass).

-- 1. Player profiles (one row per authenticated user)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Individual eligible drive sessions (single source of truth for derived stats)
create table if not exists public.drive_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  distance_km numeric(10, 3) not null check (distance_km >= 0 and distance_km <= 50000),
  map_id text not null check (map_id in ('forest', 'mountain_pass')),
  source text not null default 'live' check (source in ('live', 'legacy')),
  started_at timestamptz not null,
  completed_at timestamptz not null check (completed_at >= started_at),
  created_at timestamptz not null default now()
);

create index if not exists drive_sessions_user_id_idx on public.drive_sessions (user_id);
create index if not exists drive_sessions_user_completed_idx
  on public.drive_sessions (user_id, completed_at desc);

-- 3. Player settings with per-field timestamps for multi-device conflict resolution
create table if not exists public.player_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  selected_vehicle_color text not null default 'guards_red'
    check (selected_vehicle_color in (
      'guards_red', 'carrara_white', 'jet_black', 'gt_silver', 'racing_yellow', 'night_blue'
    )),
  selected_vehicle_color_updated_at timestamptz not null default now(),
  preferred_map text not null default 'forest'
    check (preferred_map in ('forest', 'mountain_pass')),
  preferred_map_updated_at timestamptz not null default now(),
  camera_mode text not null default 'chase'
    check (camera_mode in ('chase', 'cockpit')),
  camera_mode_updated_at timestamptz not null default now(),
  settings jsonb not null default '{}'::jsonb,
  settings_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Migration ledger to guarantee idempotent guest-to-account imports
create table if not exists public.guest_migrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  guest_id uuid not null,
  sessions_imported integer not null default 0 check (sessions_imported >= 0),
  completed_at timestamptz not null default now(),
  unique (user_id, guest_id)
);

create index if not exists guest_migrations_user_id_idx on public.guest_migrations (user_id);

-- Explicit Data API privileges (no anonymous access)
revoke all on public.profiles from public, anon;
revoke all on public.drive_sessions from public, anon;
revoke all on public.player_settings from public, anon;
revoke all on public.guest_migrations from public, anon;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, delete on public.drive_sessions to authenticated;
grant select, insert, update, delete on public.player_settings to authenticated;
grant select, insert, delete on public.guest_migrations to authenticated;

-- Enable Row Level Security on every exposed table
alter table public.profiles enable row level security;
alter table public.drive_sessions enable row level security;
alter table public.player_settings enable row level security;
alter table public.guest_migrations enable row level security;

-- profiles policies
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "profiles_delete_own" on public.profiles
  for delete to authenticated
  using ((select auth.uid()) = id);

-- drive_sessions policies (immutable once written by session UUID; delete allowed for account cleanup)
create policy "drive_sessions_select_own" on public.drive_sessions
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "drive_sessions_insert_own" on public.drive_sessions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "drive_sessions_delete_own" on public.drive_sessions
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- player_settings policies
create policy "player_settings_select_own" on public.player_settings
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "player_settings_insert_own" on public.player_settings
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "player_settings_update_own" on public.player_settings
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "player_settings_delete_own" on public.player_settings
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- guest_migrations policies
create policy "guest_migrations_select_own" on public.guest_migrations
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "guest_migrations_insert_own" on public.guest_migrations
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "guest_migrations_delete_own" on public.guest_migrations
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 5. Derived player stats RPC (single source of truth from drive_sessions)
create or replace function public.get_player_stats()
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total_distance_km', coalesce(sum(s.distance_km), 0)::numeric(12, 3),
    'best_drive_km', coalesce(max(s.distance_km), 0)::numeric(12, 3),
    'total_sessions', count(*)::integer
  )
  from public.drive_sessions s
  where s.user_id = (select auth.uid());
$$;

revoke execute on function public.get_player_stats() from public, anon;
grant execute on function public.get_player_stats() to authenticated;

-- 6. Atomic guest-to-account migration RPC (single transaction, idempotent on UUIDs & ledger)
create or replace function public.migrate_guest_progress(
  p_guest_id uuid,
  p_sessions jsonb default '[]'::jsonb,
  p_settings jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_already boolean := false;
  v_imported integer := 0;
  v_stats jsonb;
  v_color text;
  v_color_ts timestamptz;
  v_map text;
  v_map_ts timestamptz;
  v_cam text;
  v_cam_ts timestamptz;
  v_extra jsonb;
  v_extra_ts timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_guest_id is null then
    raise exception 'Valid guest_id is required';
  end if;

  select exists (
    select 1 from public.guest_migrations gm
    where gm.user_id = v_uid and gm.guest_id = p_guest_id
  ) into v_already;

  if not v_already then
    -- Insert eligible guest sessions with original UUIDs (idempotent across devices)
    if p_sessions is not null and jsonb_typeof(p_sessions) = 'array' then
      with inserted as (
        insert into public.drive_sessions (
          id, user_id, distance_km, map_id, source, started_at, completed_at
        )
        select
          (elem->>'id')::uuid,
          v_uid,
          round(greatest(0::numeric, least(50000::numeric, (elem->>'distance_km')::numeric)), 3),
          case
            when (elem->>'map_id') = 'mountain_pass' then 'mountain_pass'
            else 'forest'
          end,
          case
            when (elem->>'source') = 'legacy' then 'legacy'
            else 'live'
          end,
          (elem->>'started_at')::timestamptz,
          greatest((elem->>'started_at')::timestamptz, (elem->>'completed_at')::timestamptz)
        from jsonb_array_elements(p_sessions) as elem
        where elem ? 'id'
          and elem ? 'distance_km'
          and elem ? 'started_at'
          and elem ? 'completed_at'
          and (elem->>'distance_km')::numeric >= 0
          and (elem->>'distance_km')::numeric <= 50000
        on conflict (id) do nothing
        returning 1
      )
      select count(*)::integer into v_imported from inserted;
    end if;

    -- Merge player_settings per field (latest timestamp wins per field)
    if p_settings is not null and jsonb_typeof(p_settings) = 'object' then
      v_color := coalesce(p_settings->>'selected_vehicle_color', 'guards_red');
      if v_color not in (
        'guards_red', 'carrara_white', 'jet_black', 'gt_silver', 'racing_yellow', 'night_blue'
      ) then
        v_color := 'guards_red';
      end if;
      v_color_ts := coalesce((p_settings->>'selected_vehicle_color_updated_at')::timestamptz, now());

      v_map := coalesce(p_settings->>'preferred_map', 'forest');
      if v_map not in ('forest', 'mountain_pass') then
        v_map := 'forest';
      end if;
      v_map_ts := coalesce((p_settings->>'preferred_map_updated_at')::timestamptz, now());

      v_cam := coalesce(p_settings->>'camera_mode', 'chase');
      if v_cam not in ('chase', 'cockpit') then
        v_cam := 'chase';
      end if;
      v_cam_ts := coalesce((p_settings->>'camera_mode_updated_at')::timestamptz, now());

      v_extra := coalesce(p_settings->'settings', '{}'::jsonb);
      if jsonb_typeof(v_extra) <> 'object' then
        v_extra := '{}'::jsonb;
      end if;
      v_extra_ts := coalesce((p_settings->>'settings_updated_at')::timestamptz, now());

      insert into public.player_settings (
        user_id,
        selected_vehicle_color, selected_vehicle_color_updated_at,
        preferred_map, preferred_map_updated_at,
        camera_mode, camera_mode_updated_at,
        settings, settings_updated_at,
        updated_at
      )
      values (
        v_uid,
        v_color, v_color_ts,
        v_map, v_map_ts,
        v_cam, v_cam_ts,
        v_extra, v_extra_ts,
        now()
      )
      on conflict (user_id) do update set
        selected_vehicle_color = case
          when excluded.selected_vehicle_color_updated_at >= public.player_settings.selected_vehicle_color_updated_at
          then excluded.selected_vehicle_color
          else public.player_settings.selected_vehicle_color
        end,
        selected_vehicle_color_updated_at = greatest(
          public.player_settings.selected_vehicle_color_updated_at,
          excluded.selected_vehicle_color_updated_at
        ),
        preferred_map = case
          when excluded.preferred_map_updated_at >= public.player_settings.preferred_map_updated_at
          then excluded.preferred_map
          else public.player_settings.preferred_map
        end,
        preferred_map_updated_at = greatest(
          public.player_settings.preferred_map_updated_at,
          excluded.preferred_map_updated_at
        ),
        camera_mode = case
          when excluded.camera_mode_updated_at >= public.player_settings.camera_mode_updated_at
          then excluded.camera_mode
          else public.player_settings.camera_mode
        end,
        camera_mode_updated_at = greatest(
          public.player_settings.camera_mode_updated_at,
          excluded.camera_mode_updated_at
        ),
        settings = case
          when excluded.settings_updated_at >= public.player_settings.settings_updated_at
          then excluded.settings
          else public.player_settings.settings
        end,
        settings_updated_at = greatest(
          public.player_settings.settings_updated_at,
          excluded.settings_updated_at
        ),
        updated_at = now();
    end if;

    insert into public.guest_migrations (user_id, guest_id, sessions_imported)
    values (v_uid, p_guest_id, v_imported)
    on conflict (user_id, guest_id) do nothing;
  end if;

  select public.get_player_stats() into v_stats;

  return jsonb_build_object(
    'already_migrated', v_already,
    'sessions_imported', v_imported,
    'stats', v_stats
  );
end;
$$;

revoke execute on function public.migrate_guest_progress(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.migrate_guest_progress(uuid, jsonb, jsonb) to authenticated;
