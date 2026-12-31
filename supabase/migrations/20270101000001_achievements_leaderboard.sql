-- Just Drive: Phase 2 Achievements (RPC-only writes), Cosmetic Rewards & Plausibility-Filtered Leaderboard
-- Security & honesty model:
--   * Direct client INSERT/UPDATE on public.player_achievements is REVOKED.
--     Unlocks are computed inside Postgres via recompute_my_achievements() with explicit trust_source:
--       - 'session_derived' from public.drive_sessions
--       - 'metric_reported' from client-reported public.player_metrics
--   * Public leaderboard rankings are computed from public.drive_sessions with plausibility guards
--     (NOT claimed as cheat-proof physics verification). awards_count is intentionally omitted.
--   * Zero raw user_id / email / OAuth full_name exposure in get_leaderboard().
--   * Anonymous fallback handle uses random profiles.anon_tag (4 uppercase hex chars from
--     gen_random_bytes(2)), immutable once assigned — never derived from email or auth.users.id.

-- Ensure pgcrypto is available for gen_random_bytes() (Supabase places it in extensions schema).
create extension if not exists pgcrypto with schema extensions;

-- 1. Extend profiles with stable non-derived anon_tag, leaderboard visibility & equipped flair
alter table public.profiles
  add column if not exists anon_tag text,
  add column if not exists show_on_leaderboard boolean not null default true,
  add column if not exists equipped_title_id text not null default 'none',
  add column if not exists equipped_emblem_id text not null default 'standard';

update public.profiles
set anon_tag = upper(encode(extensions.gen_random_bytes(2), 'hex'))
where anon_tag is null or char_length(anon_tag) <> 4;

alter table public.profiles
  alter column anon_tag set default upper(encode(extensions.gen_random_bytes(2), 'hex')),
  alter column anon_tag set not null;

-- Keep anon_tag immutable and prevent direct client updates to locked cosmetic columns
-- outside public.equip_cosmetic().
create or replace function public.profiles_guard_immutable_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.allow_cosmetic_update', true), '') <> '1' then
      new.equipped_title_id := 'none';
      new.equipped_emblem_id := 'standard';
    end if;
    if new.anon_tag is null or char_length(new.anon_tag) <> 4 then
      new.anon_tag := upper(encode(extensions.gen_random_bytes(2), 'hex'));
    end if;
  elsif tg_op = 'UPDATE' then
    new.anon_tag := old.anon_tag;
    if coalesce(current_setting('app.allow_cosmetic_update', true), '') <> '1' then
      new.equipped_title_id := old.equipped_title_id;
      new.equipped_emblem_id := old.equipped_emblem_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_immutable_anon_tag on public.profiles;
create trigger trg_profiles_immutable_anon_tag
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_immutable_fields();

-- Expand player_settings vehicle colour check to allow the 4 unlockable prestige paints.
alter table public.player_settings
  drop constraint if exists player_settings_selected_vehicle_color_check;

alter table public.player_settings
  add constraint player_settings_selected_vehicle_color_check
  check (selected_vehicle_color in (
    'guards_red', 'carrara_white', 'jet_black', 'gt_silver', 'racing_yellow', 'night_blue',
    'midnight_bronze', 'arctic_frost', 'horizon_crimson', 'phantom_slate'
  ));

-- Guard direct client writes to prestige paints unless invoked by equip_cosmetic().
create or replace function public.player_settings_guard_prestige_paint()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.selected_vehicle_color in ('midnight_bronze', 'arctic_frost', 'horizon_crimson', 'phantom_slate')
     and coalesce(current_setting('app.allow_cosmetic_update', true), '') <> '1' then
    if tg_op = 'UPDATE' then
      new.selected_vehicle_color := old.selected_vehicle_color;
    else
      new.selected_vehicle_color := 'guards_red';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_player_settings_guard_paint on public.player_settings;
create trigger trg_player_settings_guard_paint
  before insert or update on public.player_settings
  for each row execute function public.player_settings_guard_prestige_paint();

