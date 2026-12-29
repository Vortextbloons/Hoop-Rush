-- Remove the shared pre-room lobby layer. Every mode room already owns its
-- four-digit code and lobby phase, so clients create and join mode rooms
-- directly. The pre-room lobby table was the only cross-mode lookup; its
-- adapters, dispatcher, public lobby RPCs, and realtime topics go with it.

drop policy if exists "lobby members read profile presence" on realtime.messages;
drop policy if exists "lobby members send profile presence" on realtime.messages;
alter publication supabase_realtime drop table public.multiplayer_lobbies;

drop function if exists public.multiplayer_lobby_command(jsonb);
drop function if exists public.multiplayer_lobby_snapshot(uuid);
drop function if exists multiplayer_private.dispatch(text, text, uuid, jsonb);
drop function if exists multiplayer_private.cap_rush_adapter(text, uuid, jsonb);
drop function if exists multiplayer_private.draft_duel_adapter(text, uuid, jsonb);
drop function if exists multiplayer_private.fixed_five_adapter(text, uuid, jsonb);
drop function if exists multiplayer_private.havoc_multiplayer_adapter(text, uuid, jsonb);
drop table public.multiplayer_lobbies;

create or replace function multiplayer_private.allocate_code() returns text
  language plpgsql set search_path = '' as $$
declare v_code text; v_bytes bytea; v_value integer;
begin
  perform pg_advisory_xact_lock(731904);
  for v_i in 1..10000 loop
    v_bytes := extensions.gen_random_bytes(2);
    v_value := get_byte(v_bytes, 0) * 256 + get_byte(v_bytes, 1);
    if v_value >= 60000 then continue; end if;
    v_code := lpad((v_value % 10000)::text, 4, '0');
    if not exists (select 1 from public.fixed_five_rooms where code = v_code and code_active)
      and not exists (select 1 from public.draft_duel_rooms where code = v_code and code_active)
      and not exists (select 1 from public.havoc_multiplayer_rooms where code = v_code and code_active)
      and not exists (select 1 from public.cap_rush_multiplayer_rooms where code = v_code and code_active) then
      return v_code;
    end if;
  end loop;
  raise exception 'code capacity exhausted';
end $$;
