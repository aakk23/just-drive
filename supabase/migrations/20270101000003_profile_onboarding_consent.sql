-- Just Drive: Mandatory Profile Onboarding, Public/Private Status & Consent Gate
-- Guarantees no newly authenticated account can appear on public rankings until
-- it explicitly chooses a validated nickname, profile visibility (public/private),
-- and records informed consent.

alter table public.profiles
  add column if not exists consent_accepted_at timestamptz,
  add column if not exists consent_version text,
  add column if not exists onboarding_completed_at timestamptz;

-- Default show_on_leaderboard stays FALSE until explicitly chosen during onboarding,
-- preventing any unconsented account from ever leaking onto public rankings.
alter table public.profiles
  alter column show_on_leaderboard set default false;

-- Atomic server-validated onboarding completion RPC (SECURITY INVOKER, own row only).
create or replace function public.complete_profile_onboarding(
  p_display_name text,
  p_is_public boolean,
  p_consent_version text default 'v1'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_nick text := btrim(regexp_replace(coalesce(p_display_name, ''), '\s+', ' ', 'g'));
  v_ver text := coalesce(nullif(btrim(p_consent_version), ''), 'v1');
  v_now timestamptz := now();
  v_tag text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if char_length(v_nick) < 2 or char_length(v_nick) > 20 then
    raise exception 'Nickname must be between 2 and 20 characters';
  end if;

  if position('@' in v_nick) > 0 then
    raise exception 'Nickname cannot be an email address';
  end if;

  if v_nick !~ '^[A-Za-z0-9 _-]+$' then
    raise exception 'Nickname may only use letters, numbers, spaces, hyphens, or underscores';
  end if;

  if p_is_public is null then
    raise exception 'Please choose Public or Private profile status';
  end if;

  insert into public.profiles (
    id,
    display_name,
    show_on_leaderboard,
    consent_accepted_at,
    consent_version,
    onboarding_completed_at,
    updated_at
  )
  values (
    v_uid,
    v_nick,
    p_is_public,
    v_now,
    v_ver,
    v_now,
    v_now
  )
  on conflict (id) do update set
    display_name = excluded.display_name,
    show_on_leaderboard = excluded.show_on_leaderboard,
    consent_accepted_at = coalesce(public.profiles.consent_accepted_at, excluded.consent_accepted_at),
    consent_version = excluded.consent_version,
    onboarding_completed_at = coalesce(public.profiles.onboarding_completed_at, excluded.onboarding_completed_at),
    updated_at = excluded.updated_at
  returning anon_tag into v_tag;

  return jsonb_build_object(
    'display_name', v_nick,
    'anon_tag', v_tag,
    'show_on_leaderboard', p_is_public,
    'consent_version', v_ver,
    'consent_accepted_at', v_now,
    'onboarding_completed_at', v_now
  );
end;
$$;

revoke execute on function public.complete_profile_onboarding(text, boolean, text) from public, anon;
grant execute on function public.complete_profile_onboarding(text, boolean, text) to authenticated;

-- Tighten get_leaderboard to strictly require completed onboarding + recorded consent.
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
      and p.onboarding_completed_at is not null
      and p.consent_accepted_at is not null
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