-- 2. Player achievements table (NO direct client INSERT or UPDATE)
create table if not exists public.player_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  achievement_id text not null check (char_length(achievement_id) between 2 and 64),
  tier text not null check (tier in ('bronze', 'silver', 'gold', 'midnight')),
  is_hidden boolean not null default false,
  trust_source text not null check (trust_source in ('session_derived', 'metric_reported')),
  unlocked_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

create index if not exists player_achievements_user_unlocked_idx
  on public.player_achievements (user_id, unlocked_at desc);

revoke all on public.player_achievements from public, anon;
grant select, delete on public.player_achievements to authenticated;

alter table public.player_achievements enable row level security;

drop policy if exists "player_achievements_select_own" on public.player_achievements;
create policy "player_achievements_select_own" on public.player_achievements
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "player_achievements_delete_own" on public.player_achievements;
create policy "player_achievements_delete_own" on public.player_achievements
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Pragmatic drive_sessions insert plausibility guards + partial leaderboard index
create or replace function public.drive_sessions_plausibility_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_elapsed_sec double precision;
  v_avg_kmh double precision;
begin
  if new.completed_at > now() + interval '5 minutes' then
    raise exception 'Session completion timestamp cannot be in the future';
  end if;

  if new.started_at > new.completed_at then
    raise exception 'Session start timestamp cannot be after completion';
  end if;

  if new.source = 'live' then
    if new.distance_km > 2000 then
      raise exception 'Single live session exceeds plausibility limit (2000 km)';
    end if;
    if new.distance_km >= 0.5 then
      v_elapsed_sec := extract(epoch from (new.completed_at - new.started_at));
      if v_elapsed_sec < 1 then
        raise exception 'Session duration too short for reported distance';
      end if;
      v_avg_kmh := new.distance_km / (v_elapsed_sec / 3600.0);
      if v_avg_kmh > 200 then
        raise exception 'Session average speed exceeds plausibility limit (200 km/h)';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_drive_sessions_plausibility on public.drive_sessions;
create trigger trg_drive_sessions_plausibility
  before insert on public.drive_sessions
  for each row execute function public.drive_sessions_plausibility_check();

create index if not exists drive_sessions_leaderboard_idx
  on public.drive_sessions (map_id, completed_at desc, user_id)
  where distance_km > 0 and distance_km <= 2000;

