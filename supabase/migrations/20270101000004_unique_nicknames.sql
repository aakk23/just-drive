-- Just Drive: Case-insensitive unique nicknames for clean leaderboard identities.
-- Resolves any existing collisions deterministically (earliest account keeps the original name;
-- later duplicates receive a short anon_tag suffix within the 20-char limit), then enforces
-- uniqueness via a partial unique expression index.

-- 1. Deterministically resolve existing duplicate nicknames (oldest created_at keeps its name).
with ranked as (
  select
    id,
    display_name,
    anon_tag,
    row_number() over (
      partition by lower(btrim(display_name))
      order by created_at asc, id asc
    ) as rn
  from public.profiles
  where display_name is not null and btrim(display_name) <> ''
)
update public.profiles p
set
  display_name = left(btrim(r.display_name), 15) || '_' || r.anon_tag,
  updated_at = now()
from ranked r
where p.id = r.id and r.rn > 1;

-- 2. Enforce case-insensitive uniqueness on non-empty nicknames.
create unique index if not exists idx_profiles_display_name_unique
  on public.profiles (lower(btrim(display_name)))
  where display_name is not null and btrim(display_name) <> '';

-- 3. Update onboarding RPC to return a friendly error on duplicate nickname collisions.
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

  begin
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
  exception
    when unique_violation then
      raise exception 'That nickname is already taken. Please choose another one.'
        using errcode = '23505';
  end;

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

-- 4. Minimal boolean-only availability check (authenticated users only; zero PII exposed).
create or replace function public.is_nickname_available(p_nickname text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_nick text := btrim(regexp_replace(coalesce(p_nickname, ''), '\s+', ' ', 'g'));
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if char_length(v_nick) < 2 or char_length(v_nick) > 20 then
    return false;
  end if;

  return not exists (
    select 1
    from public.profiles p
    where lower(btrim(p.display_name)) = lower(v_nick)
      and p.id <> v_uid
  );
end;
$$;

revoke execute on function public.is_nickname_available(text) from public, anon;
grant execute on function public.is_nickname_available(text) to authenticated;
