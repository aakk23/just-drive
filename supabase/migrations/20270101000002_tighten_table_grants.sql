-- Defense-in-depth: explicitly revoke Supabase default table grants on player_achievements
-- and drive_sessions so authenticated holds ONLY minimal required privileges.
revoke all on public.player_achievements from public, anon, authenticated;
grant select, delete on public.player_achievements to authenticated;

revoke insert, update, delete, truncate, references, trigger on public.drive_sessions from authenticated;
grant select, insert, delete on public.drive_sessions to authenticated;