-- 4. RPC: recompute_my_achievements()
-- Only path to insert into public.player_achievements (SECURITY DEFINER, auth.uid() scoped).
create or replace function public.recompute_my_achievements()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_total_km numeric := 0;
  v_best_km numeric := 0;
  v_forest_km numeric := 0;
  v_mountain_km numeric := 0;
  v_sessions integer := 0;
  v_top_speed numeric := 0;
  v_ghost integer := 0;
  v_reverse_m numeric := 0;
  v_rail integer := 0;
  v_car integer := 0;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Session-derived metrics (plausibility-filtered drive_sessions)
  select
    coalesce(sum(s.distance_km), 0),
    coalesce(max(s.distance_km), 0),
    coalesce(sum(s.distance_km) filter (where s.map_id = 'forest'), 0),
    coalesce(sum(s.distance_km) filter (where s.map_id = 'mountain_pass'), 0),
    count(*) filter (where s.distance_km >= 0.1)
  into v_total_km, v_best_km, v_forest_km, v_mountain_km, v_sessions
  from public.drive_sessions s
  where s.user_id = v_uid
    and s.distance_km > 0
    and s.distance_km <= 2000
    and (
      s.source <> 'live'
      or s.distance_km < 0.5
      or (
        extract(epoch from (s.completed_at - s.started_at)) >= 1
        and s.distance_km / (extract(epoch from (s.completed_at - s.started_at)) / 3600.0) <= 200
      )
    );

  -- Client-reported metrics (explicitly tagged 'metric_reported')
  select
    coalesce(m.top_speed_kmh, 0),
    coalesce(m.ghost_encounters, 0),
    coalesce(m.reverse_distance_m, 0),
    coalesce(m.rail_crashes, 0),
    coalesce(m.car_crashes, 0)
  into v_top_speed, v_ghost, v_reverse_m, v_rail, v_car
  from public.player_metrics m
  where m.user_id = v_uid;

  insert into public.player_achievements (user_id, achievement_id, tier, is_hidden, trust_source)
  select v_uid, r.id, r.tier, r.is_hidden, r.trust_source
  from (
    values
      ('dist_first_drive', 'bronze', false, 'session_derived', v_total_km >= 1),
      ('dist_total_10', 'bronze', false, 'session_derived', v_total_km >= 10),
      ('dist_total_50', 'silver', false, 'session_derived', v_total_km >= 50),
      ('dist_total_100', 'gold', false, 'session_derived', v_total_km >= 100),
      ('dist_total_500', 'midnight', false, 'session_derived', v_total_km >= 500),
      ('run_best_5', 'bronze', false, 'session_derived', v_best_km >= 5),
      ('run_best_25', 'silver', false, 'session_derived', v_best_km >= 25),
      ('run_best_50', 'gold', false, 'session_derived', v_best_km >= 50),
      ('run_best_100', 'midnight', false, 'session_derived', v_best_km >= 100),
      ('map_forest_10', 'bronze', false, 'session_derived', v_forest_km >= 10),
      ('map_forest_50', 'silver', false, 'session_derived', v_forest_km >= 50),
      ('map_mountain_10', 'bronze', false, 'session_derived', v_mountain_km >= 10),
      ('map_mountain_50', 'silver', false, 'session_derived', v_mountain_km >= 50),
      ('map_both_5', 'silver', false, 'session_derived', v_forest_km >= 5 and v_mountain_km >= 5),
      ('sessions_5', 'bronze', false, 'session_derived', v_sessions >= 5),
      ('sessions_25', 'gold', false, 'session_derived', v_sessions >= 25),
      ('speed_120', 'bronze', false, 'metric_reported', v_top_speed >= 120),
      ('speed_160', 'silver', false, 'metric_reported', v_top_speed >= 160),
      ('hid_ghost_1', 'midnight', true, 'metric_reported', v_ghost >= 1),
      ('hid_ghost_3', 'midnight', true, 'metric_reported', v_ghost >= 3),
      ('hid_reverse_500', 'bronze', true, 'metric_reported', v_reverse_m >= 500),
      ('hid_reverse_2000', 'gold', true, 'metric_reported', v_reverse_m >= 2000),
      ('hid_top_183', 'gold', true, 'metric_reported', v_top_speed >= 183),
      ('hid_rail_10', 'bronze', true, 'metric_reported', v_rail >= 10),
      ('hid_car_5', 'bronze', true, 'metric_reported', v_car >= 5),
      ('hid_chaos_25', 'silver', true, 'metric_reported', (v_car + v_rail) >= 25)
  ) as r(id, tier, is_hidden, trust_source, qualified)
  where r.qualified = true
  on conflict (user_id, achievement_id) do nothing;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'achievement_id', pa.achievement_id,
        'tier', pa.tier,
        'is_hidden', pa.is_hidden,
        'trust_source', pa.trust_source,
        'unlocked_at', pa.unlocked_at
      ) order by pa.unlocked_at asc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.player_achievements pa
  where pa.user_id = v_uid;

  return v_result;
end;
$$;

revoke execute on function public.recompute_my_achievements() from public, anon;
grant execute on function public.recompute_my_achievements() to authenticated;

