-- Consolidate the identical Draft Duel / Fixed Five / Havoc lifecycle steps
-- (leave, timeout resolve, verification challenge) into static helpers in
-- multiplayer_private, following the record_attempt / room_protocol_version
-- pattern: explicit p_kind allowlist, one static branch per mode table, no
-- dynamic SQL. Public signatures and grants, auth order, room locking, error
-- messages/codes, and the per-mode timeout_apply handlers are unchanged;
-- the public functions become thin wrappers over the helpers.
--
-- room_join is deliberately not consolidated: every statement touches mode
-- tables (room row lock, members, join attempts), so a CASE helper would
-- only triplicate its body inside one function for a near-zero saving. Its
-- shared steps (validate_code, require_actor, allocate_code via create)
-- already live in multiplayer_private.

create or replace function multiplayer_private.require_member(p_kind text, p_room_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  case p_kind
    when 'draft-duel' then if not exists (select 1 from public.draft_duel_room_members where room_id = p_room_id and uid = auth.uid()) then raise exception 'membership' using errcode = 'P0001'; end if;
    when 'fixed-five' then if not exists (select 1 from public.fixed_five_room_members where room_id = p_room_id and uid = auth.uid()) then raise exception 'membership' using errcode = 'P0001'; end if;
    when 'havoc' then if not exists (select 1 from public.havoc_multiplayer_room_members where room_id = p_room_id and uid = auth.uid()) then raise exception 'membership' using errcode = 'P0001'; end if;
    else raise exception 'invalid-mode';
  end case;
end $$;
revoke all on function multiplayer_private.require_member(text, uuid) from public, anon, authenticated;

create or replace function multiplayer_private.leave_room(p_kind text, p_room_id uuid)
returns void language plpgsql set search_path = '' as $$
declare v_updated integer;
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'draft-duel' then
      update public.draft_duel_room_members set online = false, last_seen_at = now() where room_id = p_room_id and uid = auth.uid();
      get diagnostics v_updated = row_count;
      if v_updated = 0 then raise exception 'membership' using errcode = 'P0001'; end if;
      update public.draft_duel_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
    when 'fixed-five' then
      update public.fixed_five_room_members set online = false, last_seen_at = now() where room_id = p_room_id and uid = auth.uid();
      get diagnostics v_updated = row_count;
      if v_updated = 0 then raise exception 'membership' using errcode = 'P0001'; end if;
      update public.fixed_five_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
    when 'havoc' then
      update public.havoc_multiplayer_room_members set online = false, last_seen_at = now() where room_id = p_room_id and uid = auth.uid();
      get diagnostics v_updated = row_count;
      if v_updated = 0 then raise exception 'membership' using errcode = 'P0001'; end if;
      update public.havoc_multiplayer_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
end $$;
revoke all on function multiplayer_private.leave_room(text, uuid) from public, anon, authenticated;

create or replace function multiplayer_private.timeout_resolve(p_kind text, p_room_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'draft-duel' then
      perform multiplayer_private.require_member('draft-duel', p_room_id);
      return public.draft_duel_timeout_apply(p_room_id);
    when 'fixed-five' then
      perform multiplayer_private.require_member('fixed-five', p_room_id);
      return public.fixed_five_timeout_apply(p_room_id);
    when 'havoc' then
      perform multiplayer_private.require_member('havoc', p_room_id);
      return public.havoc_multiplayer_timeout_apply(p_room_id);
    else raise exception 'invalid-mode';
  end case;
end $$;
revoke all on function multiplayer_private.timeout_resolve(text, uuid) from public, anon, authenticated;

create or replace function multiplayer_private.verification_challenge(p_kind text, p_room_id uuid)
returns text language plpgsql set search_path = '' as $$
declare v_prefix text; v_root_seed text; v_versions jsonb; v_log text;
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'draft-duel' then
      select root_seed, versions into v_root_seed, v_versions from public.draft_duel_rooms where id = p_room_id;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('draft-duel', p_room_id);
      select coalesce(string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal), '') into v_log from public.draft_duel_room_commands c where c.room_id = p_room_id;
      v_prefix := 'draft-duel-challenge-v1|';
    when 'fixed-five' then
      select root_seed, versions into v_root_seed, v_versions from public.fixed_five_rooms where id = p_room_id;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('fixed-five', p_room_id);
      select coalesce(string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal), '') into v_log from public.fixed_five_room_commands c where c.room_id = p_room_id;
      v_prefix := 'fixed-five-challenge-v1|';
    when 'havoc' then
      select root_seed, versions into v_root_seed, v_versions from public.havoc_multiplayer_rooms where id = p_room_id;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('havoc', p_room_id);
      select coalesce(string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal), '') into v_log from public.havoc_multiplayer_room_commands c where c.room_id = p_room_id;
      v_prefix := 'havoc-multiplayer-challenge-v1|';
    else raise exception 'invalid-mode';
  end case;
  return encode(extensions.digest(v_prefix || p_room_id::text || '|' || v_root_seed || '|' || v_versions::text || '|' || v_log, 'sha256'), 'hex');
end $$;
revoke all on function multiplayer_private.verification_challenge(text, uuid) from public, anon, authenticated;

create or replace function public.draft_duel_leave(p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin perform multiplayer_private.leave_room('draft-duel', p_room_id); end $$;

create or replace function public.fixed_five_leave(p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin perform multiplayer_private.leave_room('fixed-five', p_room_id); end $$;

create or replace function public.havoc_multiplayer_leave(p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin perform multiplayer_private.leave_room('havoc', p_room_id); end $$;

create or replace function public.draft_duel_timeout_resolve(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.timeout_resolve('draft-duel', p_room_id); end $$;

create or replace function public.fixed_five_timeout_resolve(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.timeout_resolve('fixed-five', p_room_id); end $$;

create or replace function public.havoc_multiplayer_timeout_resolve(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.timeout_resolve('havoc', p_room_id); end $$;

create or replace function public.draft_duel_verification_challenge(p_room_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.verification_challenge('draft-duel', p_room_id); end $$;

create or replace function public.fixed_five_verification_challenge(p_room_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.verification_challenge('fixed-five', p_room_id); end $$;

create or replace function public.havoc_multiplayer_verification_challenge(p_room_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.verification_challenge('havoc', p_room_id); end $$;