-- 5. RPC: equip_cosmetic(p_slot, p_reward_id)
-- Validates allowlisted rewards & checks player_achievements before equipping locked items.
create or replace function public.equip_cosmetic(
  p_slot text,
  p_reward_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_req text[];
  v_ok boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_slot = 'paint' then
    if p_reward_id in ('guards_red', 'carrara_white', 'jet_black', 'gt_silver', 'racing_yellow', 'night_blue') then
      v_ok := true;
    elsif p_reward_id = 'midnight_bronze' then
      v_req := array['dist_total_50'];
    elsif p_reward_id = 'arctic_frost' then
      v_req := array['map_mountain_50'];
    elsif p_reward_id = 'horizon_crimson' then
      v_req := array['dist_total_100'];
    elsif p_reward_id = 'phantom_slate' then
      v_req := array['hid_ghost_1'];
    else
      raise exception 'Unknown paint reward';
    end if;
  elsif p_slot = 'title' then
    if p_reward_id = 'none' then
      v_ok := true;
    elsif p_reward_id = 'night_cruiser' then
      v_req := array['dist_total_10'];
    elsif p_reward_id = 'timberline' then
      v_req := array['map_forest_50'];
    elsif p_reward_id = 'summit_line' then
      v_req := array['map_mountain_50'];
    elsif p_reward_id = 'two_horizons' then
      v_req := array['map_both_5'];
    elsif p_reward_id = 'redline' then
      v_req := array['speed_160'];
    elsif p_reward_id = 'no_destination' then
      v_req := array['run_best_25'];
    elsif p_reward_id = 'endless_horizon' then
      v_req := array['dist_total_500'];
    elsif p_reward_id = 'seen_in_fog' then
      v_req := array['hid_ghost_1'];
    elsif p_reward_id = 'moonwalker' then
      v_req := array['hid_reverse_2000'];
    else
      raise exception 'Unknown title reward';
    end if;
  elsif p_slot = 'emblem' then
    if p_reward_id = 'standard' then
      v_ok := true;
    elsif p_reward_id = 'bronze_ring' then
      v_req := array['dist_first_drive'];
    elsif p_reward_id = 'alloy_ring' then
      v_req := array['dist_total_50'];
    elsif p_reward_id = 'amber_ring' then
      v_req := array['dist_total_100'];
    elsif p_reward_id = 'horizon_bar' then
      v_req := array['dist_total_500', 'run_best_100'];
    elsif p_reward_id = 'phantom_halo' then
      v_req := array['hid_ghost_3'];
    else
      raise exception 'Unknown emblem reward';
    end if;
  else
    raise exception 'Unknown cosmetic slot';
  end if;

  if not v_ok then
    select exists (
      select 1 from public.player_achievements pa
      where pa.user_id = v_uid and pa.achievement_id = any(v_req)
    ) into v_ok;
  end if;

  if not v_ok then
    raise exception 'Reward is locked';
  end if;

  if p_slot = 'paint' then
    perform set_config('app.allow_cosmetic_update', '1', true);
    insert into public.player_settings (user_id, selected_vehicle_color, selected_vehicle_color_updated_at, updated_at)
    values (v_uid, p_reward_id, now(), now())
    on conflict (user_id) do update set
      selected_vehicle_color = excluded.selected_vehicle_color,
      selected_vehicle_color_updated_at = excluded.selected_vehicle_color_updated_at,
      updated_at = now();
  elsif p_slot = 'title' then
    perform set_config('app.allow_cosmetic_update', '1', true);
    update public.profiles set equipped_title_id = p_reward_id, updated_at = now() where id = v_uid;
  elsif p_slot = 'emblem' then
    perform set_config('app.allow_cosmetic_update', '1', true);
    update public.profiles set equipped_emblem_id = p_reward_id, updated_at = now() where id = v_uid;
  end if;

  return jsonb_build_object('slot', p_slot, 'reward_id', p_reward_id);
end;
$$;

revoke execute on function public.equip_cosmetic(text, text) from public, anon;
grant execute on function public.equip_cosmetic(text, text) to authenticated;

-- 6. RPC: get_leaderboard(p_board, p_window, p_limit)
-- Public read-only (anon + authenticated) with ZERO PII (no user_id, no email, no awards_count).
create or replace function public.get_leaderboard(
  p_board text,
  p_window text default 'all',
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_lim integer := greatest(1, least(100, coalesce(p_limit, 50)));
  v_cutoff timestamptz := case when p_window = '30d' then now() - interval '30 days' else '-infinity'::timestamptz end;
  v_entries jsonb;
  v_my_entry jsonb;
  v_total integer := 0;
begin
  if p_board not in ('total_distance', 'best_drive', 'forest_distance', 'mountain_pass_distance') then
    raise exception 'Invalid leaderboard board';
  end if;
  if p_window not in ('all', '30d') then
    raise exception 'Invalid leaderboard window';
  end if;

  with eligible_sessions as (
    select s.user_id, s.map_id, s.distance_km
    from public.drive_sessions s
    join public.profiles p on p.id = s.user_id
    where p.show_on_leaderboard = true
      and s.distance_km > 0
      and s.distance_km <= 2000
      and s.completed_at >= v_cutoff
      and (p_window = 'all' or s.source = 'live')
      and (
        s.source <> 'live'
        or s.distance_km < 0.5
        or (
          extract(epoch from (s.completed_at - s.started_at)) >= 1
          and s.distance_km / (extract(epoch from (s.completed_at - s.started_at)) / 3600.0) <= 200
        )
      )
      and (
        p_board not in ('forest_distance', 'mountain_pass_distance')
        or (p_board = 'forest_distance' and s.map_id = 'forest')
        or (p_board = 'mountain_pass_distance' and s.map_id = 'mountain_pass')
      )
  ),
  aggregated as (
    select
      es.user_id,
      case
        when p_board = 'best_drive' then max(es.distance_km)
        else sum(es.distance_km)
      end as value_km
    from eligible_sessions es
    group by es.user_id
    having (
      case
        when p_board = 'best_drive' then max(es.distance_km)
        else sum(es.distance_km)
      end
    ) >= 0.5
  ),
  ranked as (
    select
      row_number() over (order by a.value_km desc, p.created_at asc)::integer as rank,
      a.user_id,
      case
        when p.display_name is not null
          and char_length(btrim(p.display_name)) between 2 and 20
          and position('@' in p.display_name) = 0
        then btrim(p.display_name)
        else 'Driver #' || p.anon_tag
      end as display_name,
      p.equipped_title_id as title_id,
      p.equipped_emblem_id as emblem_id,
      coalesce(ps.selected_vehicle_color, 'guards_red') as car_color,
      round(a.value_km::numeric, 2) as value_km,
      (v_uid is not null and a.user_id = v_uid) as is_you
    from aggregated a
    join public.profiles p on p.id = a.user_id
    left join public.player_settings ps on ps.user_id = a.user_id
  )
  select
    count(*)::integer,
    coalesce(
      (select jsonb_agg(
        jsonb_build_object(
          'rank', r.rank,
          'display_name', r.display_name,
          'title_id', r.title_id,
          'emblem_id', r.emblem_id,
          'car_color', r.car_color,
          'is_you', r.is_you,
          'value_km', r.value_km
        ) order by r.rank asc
      ) from (select * from ranked order by rank asc limit v_lim) r),
      '[]'::jsonb
    ),
    (
      select jsonb_build_object(
        'rank', r.rank,
        'display_name', r.display_name,
        'title_id', r.title_id,
        'emblem_id', r.emblem_id,
        'car_color', r.car_color,
        'is_you', r.is_you,
        'value_km', r.value_km
      )
      from ranked r
      where r.is_you = true
      limit 1
    )
  into v_total, v_entries, v_my_entry
  from ranked;

  return jsonb_build_object(
    'board', p_board,
    'window', p_window,
    'disclaimer', 'Plausibility-filtered community rankings',
    'updated_at', now(),
    'entries', v_entries,
    'my_entry', v_my_entry,
    'total_ranked', v_total
  );
end;
$$;

revoke execute on function public.get_leaderboard(text, text, integer) from public;
grant execute on function public.get_leaderboard(text, text, integer) to anon, authenticated;
