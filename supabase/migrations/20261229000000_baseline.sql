-- Baseline schema (squashed from migrations 20260903..20261228).
--
-- Generated with pg_dump --schema-only from a database built by applying the
-- full migration history, plus the final *_server_versions seed rows.
-- Verified by: supabase db reset (this file only), supabase test db,
-- supabase db lint, and a supabase-types.gen.ts diff against the committed
-- generated types (the same checks as .github/workflows/supabase.yml).
--
-- DEPLOYED DATABASES: do not re-run this file. Mark the squashed migrations
-- as applied instead, e.g.:
--   supabase migration repair --status applied 20261229000000
-- and revert the repair for any newer migration applied on top of it.
-- History before this baseline is preserved in git history.
--
create extension if not exists "pgcrypto";

-- Supabase init grants anon/authenticated/service_role ALL on objects created
-- by postgres in public via default privileges. pg_dump ACL statements assume
-- vanilla defaults, so revoke those grants first; the dump's trailing
-- ALTER DEFAULT PRIVILEGES statements restore them after creation.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on types from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on routines from anon, authenticated, service_role;

--
-- PostgreSQL database dump
--


-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

CREATE SCHEMA IF NOT EXISTS multiplayer_private;




CREATE FUNCTION multiplayer_private.allocate_code() RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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
      and not exists (select 1 from public.cap_rush_multiplayer_rooms where code = v_code and code_active)
      and not exists (select 1 from public.multiplayer_lobbies where code = v_code) then
      return v_code;
    end if;
  end loop;
  raise exception 'code capacity exhausted';
end $$;



CREATE FUNCTION multiplayer_private.assert_room_protocol(p_kind text, p_room_id uuid, p_client_protocol_version smallint) RETURNS void
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_required smallint := multiplayer_private.required_room_protocol_version();
  v_room smallint;
begin
  if p_client_protocol_version is null or p_client_protocol_version <> v_required then
    raise exception 'unsupported-protocol'
      using detail = jsonb_build_object(
        'reason', 'unsupported-version',
        'required', v_required,
        'client', p_client_protocol_version
      )::text;
  end if;
  v_room := multiplayer_private.room_protocol_version(p_kind, p_room_id);
  if v_room is not null and v_room <> v_required then
    raise exception 'outdated-room'
      using detail = jsonb_build_object(
        'reason', 'unsupported-version',
        'room', v_room,
        'required', v_required
      )::text,
      hint = 'Start a new room to play.';
  end if;
end $$;



CREATE FUNCTION multiplayer_private.cap_rush_adapter(p_operation text, p_room_id uuid, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_result jsonb; v_code text; v_created jsonb;
begin
  case p_operation
    when 'status' then
      select jsonb_build_object('phase', phase, 'expires_at', expires_at, 'code', code)
        into v_result from public.cap_rush_multiplayer_rooms where id = p_room_id;
    when 'lookup' then
      select jsonb_build_object('room_id', id) into v_result
        from public.cap_rush_multiplayer_rooms
        where code = p_payload->>'code' and code_active and code_expires_at > now() limit 1;
    when 'join' then
      v_result := public.cap_rush_multiplayer_room_join(p_payload->>'code');
      v_result := v_result || jsonb_build_object('room_id', v_result->>'roomId');
    when 'preview' then
      select jsonb_build_object('room_id', id) into v_result
        from public.cap_rush_multiplayer_rooms
        where code = p_payload->>'code' and code_active and code_expires_at > now() limit 1;
    when 'create' then
      v_created := public.cap_rush_multiplayer_room_create(
        coalesce(p_payload->>'variant', 'clash'),
        jsonb_build_object(
          'schemaVersion', 1,
          'variant', coalesce(p_payload->>'variant', 'clash'),
          'versionLocks', coalesce(p_payload->'versions', '{}'::jsonb)
        ));
      v_result := jsonb_build_object('room_id', v_created->>'roomId', 'code', v_created->>'code');
    when 'seat-guest' then
      if p_payload->>'uid' is not null then
        insert into public.cap_rush_multiplayer_room_members(room_id, uid, participant_id, display_name)
          values(p_room_id, (p_payload->>'uid')::uuid, 'p2', 'Guest')
          on conflict (room_id, participant_id) do nothing;
      end if;
      update public.cap_rush_multiplayer_rooms set revision = revision + 1, updated_at = now()
        where id = p_room_id;
    when 'transfer-guest' then
      if p_payload->>'uid' is not null then
        insert into public.cap_rush_multiplayer_room_members(room_id, uid, participant_id, display_name)
          values(p_room_id, (p_payload->>'uid')::uuid, 'p2', 'Guest')
          on conflict (room_id, participant_id) do update set uid = excluded.uid;
      end if;
    when 'set-invitation' then
      update public.cap_rush_multiplayer_rooms
        set code = p_payload->>'code', code_expires_at = (p_payload->>'expiresAt')::timestamptz
        where id = p_room_id;
    when 'deactivate' then
      update public.cap_rush_multiplayer_rooms set code_active = false where id = p_room_id;
    when 'remove-guest' then
      delete from public.cap_rush_multiplayer_room_members
        where room_id = p_room_id and participant_id = 'p2';
      select code into v_code from public.cap_rush_multiplayer_rooms where id = p_room_id;
      update public.cap_rush_multiplayer_rooms set revision = revision + 1, updated_at = now()
        where id = p_room_id;
      v_result := jsonb_build_object('code', v_code);
    else raise exception 'invalid-operation';
  end case;
  return v_result;
end $$;



CREATE FUNCTION multiplayer_private.dispatch(p_kind text, p_operation text, p_room_id uuid, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if p_operation is null or p_operation not in ('status', 'lookup', 'join', 'preview', 'create', 'seat-guest', 'transfer-guest', 'set-invitation', 'deactivate', 'remove-guest') then
    raise exception 'invalid-operation';
  end if;
  if p_kind is null and p_operation in ('status', 'seat-guest', 'deactivate') then return null; end if;
  case p_kind
    when 'fixed-five' then return multiplayer_private.fixed_five_adapter(p_operation, p_room_id, p_payload);
    when 'draft-duel' then return multiplayer_private.draft_duel_adapter(p_operation, p_room_id, p_payload);
    when 'havoc' then return multiplayer_private.havoc_multiplayer_adapter(p_operation, p_room_id, p_payload);
    when 'cap-rush' then return multiplayer_private.cap_rush_adapter(p_operation, p_room_id, p_payload);
    else raise exception 'invalid-mode';
  end case;
end $$;



CREATE FUNCTION multiplayer_private.draft_duel_adapter(p_operation text, p_room_id uuid, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_result jsonb; v_code text;
begin
  case p_operation
    when 'status' then
      select jsonb_build_object('phase', phase, 'expires_at', expires_at, 'code', code) into v_result from public.draft_duel_rooms where id = p_room_id;
    when 'lookup' then
      select jsonb_build_object('room_id', id) into v_result from public.draft_duel_rooms where code = p_payload->>'code' and code_active and code_expires_at > now() limit 1;
    when 'join' then v_result := public.draft_duel_room_join(p_payload->>'code');
    when 'preview' then v_result := public.draft_duel_room_preview(p_payload->>'code');
    when 'create' then v_result := public.draft_duel_room_create(p_payload->>'fairness', p_payload->>'variant', p_payload->'versions');
    when 'seat-guest' then
      if exists(select 1 from public.draft_duel_rooms where id = p_room_id and phase = 'lobby') then
        insert into public.draft_duel_room_members(room_id, uid, participant_id) values(p_room_id, (p_payload->>'uid')::uuid, 'p2');
      end if;
      update public.draft_duel_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
    when 'transfer-guest' then
      if p_payload->>'uid' is not null then
        insert into public.draft_duel_room_members(room_id, uid, participant_id) values(p_room_id, (p_payload->>'uid')::uuid, 'p2');
      end if;
    when 'set-invitation' then
      update public.draft_duel_rooms set code = p_payload->>'code', code_expires_at = (p_payload->>'expiresAt')::timestamptz where id = p_room_id;
    when 'deactivate' then update public.draft_duel_rooms set code_active = false where id = p_room_id;
    when 'remove-guest' then
      v_result := public.draft_duel_command_submit(p_room_id, gen_random_uuid()::text, null, jsonb_build_object('kind', 'remove-guest', 'targetParticipantId', 'p2'));
      if v_result->>'accepted' is distinct from 'true' then raise exception 'game-in-progress'; end if;
      select code into v_code from public.draft_duel_rooms where id = p_room_id;
      v_result := jsonb_build_object('code', v_code);
    else raise exception 'invalid-operation';
  end case;
  return v_result;
end $$;



CREATE FUNCTION multiplayer_private.fixed_five_adapter(p_operation text, p_room_id uuid, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_result jsonb; v_code text;
begin
  case p_operation
    when 'status' then
      select jsonb_build_object('phase', phase, 'expires_at', expires_at, 'code', code) into v_result from public.fixed_five_rooms where id = p_room_id;
    when 'lookup' then
      select jsonb_build_object('room_id', id) into v_result from public.fixed_five_rooms where code = p_payload->>'code' and code_active and code_expires_at > now() limit 1;
    when 'join' then v_result := public.fixed_five_room_join(p_payload->>'code');
    when 'preview' then v_result := public.fixed_five_room_preview(p_payload->>'code');
    when 'create' then v_result := public.fixed_five_room_create(p_payload->>'mode', p_payload->>'sourceMode', p_payload->>'variant', p_payload->'versions');
    when 'seat-guest' then
      if exists(select 1 from public.fixed_five_rooms where id = p_room_id and phase = 'lobby') then
        insert into public.fixed_five_room_members(room_id, uid, participant_id) values(p_room_id, (p_payload->>'uid')::uuid, 'p2');
      end if;
      update public.fixed_five_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
    when 'transfer-guest' then
      if p_payload->>'uid' is not null then
        insert into public.fixed_five_room_members(room_id, uid, participant_id) values(p_room_id, (p_payload->>'uid')::uuid, 'p2');
      end if;
    when 'set-invitation' then
      update public.fixed_five_rooms set code = p_payload->>'code', code_expires_at = (p_payload->>'expiresAt')::timestamptz where id = p_room_id;
    when 'deactivate' then update public.fixed_five_rooms set code_active = false where id = p_room_id;
    when 'remove-guest' then
      v_result := public.fixed_five_guest_remove(p_room_id, 'p2');
      if v_result->>'accepted' is distinct from 'true' then raise exception 'game-in-progress'; end if;
      select code into v_code from public.fixed_five_rooms where id = p_room_id;
      v_result := jsonb_build_object('code', v_code);
    else raise exception 'invalid-operation';
  end case;
  return v_result;
end $$;



CREATE FUNCTION multiplayer_private.fixed_five_command_submit_shared82_core(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_state public.fixed_five_rooms%rowtype;
  v_member public.fixed_five_room_members%rowtype;
  v_existing_ordinal integer;
  v_existing_actor text;
  v_kind text;
  v_game integer;
  v_candidate_game integer;
  v_game_text text;
  v_next_game integer;
  v_last_game integer;
  v_ordinal integer;
  v_revision integer;
  v_candidate jsonb;
  v_eligible jsonb := '[]'::jsonb;
  v_progress jsonb;
  v_previous integer := 0;
  v_confirmations jsonb;
begin
  select * into v_room from public.fixed_five_rooms where id = p_room_id;
  if not found
    or v_room.mode not in ('classic-shared-82', 'sandbox-shared-82')
    or v_room.versions->>'multiplayerVersion' <> 'fixed-five-multiplayer-v5'
    or p_payload->>'kind' not in ('broadcast-start', 'propose-game-result', 'confirm-game-result') then
    return public.fixed_five_command_submit_legacy(
      p_room_id, p_command_id, p_expected_revision, p_actor, p_payload);
  end if;

  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if p_payload is null or octet_length(p_payload::text) > 32768
    or p_command_id is null or octet_length(p_command_id) not between 1 and 128
    or p_actor not in ('p1', 'p2') then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;

  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select ordinal, actor_participant_id into v_existing_ordinal, v_existing_actor
    from public.fixed_five_room_commands
    where room_id = p_room_id and command_id = p_command_id limit 1;
  if found then
    if v_existing_actor is distinct from p_actor then
      return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
    end if;
    return jsonb_build_object(
      'accepted', true, 'ordinal', v_existing_ordinal, 'revision', v_room.revision);
  end if;
  select * into v_member from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_member.participant_id <> p_actor then
    return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object(
      'accepted', false, 'rejection_code', 'stale-revision', 'revision', v_room.revision);
  end if;
  if v_room.phase in ('completed', 'integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
  end if;

  v_kind := p_payload->>'kind';
  if jsonb_typeof(p_payload->'gameNumber') is distinct from 'number' then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;
  v_game_text := p_payload->>'gameNumber';
  if v_game_text !~ '^[0-9]{1,2}$' then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;
  v_game := v_game_text::integer;
  if v_game not between 1 and 82 then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;

  if v_kind = 'broadcast-start' then
    if jsonb_exists(p_payload, 'auto')
      and jsonb_typeof(p_payload->'auto') is distinct from 'boolean' then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
    if v_room.broadcast->>'gameNumber' = v_game::text
      and v_room.phase in ('broadcasting', 'game-results') then
      null;
    else
      if v_room.phase <> 'simulating' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
      end if;
      if jsonb_typeof(p_payload->'eligibleGameNumbers') is distinct from 'array' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
      if jsonb_array_length(p_payload->'eligibleGameNumbers') not between 1 and 82 then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
      for v_candidate in select value from jsonb_array_elements(p_payload->'eligibleGameNumbers') loop
        if jsonb_typeof(v_candidate) is distinct from 'number' then
          return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
        end if;
        v_game_text := v_candidate #>> '{}';
        if v_game_text !~ '^[0-9]{1,2}$' then
          return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
        end if;
        v_candidate_game := v_game_text::integer;
        if v_candidate_game not between 1 and 82 or v_candidate_game <= v_previous then
          return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
        end if;
        v_previous := v_candidate_game;
        v_eligible := v_eligible || jsonb_build_array(v_previous);
      end loop;
      v_progress := v_room.game_state->'season';
      if v_progress is not null and
        v_progress->'eligibleGameNumbers' is distinct from v_eligible then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
      v_last_game := case
        when v_progress->>'lastCompletedGameNumber' ~ '^[0-9]{1,2}$'
          then (v_progress->>'lastCompletedGameNumber')::integer
        else null
      end;
      select (entries.value #>> '{}')::integer into v_next_game
        from jsonb_array_elements(v_eligible) with ordinality as entries(value, ordinal)
        where v_last_game is null or (entries.value #>> '{}')::integer > v_last_game
        order by entries.ordinal limit 1;
      if v_next_game is distinct from v_game then
        return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
      end if;
    end if;
  else
    if v_room.phase not in ('broadcasting', 'game-results')
      or v_room.broadcast->>'gameNumber' is distinct from v_game::text
      or v_room.game_state->'season' is null then
      return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
    end if;
    if v_kind = 'propose-game-result' then
      if p_payload->>'winner' is null or p_payload->>'winner' not in ('p1', 'p2')
        or p_payload->>'resultDigest' is null
        or p_payload->>'resultDigest' !~ '^[0-9a-f]{64}$'
        or p_payload->>'tapeDigest' is null
        or p_payload->>'tapeDigest' !~ '^[0-9a-f]{64}$'
        or p_payload->>'inputDigest' is null
        or p_payload->>'inputDigest' !~ '^[0-9a-f]{64}$' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    else
      if p_payload->>'resultDigest' is null
        or p_payload->>'resultDigest' !~ '^[0-9a-f]{64}$'
        or jsonb_typeof(p_payload->'verified') is distinct from 'boolean'
        or not exists (
          select 1 from jsonb_each(coalesce(v_room.game_state->'proposals', '{}'::jsonb)) proposal
          where proposal.value->>'gameNumber' = v_game::text
            and proposal.value->>'resultDigest' = p_payload->>'resultDigest') then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    end if;
  end if;

  v_ordinal := v_room.command_count;
  begin
    insert into public.fixed_five_room_commands
      (room_id, command_id, ordinal, actor_participant_id, payload)
      values (p_room_id, p_command_id, v_ordinal, p_actor, p_payload);
  exception when unique_violation then
    select ordinal, actor_participant_id into v_existing_ordinal, v_existing_actor
      from public.fixed_five_room_commands
      where room_id = p_room_id and command_id = p_command_id limit 1;
    if v_existing_actor is distinct from p_actor then
      return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
    end if;
    return jsonb_build_object(
      'accepted', true, 'ordinal', v_existing_ordinal, 'revision', v_room.revision);
  end;

  if v_kind = 'broadcast-start'
    and v_room.broadcast->>'gameNumber' = v_game::text
    and v_room.phase in ('broadcasting', 'game-results') then
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now()
      where id = p_room_id returning revision into v_revision;
    return jsonb_build_object('accepted', true, 'ordinal', v_ordinal, 'revision', v_revision);
  elsif v_kind = 'broadcast-start' then
    v_progress := jsonb_build_object(
      'eligibleGameNumbers', v_eligible,
      'lastCompletedGameNumber', coalesce(v_progress->'lastCompletedGameNumber', 'null'::jsonb));
    update public.fixed_five_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          phase = 'broadcasting',
          broadcast = jsonb_build_object(
            'gameNumber', v_game,
            'startedAtIso', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'durationMs', 10000),
          game_state = jsonb_set(coalesce(game_state, '{}'::jsonb), '{season}', v_progress, true)
      where id = p_room_id returning revision into v_revision;
  elsif v_kind = 'propose-game-result' then
    update public.fixed_five_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          phase = 'game-results',
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              '{proposals}', coalesce(game_state->'proposals', '{}'::jsonb), true),
            array['proposals', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'resultDigest', p_payload->>'resultDigest',
              'tapeDigest', p_payload->>'tapeDigest',
              'inputDigest', p_payload->>'inputDigest',
              'winner', p_payload->>'winner'), true)
      where id = p_room_id returning revision into v_revision;
  else
    update public.fixed_five_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              '{confirmations}', coalesce(game_state->'confirmations', '{}'::jsonb), true),
            array['confirmations', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'resultDigest', p_payload->>'resultDigest',
              'verified', (p_payload->>'verified')::boolean), true)
      where id = p_room_id returning revision into v_revision;
    select * into v_state from public.fixed_five_rooms where id = p_room_id;
    v_confirmations := v_state.game_state->'confirmations';
    if v_confirmations->'p1'->>'gameNumber' = v_game::text
      and v_confirmations->'p2'->>'gameNumber' = v_game::text
      and v_confirmations->'p1'->>'resultDigest' = v_confirmations->'p2'->>'resultDigest'
      and v_confirmations->'p1'->>'verified' = 'true'
      and v_confirmations->'p2'->>'verified' = 'true' then
      update public.fixed_five_rooms
        set phase = 'simulating',
            broadcast = null,
            game_state = jsonb_build_object(
              'season', jsonb_build_object(
                'eligibleGameNumbers', v_state.game_state->'season'->'eligibleGameNumbers',
                'lastCompletedGameNumber', v_game),
              'proposals', '{}'::jsonb,
              'confirmations', '{}'::jsonb)
        where id = p_room_id returning revision into v_revision;
    end if;
  end if;

  return jsonb_build_object('accepted', true, 'ordinal', v_ordinal, 'revision', v_revision);
end;
$_$;



CREATE FUNCTION multiplayer_private.havoc_multiplayer_adapter(p_operation text, p_room_id uuid, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_result jsonb; v_code text;
begin
  case p_operation
    when 'status' then
      select jsonb_build_object('phase', phase, 'expires_at', expires_at, 'code', code) into v_result from public.havoc_multiplayer_rooms where id = p_room_id;
    when 'lookup' then
      select jsonb_build_object('room_id', id) into v_result from public.havoc_multiplayer_rooms where code = p_payload->>'code' and code_active and code_expires_at > now() limit 1;
    when 'join' then v_result := public.havoc_multiplayer_room_join(p_payload->>'code');
    when 'preview' then v_result := public.havoc_multiplayer_room_preview(p_payload->>'code');
    when 'create' then v_result := public.havoc_multiplayer_room_create(p_payload->'versions', coalesce(p_payload->>'variant', 'standard'));
    when 'seat-guest' then
      if exists(select 1 from public.havoc_multiplayer_rooms where id = p_room_id and phase = 'lobby') then
        insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(p_room_id, (p_payload->>'uid')::uuid, 'p2');
      end if;
      update public.havoc_multiplayer_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
    when 'transfer-guest' then
      if p_payload->>'uid' is not null then
        insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(p_room_id, (p_payload->>'uid')::uuid, 'p2');
      end if;
    when 'set-invitation' then
      update public.havoc_multiplayer_rooms set code = p_payload->>'code', code_expires_at = (p_payload->>'expiresAt')::timestamptz where id = p_room_id;
    when 'deactivate' then update public.havoc_multiplayer_rooms set code_active = false where id = p_room_id;
    when 'remove-guest' then
      v_result := public.havoc_multiplayer_command_submit(p_room_id, gen_random_uuid()::text, null, jsonb_build_object('kind', 'remove-guest', 'targetParticipantId', 'p2'));
      if v_result->>'accepted' is distinct from 'true' then raise exception 'game-in-progress'; end if;
      select code into v_code from public.havoc_multiplayer_rooms where id = p_room_id;
      v_result := jsonb_build_object('code', v_code);
    else raise exception 'invalid-operation';
  end case;
  return v_result;
end $$;



CREATE FUNCTION multiplayer_private.record_attempt(p_kind text, p_code text, p_limit integer, p_inclusive boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  case p_kind
    when 'fixed-five' then select count(*) into v_count from public.fixed_five_join_attempts where uid = auth.uid() and created_at > now() - interval '1 minute';
    when 'draft-duel' then select count(*) into v_count from public.draft_duel_join_attempts where uid = auth.uid() and created_at > now() - interval '1 minute';
    when 'havoc' then select count(*) into v_count from public.havoc_multiplayer_join_attempts where uid = auth.uid() and created_at > now() - interval '1 minute';
    else raise exception 'invalid-mode';
  end case;
  if v_count > p_limit or (p_inclusive and v_count = p_limit) then raise exception 'rate-limit'; end if;
  case p_kind
    when 'fixed-five' then insert into public.fixed_five_join_attempts(uid, code) values(auth.uid(), p_code);
    when 'draft-duel' then insert into public.draft_duel_join_attempts(uid, code) values(auth.uid(), p_code);
    when 'havoc' then insert into public.havoc_multiplayer_join_attempts(uid, code) values(auth.uid(), p_code);
  end case;
end $$;



CREATE FUNCTION multiplayer_private.require_actor(p_sqlstate text DEFAULT '28000'::text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if auth.uid() is null then raise exception 'anonymous session required' using errcode = p_sqlstate; end if;
end $$;



CREATE FUNCTION multiplayer_private.required_room_protocol_version() RETURNS smallint
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 2::smallint $$;



CREATE FUNCTION multiplayer_private.room_protocol_version(p_kind text, p_room_id uuid) RETURNS smallint
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_version smallint;
begin
  if p_room_id is null then return null; end if;
  case p_kind
    when 'fixed-five' then
      select room_protocol_version into v_version
        from public.fixed_five_rooms where id = p_room_id;
    when 'draft-duel' then
      select room_protocol_version into v_version
        from public.draft_duel_rooms where id = p_room_id;
    when 'havoc' then
      select room_protocol_version into v_version
        from public.havoc_multiplayer_rooms where id = p_room_id;
    when 'cap-rush' then
      select room_protocol_version into v_version
        from public.cap_rush_multiplayer_rooms where id = p_room_id;
    else
      raise exception 'invalid-mode';
  end case;
  return v_version;
end $$;



CREATE FUNCTION multiplayer_private.validate_code(p_code text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
begin
  if p_code is null or p_code !~ '^[0-9]{4}$' then raise exception 'invalid-code' using errcode = 'P0001'; end if;
end $_$;



CREATE FUNCTION public.cap_rush_multiplayer_clock() RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;



CREATE FUNCTION public.cap_rush_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb, p_state jsonb, p_state_digest text, p_accepted_at text, p_deadline jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.cap_rush_multiplayer_rooms%rowtype;
  v_member public.cap_rush_multiplayer_room_members%rowtype;
  v_existing public.cap_rush_multiplayer_room_commands%rowtype;
  v_ordinal integer;
  v_revision integer;
  v_state jsonb;
begin
  if p_command_id is null or length(p_command_id) = 0 then raise exception 'invalid-command'; end if;
  if octet_length(coalesce(p_payload::text, '')) > 1048576 then raise exception 'payload-too-large'; end if;
  select * into v_room from public.cap_rush_multiplayer_rooms where id = p_room_id for update;
  if not found then raise exception 'invalid-room'; end if;
  select * into v_member from public.cap_rush_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid();
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'not-a-member', 'revision', v_room.revision, 'ordinal', v_room.command_count);
  end if;
  select * into v_existing from public.cap_rush_multiplayer_room_commands
    where room_id = p_room_id and command_id = p_command_id;
  if found then
    if v_existing.actor_participant_id = v_member.participant_id and v_existing.payload = p_payload then
      return jsonb_build_object('accepted', true, 'rejectionCode', null, 'revision', v_room.revision,
        'ordinal', v_existing.ordinal, 'commandId', p_command_id);
    end if;
    return jsonb_build_object('accepted', false, 'rejectionCode', 'command-conflict',
      'revision', v_room.revision, 'ordinal', v_existing.ordinal, 'commandId', p_command_id);
  end if;
  if p_expected_revision is distinct from v_room.revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision',
      'revision', v_room.revision, 'ordinal', v_room.command_count, 'commandId', p_command_id);
  end if;
  v_ordinal := v_room.command_count;
  insert into public.cap_rush_multiplayer_room_commands(
    room_id, command_id, ordinal, actor_participant_id, payload, accepted_at
  ) values(p_room_id, p_command_id, v_ordinal, v_member.participant_id, p_payload,
    coalesce(p_accepted_at::timestamptz, now()));
  v_revision := v_room.revision + 1;
  if p_payload->>'kind' in ('simulate-range', 'simulate-playoff-step') and v_member.participant_id <> 'p1' then raise exception 'not-host'; end if;
  v_state := case
    when p_state->>'_localSimulation' = 'true' then p_state
    when p_payload->>'kind' in ('accept-slot', 'ack-slot', 'choose-block-plan', 'ack-broadcast')
      then coalesce(v_room.state, '{}'::jsonb) || coalesce(p_state, '{}'::jsonb)
    else coalesce(p_state, v_room.state)
  end;
  if coalesce(p_state->>'_localSimulation', 'false') <> 'true' and p_payload->>'kind' in ('accept-slot', 'ack-slot', 'choose-block-plan', 'ack-broadcast')
    and jsonb_typeof(p_state->'season') = 'object'
    and not (p_state->'season' ? 'games') then
    v_state := jsonb_set(v_state, '{season}',
      coalesce(v_room.state->'season', '{}'::jsonb) || (p_state->'season') ||
      jsonb_build_object('games', coalesce(v_room.state->'season'->'games', '[]'::jsonb) ||
        case when p_payload->>'kind' = 'accept-slot' then coalesce(p_payload->'games', '[]'::jsonb) else '[]'::jsonb end));
  end if;
  update public.cap_rush_multiplayer_rooms
    set state = v_state,
        state_digest = coalesce(p_state_digest, state_digest),
        phase = coalesce(p_state->>'phase', phase),
        deadline = p_deadline,
        revision = v_revision,
        command_count = v_ordinal + 1,
        updated_at = now()
    where id = p_room_id;
  return jsonb_build_object('accepted', true, 'rejectionCode', null, 'revision', v_revision,
    'ordinal', v_ordinal, 'commandId', p_command_id);
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.cap_rush_multiplayer_rooms
    set phase = 'expired', code_active = false, updated_at = now()
    where expires_at <= now() and phase not in ('completed', 'integrity-failed', 'expired');
  update public.cap_rush_multiplayer_rooms
    set code_active = false
    where code_active and code_expires_at is not null and code_expires_at <= now();
  delete from public.cap_rush_multiplayer_join_attempts where created_at <= now() - interval '1 day';
  delete from public.cap_rush_multiplayer_rooms where expires_at <= now() - interval '24 hours';
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_initial_state(p_root_seed text) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'schemaVersion', 1,
    'phase', 'lobby',
    'rootSeed', p_root_seed,
    'franchises', null,
    'ready', jsonb_build_object('p1', false, 'p2', false),
    'lockConfirmations', jsonb_build_object('p1', null, 'p2', null),
    'recruitment', null,
    'locked', null,
    'season', null,
    'postseason', null,
    'completion', null,
    'report', null
  );
$$;



CREATE FUNCTION public.cap_rush_multiplayer_is_member(p_room_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.cap_rush_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid()
  );
$$;



CREATE FUNCTION public.cap_rush_multiplayer_room_complete(p_room_id uuid, p_result_digest text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.cap_rush_multiplayer_is_member(p_room_id) then raise exception 'membership'; end if;
  update public.cap_rush_multiplayer_rooms
    set phase = 'completed', result_digest = p_result_digest,
        confirmed_digest = p_result_digest, updated_at = now()
    where id = p_room_id;
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_create(p_variant text, p_settings jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
  v_code text;
  v_seed text;
begin
  if p_variant not in ('clash', 'roulette') then raise exception 'invalid-variant'; end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'invalid-settings'; end if;
  perform multiplayer_private.require_actor('P0001');
  v_code := multiplayer_private.allocate_code();
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.cap_rush_multiplayer_rooms(code, code_expires_at, variant, settings, root_seed, state, phase)
    values(v_code, now() + interval '15 minutes', p_variant, p_settings, v_seed,
      public.cap_rush_multiplayer_initial_state(v_seed), 'lobby')
    returning id into v_room_id;
  insert into public.cap_rush_multiplayer_room_members(room_id, uid, participant_id, display_name, online, last_seen_at)
    values(v_room_id, auth.uid(), 'p1', 'Host', true, now());
  return jsonb_build_object('roomId', v_room_id, 'code', v_code, 'rootSeed', v_seed);
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_fail(p_room_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.cap_rush_multiplayer_is_member(p_room_id) then raise exception 'membership'; end if;
  update public.cap_rush_multiplayer_rooms set phase = 'integrity-failed', updated_at = now()
    where id = p_room_id;
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_init(p_room_id uuid, p_state jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_room public.cap_rush_multiplayer_rooms%rowtype;
begin
  select * into v_room from public.cap_rush_multiplayer_rooms where id = p_room_id for update;
  if not found then raise exception 'invalid-room'; end if;
  if not public.cap_rush_multiplayer_is_member(p_room_id) then raise exception 'membership'; end if;
  if v_room.state is not null and v_room.command_count > 0 then raise exception 'already-started'; end if;
  update public.cap_rush_multiplayer_rooms
    set state = p_state, phase = coalesce(p_state->>'phase', phase), updated_at = now()
    where id = p_room_id;
  return public.cap_rush_multiplayer_room_json(p_room_id);
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_join(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_room public.cap_rush_multiplayer_rooms%rowtype;
begin
  perform multiplayer_private.require_actor('P0001');
  insert into public.cap_rush_multiplayer_join_attempts(uid, code) values(auth.uid(), p_code);
  select * into v_room from public.cap_rush_multiplayer_rooms
    where code = p_code and code_active and code_expires_at > now() for update;
  if not found then raise exception 'invalid-code'; end if;
  if exists(select 1 from public.cap_rush_multiplayer_room_members where room_id = v_room.id and participant_id = 'p2') then
    if not exists(select 1 from public.cap_rush_multiplayer_room_members where room_id = v_room.id and participant_id = 'p2' and uid = auth.uid()) then
      raise exception 'room-full';
    end if;
  else
    insert into public.cap_rush_multiplayer_room_members(room_id, uid, participant_id, display_name, online, last_seen_at)
      values(v_room.id, auth.uid(), 'p2', 'Guest', true, now());
    update public.cap_rush_multiplayer_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
  end if;
  return jsonb_build_object('roomId', v_room.id, 'participantId', 'p2', 'code', v_room.code);
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_json(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  r public.cap_rush_multiplayer_rooms%rowtype;
  v_state jsonb;
begin
  select * into r from public.cap_rush_multiplayer_rooms where id = p_room_id;
  if not found then return null; end if;
  v_state := case when r.settings->'versionLocks'->>'multiplayerVersion' is not null and r.settings->'versionLocks'->>'multiplayerVersion' <> 'cap-rush-multiplayer-v2' then null else r.state end;
  return jsonb_build_object(
    'roomId', r.id,
    'code', r.code,
    'codeActive', r.code_active,
    'settings', r.settings,
    'phase', r.phase,
    'revision', r.revision,
    'commandCount', r.command_count,
    'members', jsonb_build_array(
      jsonb_build_object(
        'participantId', 'p1',
        'displayName', coalesce((select m.display_name from public.cap_rush_multiplayer_room_members m
          where m.room_id = r.id and m.participant_id = 'p1'), 'Host'),
        'online', coalesce((select m.online from public.cap_rush_multiplayer_room_members m
          where m.room_id = r.id and m.participant_id = 'p1'), false),
        'ready', coalesce((v_state->'ready'->>'p1')::boolean, false),
        'lastSeenAt', to_char((select m.last_seen_at from public.cap_rush_multiplayer_room_members m
          where m.room_id = r.id and m.participant_id = 'p1') at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ),
      jsonb_build_object(
        'participantId', 'p2',
        'displayName', coalesce((select m.display_name from public.cap_rush_multiplayer_room_members m
          where m.room_id = r.id and m.participant_id = 'p2'), 'Guest'),
        'online', coalesce((select m.online from public.cap_rush_multiplayer_room_members m
          where m.room_id = r.id and m.participant_id = 'p2'), false),
        'ready', coalesce((v_state->'ready'->>'p2')::boolean, false),
        'lastSeenAt', to_char((select m.last_seen_at from public.cap_rush_multiplayer_room_members m
          where m.room_id = r.id and m.participant_id = 'p2') at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )
    ),
    'rootSeed', r.root_seed,
    'state', v_state,
    'stateDigest', r.state_digest,
    'deadline', r.deadline,
    'resultDigest', r.result_digest,
    'confirmedDigest', r.confirmed_digest,
    'successorRoomId', r.successor_room_id,
    'expiresAt', to_char(r.expires_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'createdAt', to_char(r.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_leave(p_room_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.cap_rush_multiplayer_room_members set online = false, last_seen_at = now()
    where room_id = p_room_id and uid = auth.uid();
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_preview(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid;
begin
  select id into v_id from public.cap_rush_multiplayer_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1;
  if v_id is null then raise exception 'invalid-code'; end if;
  return public.cap_rush_multiplayer_room_json(v_id);
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_remove_guest(p_room_id uuid, p_target text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_host uuid;
begin
  select uid into v_host from public.cap_rush_multiplayer_room_members
    where room_id = p_room_id and participant_id = 'p1';
  if v_host is null or v_host <> auth.uid() then raise exception 'authorization'; end if;
  delete from public.cap_rush_multiplayer_room_members
    where room_id = p_room_id and participant_id = p_target;
  update public.cap_rush_multiplayer_rooms set revision = revision + 1, updated_at = now()
    where id = p_room_id;
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_resume(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_room public.cap_rush_multiplayer_rooms%rowtype; v_member public.cap_rush_multiplayer_room_members%rowtype;
begin
  select * into v_room from public.cap_rush_multiplayer_rooms where id = p_room_id for update;
  if not found then raise exception 'invalid-room'; end if;
  select * into v_member from public.cap_rush_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid();
  if not found then raise exception 'membership'; end if;
  update public.cap_rush_multiplayer_room_members set online = true, last_seen_at = now()
    where room_id = p_room_id and participant_id = v_member.participant_id;
  if v_room.state is null then
    update public.cap_rush_multiplayer_rooms
      set state = public.cap_rush_multiplayer_initial_state(v_room.root_seed)
      where id = p_room_id;
  end if;
  return jsonb_build_object('roomId', v_room.id, 'participantId', v_member.participant_id, 'code', v_room.code);
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer DEFAULT '-1'::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.cap_rush_multiplayer_is_member(p_room_id) then raise exception 'membership'; end if;
  if not exists(select 1 from public.cap_rush_multiplayer_rooms where id = p_room_id) then
    raise exception 'invalid-room';
  end if;
  if exists(select 1 from public.cap_rush_multiplayer_rooms where id = p_room_id
    and settings->'versionLocks'->>'multiplayerVersion' is not null
    and settings->'versionLocks'->>'multiplayerVersion' <> 'cap-rush-multiplayer-v2') then
    return jsonb_build_object('room', public.cap_rush_multiplayer_room_json(p_room_id), 'members', '[]'::jsonb, 'commands', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'room', public.cap_rush_multiplayer_room_json(p_room_id),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'participant_id', m.participant_id,
        'display_name', m.display_name,
        'online', m.online,
        'ready', false,
        'last_seen_at', to_char(m.last_seen_at at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ) order by m.participant_id)
      from public.cap_rush_multiplayer_room_members m where m.room_id = p_room_id
    ), '[]'::jsonb),
    'commands', coalesce((
      select jsonb_agg(jsonb_build_object(
        'command_id', c.command_id,
        'ordinal', c.ordinal,
        'actor_participant_id', c.actor_participant_id,
        'accepted_at', to_char(c.accepted_at at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'payload', c.payload
      ) order by c.ordinal)
      from public.cap_rush_multiplayer_room_commands c
      where c.room_id = p_room_id and c.ordinal > p_after_ordinal
    ), '[]'::jsonb)
  );
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_verification_challenge(p_room_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_room public.cap_rush_multiplayer_rooms%rowtype; v_material text;
begin
  if not public.cap_rush_multiplayer_is_member(p_room_id) then raise exception 'membership'; end if;
  select * into v_room from public.cap_rush_multiplayer_rooms where id = p_room_id;
  select string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal)
    into v_material
    from public.cap_rush_multiplayer_room_commands c where c.room_id = p_room_id;
  return encode(extensions.digest(
    'cap-rush-multiplayer-challenge-v1|' || p_room_id::text || '|' || v_room.root_seed || '|' ||
    coalesce(v_material, ''), 'sha256'), 'hex');
end $$;



CREATE FUNCTION public.cap_rush_multiplayer_verification_submit(p_room_id uuid, p_participant text, p_receipt jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_uid uuid;
begin
  select uid into v_uid from public.cap_rush_multiplayer_room_members
    where room_id = p_room_id and participant_id = p_participant;
  if v_uid is null or v_uid <> auth.uid() then raise exception 'authorization'; end if;
  insert into public.cap_rush_multiplayer_verification_receipts(room_id, participant_id, receipt_id, receipt)
    values(p_room_id, p_participant, coalesce(p_receipt->>'receiptId', gen_random_uuid()::text), p_receipt)
    on conflict (room_id, participant_id) do update
      set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
end $$;



CREATE FUNCTION public.draft_duel_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_member public.draft_duel_room_members%rowtype;
  v_existing public.draft_duel_room_commands%rowtype;
  v_ordinal integer;
  v_kind text;
  v_count integer;
  v_pick_ordinal integer;
  v_next integer;
  v_first text;
  v_picker text;
  v_claimed jsonb;
  v_commitment public.draft_duel_deadline_commitments%rowtype;
  v_game integer;
  v_home text;
  v_away text;
  v_winner text;
  v_series jsonb;
  v_p1 integer;
  v_p2 integer;
  v_code text;
  v_tries integer := 0;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'payload-too-large');
  end if;
  if p_command_id is null or octet_length(p_command_id) < 1 or octet_length(p_command_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  v_kind := p_payload->>'kind';
  if v_kind is null or v_kind not in (
    'ready', 'settings', 'start', 'pick', 'reposition', 'timeout-autopick', 'ready-next-game',
    'broadcast-start', 'propose-result', 'confirm-result', 'rematch-request',
    'rematch-confirm', 'leave', 'remove-guest') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  case v_kind
    when 'ready' then
      if jsonb_typeof(p_payload->'ready') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'settings' then
      if (p_payload->>'fairness' is distinct from 'fair' and p_payload->>'fairness' is distinct from 'unfair')
        or (p_payload->>'presentation' is distinct from 'ratings' and p_payload->>'presentation' is distinct from 'ball-knowledge') then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'pick' then
      if p_payload->>'pickOrdinal' is null
        or (p_payload->>'pickOrdinal') !~ '^[0-9]{1,2}$'
        or (p_payload->>'pickOrdinal')::integer not between 0 and 9
        or p_payload->>'playerId' is null
        or (p_payload->>'playerId') !~ '^[a-z0-9][a-z0-9._:-]*$'
        or p_payload->>'playerVersionId' is null
        or (p_payload->>'playerVersionId') !~ '^pv-[0-9a-f]{32}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'reposition' then
      if p_payload->>'playerId' is null
        or (p_payload->>'playerId') !~ '^[a-z0-9][a-z0-9._:-]*$'
        or p_payload->>'playerVersionId' is null
        or (p_payload->>'playerVersionId') !~ '^pv-[0-9a-f]{32}$'
        or p_payload->>'slotIndex' is null
        or (p_payload->>'slotIndex') !~ '^[0-9]$'
        or (p_payload->>'slotIndex')::integer not between 0 and 4 then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'timeout-autopick' then
      if p_payload->>'pickOrdinal' is null
        or (p_payload->>'pickOrdinal') !~ '^[0-9]{1,2}$'
        or (p_payload->>'pickOrdinal')::integer not between 0 and 9
        or p_payload->>'playerId' is null
        or (p_payload->>'playerId') !~ '^[a-z0-9][a-z0-9._:-]*$'
        or p_payload->>'playerVersionId' is null
        or (p_payload->>'playerVersionId') !~ '^pv-[0-9a-f]{32}$'
        or p_payload->>'seedPath' is null
        or octet_length(p_payload->>'seedPath') > 256 then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'ready-next-game' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or jsonb_typeof(p_payload->'ready') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'broadcast-start' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7 then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
      if jsonb_exists(p_payload, 'auto') and jsonb_typeof(p_payload->'auto') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'propose-result' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or (p_payload->>'winner' is distinct from 'p1' and p_payload->>'winner' is distinct from 'p2')
        or p_payload->>'resultDigest' is null or (p_payload->>'resultDigest') !~ '^[0-9a-f]{64}$'
        or p_payload->>'tapeDigest' is null or (p_payload->>'tapeDigest') !~ '^[0-9a-f]{64}$'
        or p_payload->>'inputDigest' is null or (p_payload->>'inputDigest') !~ '^[0-9a-f]{64}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'confirm-result' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or p_payload->>'resultDigest' is null or (p_payload->>'resultDigest') !~ '^[0-9a-f]{64}$'
        or jsonb_typeof(p_payload->'verified') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'remove-guest' then
      if p_payload->>'targetParticipantId' is distinct from 'p2' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    else
      null;
  end case;
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  select * into v_existing from public.draft_duel_room_commands
    where room_id = p_room_id and command_id = p_command_id limit 1;
  if found then
    if v_existing.actor_participant_id is distinct from v_member.participant_id then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    if v_existing.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'duplicate-command', 'revision', v_room.revision);
    end if;
    return jsonb_build_object('accepted', true, 'ordinal', v_existing.ordinal, 'revision', v_room.revision);
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision', 'revision', v_room.revision);
  end if;
  if v_kind = 'ready' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    update public.draft_duel_room_members
      set ready = (p_payload->>'ready')::boolean, last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
  elsif v_kind = 'settings' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> 'p1' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    update public.draft_duel_rooms
      set fairness = p_payload->>'fairness', presentation = p_payload->>'presentation'
      where id = p_room_id;
    update public.draft_duel_room_members set ready = false where room_id = p_room_id;
  elsif v_kind = 'start' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> 'p1' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    select count(*) into v_count from public.draft_duel_room_members where room_id = p_room_id;
    if v_count < 2 or exists (
      select 1 from public.draft_duel_room_members
      where room_id = p_room_id and online = false
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'not-ready', 'revision', v_room.revision);
    end if;
    v_first := public.draft_duel_first_picker(v_room.root_seed);
    update public.draft_duel_rooms
      set phase = 'drafting',
          draft_state = jsonb_build_object(
            'pick_ordinal', 0,
            'first_picker', v_first,
            'claimed_players', '[]'::jsonb),
          series = jsonb_build_object(
            'homeWinner', public.draft_duel_home_winner(v_room.root_seed),
            'games', '[]'::jsonb,
            'p1Wins', 0,
            'p2Wins', 0,
            'currentGameNumber', 1,
            'champion', null),
          deadline_at = now() + interval '60 seconds',
          deadline_cursor = 't0',
          deadline_participant = v_first,
          deadline_pick_ordinal = 0,
          deadline_fallback = null
      where id = p_room_id;
    update public.draft_duel_room_members set next_game_ready = 0, locked = false where room_id = p_room_id;
  elsif v_kind = 'pick' then
    if v_room.phase <> 'drafting' or v_room.draft_state->>'first_picker' is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_first := v_room.draft_state->>'first_picker';
    v_pick_ordinal := (p_payload->>'pickOrdinal')::integer;
    v_picker := case
      when v_pick_ordinal % 2 = 0 then v_first
      when v_first = 'p1' then 'p2'
      else 'p1'
    end;
    if v_member.participant_id <> v_picker
      or v_pick_ordinal <> coalesce((v_room.draft_state->>'pick_ordinal')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb)) e
      where e = p_payload->>'playerId'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'claim-taken', 'revision', v_room.revision);
    end if;
    v_claimed := coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb) || to_jsonb(p_payload->>'playerId');
    v_next := v_pick_ordinal + 1;
    if v_next >= 10 then
      update public.draft_duel_rooms
        set phase = 'lineup-showdown',
            draft_state = jsonb_build_object('pick_ordinal', v_next, 'first_picker', v_first, 'claimed_players', v_claimed),
            deadline_at = null,
            deadline_cursor = null,
            deadline_participant = null,
            deadline_pick_ordinal = null,
            deadline_fallback = null
        where id = p_room_id;
    else
      update public.draft_duel_rooms
        set draft_state = jsonb_build_object('pick_ordinal', v_next, 'first_picker', v_first, 'claimed_players', v_claimed),
            deadline_at = now() + interval '60 seconds',
            deadline_cursor = 't' || v_next::text,
            deadline_participant = case when v_next % 2 = 0 then v_first when v_first = 'p1' then 'p2' else 'p1' end,
            deadline_pick_ordinal = v_next,
            deadline_fallback = null
        where id = p_room_id;
    end if;
  elsif v_kind = 'reposition' then
    if v_room.phase <> 'drafting' or v_room.draft_state is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if v_room.versions->>'multiplayerVersion' <> 'draft-duel-multiplayer-v2' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    if not exists (
      select 1 from public.draft_duel_room_commands prior
      where prior.room_id = p_room_id
        and prior.actor_participant_id = v_member.participant_id
        and prior.payload->>'kind' in ('pick', 'timeout-autopick')
        and prior.payload->>'playerId' = p_payload->>'playerId'
        and prior.payload->>'playerVersionId' = p_payload->>'playerVersionId'
    ) or not exists (
      select 1
      from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb)) e
      where e = p_payload->>'playerId'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
  elsif v_kind = 'timeout-autopick' then
    if v_room.phase <> 'drafting' or v_room.draft_state->>'first_picker' is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_first := v_room.draft_state->>'first_picker';
    v_pick_ordinal := (p_payload->>'pickOrdinal')::integer;
    v_picker := case
      when v_pick_ordinal % 2 = 0 then v_first
      when v_first = 'p1' then 'p2'
      else 'p1'
    end;
    if v_room.deadline_at is null or v_room.deadline_at > now() then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if v_room.deadline_cursor is null or v_room.deadline_participant is null
      or v_room.deadline_pick_ordinal is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> v_room.deadline_participant
      or v_member.participant_id <> v_picker
      or v_pick_ordinal <> v_room.deadline_pick_ordinal
      or v_pick_ordinal <> coalesce((v_room.draft_state->>'pick_ordinal')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if v_room.deadline_fallback is null or p_payload is distinct from v_room.deadline_fallback then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    select * into v_commitment from public.draft_duel_deadline_commitments
      where room_id = p_room_id
        and cursor = v_room.deadline_cursor
        and participant_id = v_room.deadline_participant
        and pick_ordinal = v_room.deadline_pick_ordinal;
    if not found or v_commitment.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    if p_command_id is distinct from
      ('timeout-' || v_room.deadline_cursor || '-' || v_room.deadline_pick_ordinal::text) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb)) e
      where e = p_payload->>'playerId'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'claim-taken', 'revision', v_room.revision);
    end if;
    v_claimed := coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb) || to_jsonb(p_payload->>'playerId');
    v_next := v_pick_ordinal + 1;
    if v_next >= 10 then
      update public.draft_duel_rooms
        set phase = 'lineup-showdown',
            draft_state = jsonb_build_object('pick_ordinal', v_next, 'first_picker', v_first, 'claimed_players', v_claimed),
            deadline_at = null,
            deadline_cursor = null,
            deadline_participant = null,
            deadline_pick_ordinal = null,
            deadline_fallback = null
        where id = p_room_id;
    else
      update public.draft_duel_rooms
        set draft_state = jsonb_build_object('pick_ordinal', v_next, 'first_picker', v_first, 'claimed_players', v_claimed),
            deadline_at = now() + interval '60 seconds',
            deadline_cursor = 't' || v_next::text,
            deadline_participant = case when v_next % 2 = 0 then v_first when v_first = 'p1' then 'p2' else 'p1' end,
            deadline_pick_ordinal = v_next,
            deadline_fallback = null
        where id = p_room_id;
    end if;
  elsif v_kind = 'ready-next-game' then
    if v_room.phase not in ('lineup-showdown', 'preparing-game', 'game-results') or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    update public.draft_duel_room_members
      set next_game_ready = case when (p_payload->>'ready')::boolean then v_game else 0 end,
          last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
    if (p_payload->>'ready')::boolean and v_room.phase <> 'preparing-game' then
      update public.draft_duel_rooms set phase = 'preparing-game' where id = p_room_id;
    end if;
  elsif v_kind = 'broadcast-start' then
    if v_room.phase <> 'preparing-game' or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    select count(*) into v_count from public.draft_duel_room_members
      where room_id = p_room_id and next_game_ready = v_game;
    if v_count < 2 then
      if coalesce((p_payload->>'auto')::boolean, false) is not true
        or v_room.updated_at > now() - interval '60 seconds' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'not-ready', 'revision', v_room.revision);
      end if;
      update public.draft_duel_room_members set next_game_ready = v_game where room_id = p_room_id;
    end if;
    update public.draft_duel_rooms
      set phase = 'broadcasting',
          broadcast = jsonb_build_object(
            'gameNumber', v_game,
            'startedAtIso', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'durationMs', 8000)
      where id = p_room_id;
    update public.draft_duel_room_members set next_game_ready = 0 where room_id = p_room_id;
  elsif v_kind = 'propose-result' then
    if v_room.phase not in ('broadcasting', 'game-results') or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    v_home := case
      when v_game in (1, 2, 5, 7) then v_room.series->>'homeWinner'
      when v_room.series->>'homeWinner' = 'p1' then 'p2'
      else 'p1'
    end;
    v_away := case when v_home = 'p1' then 'p2' else 'p1' end;
    if p_payload->>'winner' is distinct from v_home and p_payload->>'winner' is distinct from v_away then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    update public.draft_duel_rooms
      set phase = case when phase = 'broadcasting' then 'game-results' else phase end,
          result_digest = p_payload->>'resultDigest',
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              array['proposals'],
              coalesce(game_state->'proposals', '{}'::jsonb),
              true),
            array['proposals', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'resultDigest', p_payload->>'resultDigest',
              'tapeDigest', p_payload->>'tapeDigest',
              'inputDigest', p_payload->>'inputDigest',
              'winner', p_payload->>'winner'),
            true)
      where id = p_room_id;
  elsif v_kind = 'confirm-result' then
    if v_room.phase not in ('broadcasting', 'game-results') or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if not exists (
      select 1 from public.draft_duel_room_commands c
      where c.room_id = p_room_id
        and c.payload->>'kind' = 'propose-result'
        and (c.payload->>'gameNumber')::integer = v_game
        and c.payload->>'resultDigest' = p_payload->>'resultDigest'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    update public.draft_duel_rooms
      set phase = case when phase = 'broadcasting' then 'game-results' else phase end,
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              array['confirmations'],
              coalesce(game_state->'confirmations', '{}'::jsonb),
              true),
            array['confirmations', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'resultDigest', p_payload->>'resultDigest',
              'verified', (p_payload->>'verified')::boolean),
            true)
      where id = p_room_id;
    select * into v_room from public.draft_duel_rooms where id = p_room_id;
    if v_room.game_state->'confirmations'->'p1'->>'gameNumber' = v_game::text
      and v_room.game_state->'confirmations'->'p2'->>'gameNumber' = v_game::text
      and v_room.game_state->'confirmations'->'p1'->>'resultDigest' = v_room.game_state->'confirmations'->'p2'->>'resultDigest'
      and v_room.game_state->'confirmations'->'p1'->>'verified' = 'true'
      and v_room.game_state->'confirmations'->'p2'->>'verified' = 'true' then
      v_winner := coalesce(
        v_room.game_state->'proposals'->'p1'->>'winner',
        v_room.game_state->'proposals'->'p2'->>'winner');
      v_series := v_room.series;
      if v_winner is not null then
        v_home := case
          when v_game in (1, 2, 5, 7) then v_series->>'homeWinner'
          when v_series->>'homeWinner' = 'p1' then 'p2'
          else 'p1'
        end;
        v_away := case when v_home = 'p1' then 'p2' else 'p1' end;
        v_p1 := coalesce((v_series->>'p1Wins')::integer, 0) + case when v_winner = 'p1' then 1 else 0 end;
        v_p2 := coalesce((v_series->>'p2Wins')::integer, 0) + case when v_winner = 'p2' then 1 else 0 end;
        v_series := jsonb_build_object(
          'homeWinner', v_series->>'homeWinner',
          'games', coalesce(v_series->'games', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
            'gameNumber', v_game,
            'homeParticipantId', v_home,
            'awayParticipantId', v_away,
            'winner', v_winner)),
          'p1Wins', v_p1,
          'p2Wins', v_p2,
          'currentGameNumber', case when v_p1 >= 4 or v_p2 >= 4 then null else v_game + 1 end,
          'champion', case when v_p1 >= 4 then 'p1' when v_p2 >= 4 then 'p2' else null end);
      else
        v_series := jsonb_build_object(
          'homeWinner', v_series->>'homeWinner',
          'games', coalesce(v_series->'games', '[]'::jsonb),
          'p1Wins', coalesce((v_series->>'p1Wins')::integer, 0),
          'p2Wins', coalesce((v_series->>'p2Wins')::integer, 0),
          'currentGameNumber', case when v_game >= 7 then null else v_game + 1 end,
          'champion', null);
      end if;
      if v_series->>'champion' is not null then
        update public.draft_duel_rooms
          set series = v_series,
              phase = 'championship',
              broadcast = null,
              game_state = '{}'::jsonb,
              result_digest = p_payload->>'resultDigest',
              confirmed_digest = p_payload->>'resultDigest',
              code = null,
              code_active = false,
              code_expires_at = null
          where id = p_room_id;
      else
        update public.draft_duel_rooms
          set series = v_series,
              phase = 'preparing-game',
              broadcast = null,
              game_state = '{}'::jsonb,
              confirmed_digest = p_payload->>'resultDigest'
          where id = p_room_id;
      end if;
    end if;
  elsif v_kind = 'rematch-request' then
    if v_room.phase <> 'championship' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
  elsif v_kind = 'rematch-confirm' then
    if v_room.phase <> 'championship' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if not exists (
      select 1 from public.draft_duel_room_commands c
      where c.room_id = p_room_id
        and c.payload->>'kind' = 'rematch-request'
        and c.actor_participant_id <> v_member.participant_id
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'not-ready', 'revision', v_room.revision);
    end if;
  elsif v_kind = 'leave' then
    update public.draft_duel_room_members set online = false, last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
  elsif v_kind = 'remove-guest' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> 'p1' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    delete from public.draft_duel_room_members where room_id = p_room_id and participant_id = 'p2';
    loop
      v_code := public.draft_duel_random_code();
      begin
        update public.draft_duel_rooms
          set code = v_code, code_active = true, code_expires_at = now() + interval '15 minutes'
          where id = p_room_id;
        exit;
      exception when unique_violation then
        v_tries := v_tries + 1;
        if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
      end;
    end loop;
  end if;
  v_ordinal := v_room.command_count;
  begin
    insert into public.draft_duel_room_commands (room_id, command_id, ordinal, actor_participant_id, payload)
      values (p_room_id, p_command_id, v_ordinal, v_member.participant_id, p_payload);
  exception when unique_violation then
    select * into v_existing from public.draft_duel_room_commands
      where room_id = p_room_id and command_id = p_command_id limit 1;
    if v_existing.actor_participant_id is distinct from v_member.participant_id then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    if v_existing.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'duplicate-command', 'revision', v_room.revision);
    end if;
    return jsonb_build_object('accepted', true, 'ordinal', v_existing.ordinal, 'revision', v_room.revision);
  end;
  update public.draft_duel_rooms
    set command_count = command_count + 1, revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'roomId', p_room_id,
    'commandId', p_command_id,
    'accepted', true,
    'rejectionCode', null,
    'ordinal', v_ordinal,
    'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.draft_duel_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_member public.draft_duel_room_members%rowtype;
  v_pick_ordinal integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if p_cursor is null or octet_length(p_cursor) < 1 or octet_length(p_cursor) > 128 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'payload-too-large');
  end if;
  if p_payload->>'kind' is distinct from 'timeout-autopick'
    or p_payload->>'playerId' is null
    or (p_payload->>'playerId') !~ '^[a-z0-9][a-z0-9._:-]*$'
    or p_payload->>'playerVersionId' is null
    or (p_payload->>'playerVersionId') !~ '^pv-[0-9a-f]{32}$'
    or p_payload->>'seedPath' is null
    or (p_payload->>'pickOrdinal' is null or (p_payload->>'pickOrdinal') !~ '^[0-9]{1,2}$') then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  v_pick_ordinal := (p_payload->>'pickOrdinal')::integer;
  if v_pick_ordinal not between 0 and 9 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.phase <> 'drafting' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_participant is null or v_member.participant_id <> v_room.deadline_participant then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_cursor is null or p_cursor is distinct from v_room.deadline_cursor then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_pick_ordinal is null or v_pick_ordinal <> v_room.deadline_pick_ordinal then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'stale-revision',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  insert into public.draft_duel_deadline_commitments
    (room_id, cursor, participant_id, pick_ordinal, payload)
    values (p_room_id, v_room.deadline_cursor, v_member.participant_id, v_room.deadline_pick_ordinal, p_payload)
    on conflict (room_id, cursor, participant_id)
    do update set pick_ordinal = excluded.pick_ordinal, payload = excluded.payload, updated_at = now();
  update public.draft_duel_rooms
    set deadline_fallback = p_payload, revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'roomId', p_room_id,
    'stored', true,
    'accepted', true,
    'rejectionCode', null,
    'cursor', v_room.deadline_cursor,
    'participantId', v_member.participant_id,
    'pickOrdinal', v_room.deadline_pick_ordinal,
    'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.draft_duel_complete(p_room_id uuid, p_receipt_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_receipt jsonb;
  v_result_digest text;
  v_seats integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('completed', false, 'phase', v_room.phase);
  end if;
  if v_room.phase <> 'championship' then
    return jsonb_build_object('completed', false, 'rejectionCode', 'phase', 'phase', v_room.phase);
  end if;
  if p_receipt_id is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  select r.receipt into v_receipt
    from public.draft_duel_verification_receipts r
    where r.room_id = p_room_id and r.receipt_id = p_receipt_id
    limit 1;
  if not found then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  if (v_receipt->>'challenge') is distinct from public.draft_duel_verification_challenge(p_room_id) then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  v_result_digest := v_receipt->>'resultDigest';
  if v_result_digest is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  select count(distinct r.participant_id) into v_seats
    from public.draft_duel_verification_receipts r
    where r.room_id = p_room_id and r.receipt->>'resultDigest' = v_result_digest;
  if v_seats < 2 then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  update public.draft_duel_rooms
    set confirmed_digest = v_result_digest, updated_at = now()
    where id = p_room_id;
  update public.draft_duel_room_members set locked = true where room_id = p_room_id;
  return jsonb_build_object(
    'completed', true, 'phase', 'championship',
    'resultDigest', v_result_digest, 'receiptId', p_receipt_id);
end;
$$;



CREATE FUNCTION public.draft_duel_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
begin
  for v_room_id in
    select r.id
    from public.draft_duel_rooms r
    where r.phase = 'drafting'
      and r.deadline_at is not null
      and r.deadline_at <= now()
      and exists (
        select 1
        from public.draft_duel_deadline_commitments c
        where c.room_id = r.id
          and c.cursor = r.deadline_cursor
          and c.participant_id = r.deadline_participant
          and c.pick_ordinal = r.deadline_pick_ordinal
      )
  loop
    perform public.draft_duel_timeout_apply(v_room_id);
  end loop;
  delete from public.draft_duel_join_attempts where created_at < now() - interval '24 hours';
  update public.draft_duel_rooms set code = null, code_active = false, code_expires_at = null
    where code_active and code_expires_at is not null and code_expires_at < now();
  update public.draft_duel_rooms set phase = 'expired', updated_at = now()
    where phase not in ('championship', 'expired') and expires_at < now();
  delete from public.draft_duel_rooms where expires_at < now() - interval '24 hours';
end;
$$;



CREATE FUNCTION public.draft_duel_fail(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_receipt_digests integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('failed', v_room.phase = 'integrity-failed', 'phase', v_room.phase);
  end if;
  select count(distinct r.receipt->>'receiptDigest') into v_receipt_digests
    from public.draft_duel_verification_receipts r
    where r.room_id = p_room_id and r.receipt->>'receiptDigest' is not null;
  if v_receipt_digests >= 2 then
    update public.draft_duel_rooms
      set phase = 'integrity-failed', code_active = false, code = null,
          code_expires_at = null, updated_at = now()
      where id = p_room_id;
    return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
  end if;
  if not exists (
    select 1
    from public.draft_duel_room_commands p1
    join public.draft_duel_room_commands p2
      on p2.room_id = p1.room_id
      and p2.payload->>'kind' = 'propose-result'
      and p2.payload->>'gameNumber' = p1.payload->>'gameNumber'
      and p2.payload->>'resultDigest' <> p1.payload->>'resultDigest'
      and p2.actor_participant_id <> p1.actor_participant_id
    where p1.room_id = p_room_id
      and p1.payload->>'kind' = 'propose-result'
      and p1.payload->>'resultDigest' is not null
      and exists (select 1 from public.draft_duel_room_members m1
        where m1.room_id = p_room_id and m1.participant_id = p1.actor_participant_id)
      and exists (select 1 from public.draft_duel_room_members m2
        where m2.room_id = p_room_id and m2.participant_id = p2.actor_participant_id)
  ) then
    return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  if not exists (
    select 1 from public.draft_duel_room_commands c
    where c.room_id = p_room_id and c.payload->>'kind' = 'confirm-result'
      and c.payload->>'verified' = 'false'
      and exists (select 1 from public.draft_duel_room_members m
        where m.room_id = p_room_id and m.participant_id = c.actor_participant_id)
  ) then
    return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  update public.draft_duel_rooms
    set phase = 'integrity-failed', code_active = false, code = null,
        code_expires_at = null, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
end;
$$;



CREATE FUNCTION public.draft_duel_first_picker(p_root_seed text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case
    when (('x' || substr(p_root_seed, 1, 2))::bit(8)::integer) % 2 = 0 then 'p1'
    else 'p2'
  end;
$$;



CREATE FUNCTION public.draft_duel_home_winner(p_root_seed text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case
    when (('x' || substr(p_root_seed, 3, 2))::bit(8)::integer) % 2 = 0 then 'p1'
    else 'p2'
  end;
$$;



CREATE FUNCTION public.draft_duel_is_member(p_room_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.draft_duel_room_members m
    where m.room_id = p_room_id and m.uid = auth.uid()
  );
$$;



CREATE FUNCTION public.draft_duel_leave(p_room_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_updated integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  update public.draft_duel_room_members set online = false, last_seen_at = now()
    where room_id = p_room_id and uid = auth.uid();
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  update public.draft_duel_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
end;
$$;



CREATE FUNCTION public.draft_duel_random_code() RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.fixed_five_random_code();
$$;



CREATE FUNCTION public.draft_duel_rematch(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_caller_seat text;
  v_new_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
  v_existing_code text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
  select participant_id into v_caller_seat from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase <> 'championship' then
    raise exception 'phase' using errcode = 'P0001';
  end if;
  if v_room.successor_room_id is not null then
    select code into v_existing_code from public.draft_duel_rooms
      where id = v_room.successor_room_id limit 1;
    if found then
      return jsonb_build_object('room_id', v_room.successor_room_id, 'code', v_existing_code);
    end if;
  end if;
  select count(*) into v_recent from public.draft_duel_rooms
    where created_at > now() - interval '1 minute'
    and id in (select room_id from public.draft_duel_room_members where uid = auth.uid());
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  if not public.draft_duel_versions_valid(v_room.versions) then
    raise exception 'invalid versions' using errcode = '22023';
  end if;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  loop
    v_code := public.draft_duel_random_code();
    begin
      insert into public.draft_duel_rooms (fairness, presentation, versions, root_seed, code, code_active, code_expires_at, phase)
        values (v_room.fairness, v_room.presentation, v_room.versions, v_seed, v_code, true, now() + interval '15 minutes', 'lobby')
        returning id into v_new_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  insert into public.draft_duel_room_members (room_id, uid, participant_id)
    values (v_new_id, auth.uid(), v_caller_seat)
    on conflict (room_id, participant_id) do nothing;
  update public.draft_duel_rooms set successor_room_id = v_new_id, updated_at = now() where id = p_room_id;
  return jsonb_build_object('room_id', v_new_id, 'code', v_code);
end;
$$;



CREATE FUNCTION public.draft_duel_room_create(p_fairness text, p_presentation text, p_versions jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
begin
  if p_fairness not in ('fair', 'unfair') then
    raise exception 'invalid fairness' using errcode = '22023';
  end if;
  if p_presentation not in ('ratings', 'ball-knowledge') then
    raise exception 'invalid presentation' using errcode = '22023';
  end if;
  if not public.draft_duel_versions_valid(p_versions) then
    raise exception 'invalid versions' using errcode = '22023';
  end if;
  perform multiplayer_private.require_actor();
  perform multiplayer_private.record_attempt('draft-duel', 'create', 60, false);
  select count(*) into v_recent from public.draft_duel_rooms
    where created_at > now() - interval '1 minute'
    and id in (select room_id from public.draft_duel_room_members where uid = auth.uid());
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  loop
    v_code := public.draft_duel_random_code();
    begin
      insert into public.draft_duel_rooms (fairness, presentation, versions, root_seed, code, code_active, code_expires_at, phase)
        values (p_fairness, p_presentation, p_versions, v_seed, v_code, true, now() + interval '15 minutes', 'lobby')
        returning id into v_room_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  insert into public.draft_duel_room_members (room_id, uid, participant_id)
    values (v_room_id, auth.uid(), 'p1');
  return jsonb_build_object('room_id', v_room_id, 'code', v_code);
end;
$$;



CREATE FUNCTION public.draft_duel_room_join(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_count integer;
  v_seat text;
  v_inserted integer;
begin
  perform multiplayer_private.validate_code(p_code);
  perform multiplayer_private.require_actor();
  select * into v_room from public.draft_duel_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1 for update;
  if not found then
    raise exception 'invalid-code' using errcode = 'P0001';
  end if;
  if v_room.phase = 'expired' then
    raise exception 'code-expired' using errcode = 'P0001';
  end if;
  select participant_id into v_seat from public.draft_duel_room_members
    where room_id = v_room.id and uid = auth.uid() limit 1;
  if found then
    update public.draft_duel_room_members set online = true, last_seen_at = now()
      where room_id = v_room.id and uid = auth.uid();
    update public.draft_duel_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
    return jsonb_build_object('room_id', v_room.id, 'participant_id', v_seat);
  end if;
  select count(*) into v_count from public.draft_duel_room_members where room_id = v_room.id;
  if v_count >= 2 then
    raise exception 'room-full' using errcode = 'P0001';
  end if;
  insert into public.draft_duel_room_members (room_id, uid, participant_id)
    values (v_room.id, auth.uid(), 'p2')
    on conflict (room_id, participant_id) do nothing;
  get diagnostics v_inserted = row_count;
  select participant_id into v_seat from public.draft_duel_room_members
    where room_id = v_room.id and uid = auth.uid() limit 1;
  if not found or v_seat <> 'p2' then
    raise exception 'room-full' using errcode = 'P0001';
  end if;
  if v_inserted > 0 then
    update public.draft_duel_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
  end if;
  insert into public.draft_duel_join_attempts (uid, code) values (auth.uid(), p_code);
  return jsonb_build_object('room_id', v_room.id, 'participant_id', 'p2');
end;
$$;



CREATE FUNCTION public.draft_duel_room_preview(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
begin
  perform multiplayer_private.validate_code(p_code);
  perform multiplayer_private.require_actor();
  perform multiplayer_private.record_attempt('draft-duel', p_code, 60, false);
  select * into v_room from public.draft_duel_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1;
  if not found then
    raise exception 'invalid-code' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'room_id', v_room.id,
    'fairness', v_room.fairness,
    'presentation', v_room.presentation,
    'phase', v_room.phase,
    'revision', v_room.revision,
    'versions', v_room.versions,
    'expires_at', v_room.expires_at,
    'created_at', v_room.created_at);
end;
$$;



CREATE FUNCTION public.draft_duel_timeout_apply(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_commitment public.draft_duel_deadline_commitments%rowtype;
  v_command_id text;
  v_ordinal integer;
  v_pick_ordinal integer;
  v_next integer;
  v_first text;
  v_claimed jsonb;
begin
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'authorization');
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.phase <> 'drafting' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_at is null or v_room.deadline_at > now() then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'not-due',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_cursor is null or v_room.deadline_participant is null
    or v_room.deadline_pick_ordinal is null then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'no-commitment',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  select * into v_commitment from public.draft_duel_deadline_commitments
    where room_id = p_room_id
      and cursor = v_room.deadline_cursor
      and participant_id = v_room.deadline_participant
      and pick_ordinal = v_room.deadline_pick_ordinal;
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'no-commitment',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  v_command_id := 'timeout-' || v_room.deadline_cursor || '-' || v_room.deadline_pick_ordinal::text;
  select ordinal into v_ordinal from public.draft_duel_room_commands
    where room_id = p_room_id and command_id = v_command_id limit 1;
  if found then
    return jsonb_build_object(
      'roomId', p_room_id, 'accepted', true, 'rejectionCode', null,
      'commandId', v_command_id, 'ordinal', v_ordinal, 'revision', v_room.revision,
      'cursor', v_room.deadline_cursor, 'participantId', v_room.deadline_participant,
      'pickOrdinal', v_room.deadline_pick_ordinal);
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb)) e
    where e = v_commitment.payload->>'playerId'
  ) then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'claim-taken',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  v_first := coalesce(v_room.draft_state->>'first_picker', 'p1');
  v_pick_ordinal := v_room.deadline_pick_ordinal;
  v_claimed := coalesce(v_room.draft_state->'claimed_players', '[]'::jsonb) || to_jsonb(v_commitment.payload->>'playerId');
  v_next := v_pick_ordinal + 1;
  v_ordinal := v_room.command_count;
  insert into public.draft_duel_room_commands (room_id, command_id, ordinal, actor_participant_id, payload)
    values (p_room_id, v_command_id, v_ordinal, v_room.deadline_participant, v_commitment.payload);
  if v_next >= 10 then
    update public.draft_duel_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          phase = 'lineup-showdown',
          draft_state = jsonb_build_object('pick_ordinal', v_next, 'first_picker', v_first, 'claimed_players', v_claimed),
          deadline_at = null,
          deadline_cursor = null,
          deadline_participant = null,
          deadline_pick_ordinal = null,
          deadline_fallback = null
      where id = p_room_id;
  else
    update public.draft_duel_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          draft_state = jsonb_build_object('pick_ordinal', v_next, 'first_picker', v_first, 'claimed_players', v_claimed),
          deadline_at = now() + interval '60 seconds',
          deadline_cursor = 't' || v_next::text,
          deadline_participant = case when v_next % 2 = 0 then v_first when v_first = 'p1' then 'p2' else 'p1' end,
          deadline_pick_ordinal = v_next,
          deadline_fallback = null
      where id = p_room_id;
  end if;
  return jsonb_build_object(
    'roomId', p_room_id, 'accepted', true, 'rejectionCode', null,
    'commandId', v_command_id, 'ordinal', v_ordinal, 'revision', v_room.revision + 1,
    'cursor', v_room.deadline_cursor, 'participantId', v_room.deadline_participant,
    'pickOrdinal', v_room.deadline_pick_ordinal);
end;
$$;



CREATE FUNCTION public.draft_duel_timeout_resolve(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  return public.draft_duel_timeout_apply(p_room_id);
end;
$$;



CREATE FUNCTION public.draft_duel_verification_challenge(p_room_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_log text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.draft_duel_rooms where id = p_room_id;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  select coalesce(
    string_agg(
      c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text,
      E'\n' order by c.ordinal
    ), '')
    into v_log
    from public.draft_duel_room_commands c
    where c.room_id = p_room_id;
  return encode(
    extensions.digest(
      'draft-duel-challenge-v1|' || p_room_id::text || '|' || v_room.root_seed || '|'
        || v_room.versions::text || '|' || v_log,
      'sha256'
    ),
    'hex'
  );
end;
$$;



CREATE FUNCTION public.draft_duel_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.draft_duel_rooms%rowtype;
  v_member public.draft_duel_room_members%rowtype;
  v_command_ids jsonb;
  v_result_digest text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.draft_duel_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.draft_duel_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if p_receipt_id is null or octet_length(p_receipt_id) < 1 or octet_length(p_receipt_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if p_receipt is null or jsonb_typeof(p_receipt) is distinct from 'object' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'revision', v_room.revision);
  end if;
  if v_room.phase <> 'championship' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'schemaVersion') is distinct from '1'
    or (p_receipt->>'roomId') is distinct from p_room_id::text
    or (p_receipt->>'rootSeed') is distinct from v_room.root_seed then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if p_receipt->'versions' is distinct from v_room.versions then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'challenge') is distinct from public.draft_duel_verification_challenge(p_room_id) then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if p_receipt->'participantIds' is distinct from '["p1", "p2"]'::jsonb then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  select coalesce(jsonb_agg(c.command_id order by c.ordinal), '[]'::jsonb)
    into v_command_ids
    from public.draft_duel_room_commands c
    where c.room_id = p_room_id;
  if p_receipt->'commandIds' is distinct from v_command_ids then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  v_result_digest := p_receipt->>'resultDigest';
  if v_result_digest is null or v_result_digest !~* '^[0-9a-f]{64}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'receiptDigest') is null
    or (p_receipt->>'receiptDigest') !~* '^[0-9a-f]{64}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if jsonb_typeof(p_receipt->'gameSeeds') is distinct from 'array' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if jsonb_array_length(p_receipt->'gameSeeds') < 1 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  insert into public.draft_duel_verification_receipts
    (room_id, participant_id, receipt_id, receipt)
    values (p_room_id, v_member.participant_id, p_receipt_id, p_receipt)
    on conflict (room_id, participant_id)
    do update set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
  update public.draft_duel_rooms
    set revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'accepted', true, 'rejectionCode', null,
    'receiptId', p_receipt_id, 'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.draft_duel_versions_valid(p_versions jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select case
    when p_versions is null or jsonb_typeof(p_versions) is distinct from 'object' then false
    when not (p_versions ?& array[
      'dataVersion', 'ratingsVersion', 'catalogVersion', 'catalogHash',
      'playerVersionIdVersion', 'positionNormalizationVersion', 'engineVersion',
      'profileVersion', 'seedDerivationVersion', 'multiplayerVersion', 'autopickVersion']) then false
    when exists (
      select 1 from jsonb_each_text(p_versions) e
      where e.value is null or length(e.value) < 1 or length(e.value) > 64
    ) then false
    when (p_versions->>'catalogHash') !~ '^[0-9a-f]{64}$' then false
    else not exists (
      select 1
      from public.draft_duel_server_versions sv
      where (p_versions->>sv.key) is distinct from sv.value
    )
  end;
$_$;



CREATE FUNCTION public.fixed_five_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_draft_ready boolean := false;
  v_promoted boolean := false;
  v_result jsonb;
begin
  if p_payload->>'kind' = 'broadcast-start' then
    select * into v_room
      from public.fixed_five_rooms
      where id = p_room_id
      for update;

    if found
      and v_room.phase = 'drafting'
      and v_room.mode in ('classic-shared-82', 'sandbox-shared-82')
      and v_room.versions->>'multiplayerVersion' = 'fixed-five-multiplayer-v5'
      and not exists (
        select 1 from public.fixed_five_room_commands
        where room_id = p_room_id and command_id = p_command_id
      ) then
      if v_room.mode = 'classic-shared-82' then
        select count(*) >= 10 into v_draft_ready
          from public.fixed_five_room_commands
          where room_id = p_room_id
            and payload->>'kind' in ('classic-pick', 'timeout-autopick');
      else
        select count(distinct actor_participant_id) = 2 into v_draft_ready
          from public.fixed_five_room_commands
          where room_id = p_room_id and payload->>'kind' = 'sandbox-lock';
      end if;

      if v_draft_ready then
        update public.fixed_five_rooms set phase = 'simulating' where id = p_room_id;
        v_promoted := true;
      end if;
    end if;
  end if;

  v_result := multiplayer_private.fixed_five_command_submit_shared82_core(
    p_room_id, p_command_id, p_expected_revision, p_actor, p_payload);

  if v_promoted and v_result->>'accepted' is distinct from 'true' then
    update public.fixed_five_rooms set phase = 'drafting'
      where id = p_room_id and phase = 'simulating';
  end if;

  return v_result;
end;
$$;



CREATE FUNCTION public.fixed_five_command_submit_legacy(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_state public.fixed_five_rooms%rowtype;
  v_member public.fixed_five_room_members%rowtype;
  v_ordinal integer;
  v_existing_ordinal integer;
  v_existing_actor text;
  v_kind text;
  v_step interval;
  v_next_cursor text;
  v_next_ordinal integer;
  v_commitment public.fixed_five_deadline_commitments%rowtype;
  v_is_sandbox_snake boolean;
  v_reposition_aware boolean;
  v_duel_broadcast boolean;
  v_game integer;
  v_home text;
  v_away text;
  v_winner text;
  v_p1 integer;
  v_p2 integer;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('accepted', false, 'rejection_code', 'payload-too-large');
  end if;
  if p_command_id is null or octet_length(p_command_id) < 1 or octet_length(p_command_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;
  if p_actor is null or p_actor not in ('p1', 'p2') then
    return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
  end if;
  v_kind := p_payload->>'kind';
  if v_kind is null or v_kind not in (
    'ready', 'start',
    'reroll', 'classic-pick', 'classic-reposition', 'duel-claim', 'duel-reposition',
    'sandbox-place', 'sandbox-reposition', 'sandbox-remove', 'sandbox-lock',
    'timeout-autopick',
    'ready-next-game', 'broadcast-start', 'propose-game-result', 'confirm-game-result',
    'propose-result', 'confirm-result',
    'rematch-request', 'rematch-confirm',
    'leave', 'remove-guest'
  ) then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;
  case v_kind
    when 'ready' then
      if jsonb_typeof(p_payload->'ready') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'reroll' then
      if p_payload->>'axis' is distinct from 'franchise'
        and p_payload->>'axis' is distinct from 'era' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'classic-pick', 'classic-reposition' then
      if p_payload->>'playerId' is null
        or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]+$'
          or (p_payload->>'slotIndex')::integer not between 0 and 4) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'duel-claim' then
      if p_payload->>'playerId' is null
        or p_payload->>'franchiseId' is null
        or p_payload->>'eraId' is null
        or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]+$'
          or (p_payload->>'slotIndex')::integer not between 0 and 4) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'duel-reposition' then
      if p_payload->>'playerId' is null
        or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]+$'
          or (p_payload->>'slotIndex')::integer not between 0 and 4) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'sandbox-place', 'sandbox-reposition' then
      if p_payload->>'playerId' is null
        or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]+$'
          or (p_payload->>'slotIndex')::integer not between 0 and 4) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'sandbox-remove' then
      if (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]+$'
        or (p_payload->>'slotIndex')::integer not between 0 and 4) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'timeout-autopick' then
      if p_payload->>'playerId' is null
        or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]{1,2}$'
          or (p_payload->>'slotIndex')::integer not between 0 and 4)
        or (p_payload->>'pickOrdinal' is null or p_payload->>'pickOrdinal' !~ '^[0-9]{1,6}$')
        or p_payload->>'seedPath' is null then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'ready-next-game' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or jsonb_typeof(p_payload->'ready') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'broadcast-start' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7 then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
      if jsonb_exists(p_payload, 'auto')
        and jsonb_typeof(p_payload->'auto') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'propose-game-result' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or (p_payload->>'winner' is distinct from 'p1' and p_payload->>'winner' is distinct from 'p2')
        or p_payload->>'resultDigest' is null or (p_payload->>'resultDigest') !~ '^[0-9a-f]{64}$'
        or p_payload->>'tapeDigest' is null or (p_payload->>'tapeDigest') !~ '^[0-9a-f]{64}$'
        or p_payload->>'inputDigest' is null or (p_payload->>'inputDigest') !~ '^[0-9a-f]{64}$' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'confirm-game-result' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or p_payload->>'resultDigest' is null or (p_payload->>'resultDigest') !~ '^[0-9a-f]{64}$'
        or jsonb_typeof(p_payload->'verified') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'propose-result' then
      if p_payload->>'resultDigest' is null
        or octet_length(p_payload->>'resultDigest') not between 32 and 256 then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'confirm-result' then
      if p_payload->>'resultDigest' is null
        or jsonb_typeof(p_payload->'verified') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    when 'remove-guest' then
      if p_payload->>'targetParticipantId' is distinct from 'p2' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    else
      null;
  end case;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  v_is_sandbox_snake :=
    v_room.versions->>'multiplayerVersion' in (
      'fixed-five-multiplayer-v3', 'fixed-five-multiplayer-v4', 'fixed-five-multiplayer-v5')
    and (
      v_room.mode = 'sandbox-shared-82'
      or (v_room.mode = 'duel' and v_room.source_mode = 'sandbox')
    );
  v_reposition_aware :=
    v_room.versions->>'multiplayerVersion' in (
      'fixed-five-multiplayer-v4', 'fixed-five-multiplayer-v5');
  v_duel_broadcast :=
    v_room.mode = 'duel'
    and v_room.versions->>'multiplayerVersion' = 'fixed-five-multiplayer-v5';
  if v_kind = 'duel-reposition'
    and (v_room.mode <> 'duel' or not v_reposition_aware) then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;
  if v_kind = 'sandbox-reposition' and v_is_sandbox_snake and not v_reposition_aware then
    return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
  end if;
  select * into v_member from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  select ordinal, actor_participant_id into v_existing_ordinal, v_existing_actor
    from public.fixed_five_room_commands
    where room_id = p_room_id and command_id = p_command_id limit 1;
  if found then
    if v_existing_actor is distinct from p_actor then
      return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
    end if;
    return jsonb_build_object('accepted', true, 'ordinal', v_existing_ordinal, 'revision', v_room.revision);
  end if;
  if v_kind = 'start' and v_room.phase <> 'lobby' then
    return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
  end if;
  if v_kind = 'remove-guest'
    and (v_room.phase <> 'lobby' or v_member.participant_id <> 'p1') then
    return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
  end if;
  if v_member.participant_id <> p_actor then
    return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
  end if;
  if v_is_sandbox_snake and v_kind = 'sandbox-place' then
    if v_room.phase <> 'drafting'
      or v_room.deadline_participant is null
      or v_room.deadline_pick_ordinal is null
      or v_room.deadline_pick_ordinal >= 10
      or p_actor <> v_room.deadline_participant then
      return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
    end if;
  end if;
  if v_is_sandbox_snake and v_kind in ('sandbox-place', 'timeout-autopick') then
    if exists (
      select 1
      from public.fixed_five_room_commands prior
      where prior.room_id = p_room_id
        and prior.payload->>'kind' in ('sandbox-place', 'timeout-autopick')
        and prior.payload->>'playerId' = p_payload->>'playerId'
    ) then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
    if not v_reposition_aware and exists (
      select 1
      from public.fixed_five_room_commands prior
      where prior.room_id = p_room_id
        and prior.actor_participant_id = p_actor
        and prior.payload->>'kind' in ('sandbox-place', 'timeout-autopick')
        and prior.payload->>'slotIndex' = p_payload->>'slotIndex'
    ) then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
  end if;
  if v_kind = 'timeout-autopick' then
    if v_room.deadline_at is null or v_room.deadline_at > now() then
      return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
    end if;
    if v_room.deadline_cursor is null or v_room.deadline_participant is null
      or v_room.deadline_pick_ordinal is null then
      return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
    end if;
    if p_actor <> v_room.deadline_participant then
      return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
    end if;
    if (p_payload->>'pickOrdinal')::integer <> v_room.deadline_pick_ordinal then
      return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
    end if;
    if v_room.deadline_fallback is null or p_payload is distinct from v_room.deadline_fallback then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
    select * into v_commitment from public.fixed_five_deadline_commitments
      where room_id = p_room_id
        and cursor = v_room.deadline_cursor
        and participant_id = p_actor
        and pick_ordinal = v_room.deadline_pick_ordinal;
    if not found or v_commitment.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
    if p_command_id is distinct from
      ('timeout-' || v_room.deadline_cursor || '-' || v_room.deadline_pick_ordinal::text) then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('accepted', false, 'rejection_code', 'stale-revision', 'revision', v_room.revision);
  end if;
  if v_room.phase in ('completed', 'integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
  end if;
  if v_kind in ('ready-next-game', 'broadcast-start', 'propose-game-result', 'confirm-game-result') then
    if not v_duel_broadcast then
      return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
    end if;
    if v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_kind = 'ready-next-game' then
      if v_room.phase <> 'preparing-game' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
      end if;
      if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
      end if;
    elsif v_kind = 'broadcast-start' then
      if v_room.phase <> 'preparing-game' then
        return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
      end if;
      if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
      end if;
      select count(*) into v_count from public.fixed_five_room_members
        where room_id = p_room_id and next_game_ready = v_game;
      if v_count < 2 then
        if coalesce((p_payload->>'auto')::boolean, false) is not true
          or v_room.updated_at > now() - interval '60 seconds' then
          return jsonb_build_object('accepted', false, 'rejection_code', 'not-ready');
        end if;
      end if;
    elsif v_kind = 'propose-game-result' then
      if v_room.phase not in ('broadcasting', 'game-results') then
        return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
      end if;
      if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
      end if;
      v_home := case when v_game % 2 = 1 then 'p1' else 'p2' end;
      v_away := case when v_home = 'p1' then 'p2' else 'p1' end;
      if p_payload->>'winner' is distinct from v_home
        and p_payload->>'winner' is distinct from v_away then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    else
      if v_room.phase not in ('broadcasting', 'game-results') then
        return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
      end if;
      if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'turn');
      end if;
      if not exists (
        select 1 from public.fixed_five_room_commands c
        where c.room_id = p_room_id
          and c.payload->>'kind' = 'propose-game-result'
          and (c.payload->>'gameNumber')::integer = v_game
          and c.payload->>'resultDigest' = p_payload->>'resultDigest'
      ) then
        return jsonb_build_object('accepted', false, 'rejection_code', 'illegal-move');
      end if;
    end if;
  end if;
  v_ordinal := v_room.command_count;
  begin
    insert into public.fixed_five_room_commands (room_id, command_id, ordinal, actor_participant_id, payload)
      values (p_room_id, p_command_id, v_ordinal, p_actor, p_payload);
  exception when unique_violation then
    select ordinal, actor_participant_id into v_existing_ordinal, v_existing_actor
      from public.fixed_five_room_commands
      where room_id = p_room_id and command_id = p_command_id limit 1;
    if v_existing_actor is distinct from p_actor then
      return jsonb_build_object('accepted', false, 'rejection_code', 'membership');
    end if;
    return jsonb_build_object('accepted', true, 'ordinal', v_existing_ordinal, 'revision', v_room.revision);
  end;
  if v_room.mode = 'sandbox-shared-82' then
    v_step := interval '5 minutes';
  else
    v_step := interval '90 seconds';
  end if;
  if v_kind = 'timeout-autopick'
    or (v_is_sandbox_snake and v_kind = 'sandbox-place') then
    v_next_ordinal := v_room.deadline_pick_ordinal + 1;
    if v_is_sandbox_snake then
      v_next_cursor := 't' || v_next_ordinal::text;
      if v_next_ordinal >= 10 then
        update public.fixed_five_rooms
          set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
              deadline_cursor = v_next_cursor,
              deadline_participant = null,
              deadline_pick_ordinal = v_next_ordinal,
              deadline_at = null,
              deadline_fallback = null
          where id = p_room_id;
      else
        update public.fixed_five_rooms
          set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
              deadline_cursor = v_next_cursor,
              deadline_participant = public.fixed_five_sandbox_picker(v_room.root_seed, v_next_ordinal),
              deadline_pick_ordinal = v_next_ordinal,
              deadline_at = now() + v_step,
              deadline_fallback = null
          where id = p_room_id;
      end if;
    else
      v_next_cursor := 't' || v_next_ordinal::text;
      update public.fixed_five_rooms
        set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
            deadline_cursor = v_next_cursor,
            deadline_participant = case when v_room.deadline_participant = 'p1' then 'p2' else 'p1' end,
            deadline_pick_ordinal = v_next_ordinal,
            deadline_at = now() + v_step,
            deadline_fallback = null
        where id = p_room_id;
    end if;
  elsif v_kind = 'start' then
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
          phase = 'drafting',
          deadline_cursor = 't0',
          deadline_participant = case
            when v_is_sandbox_snake then public.fixed_five_sandbox_picker(v_room.root_seed, 0)
            else 'p1'
          end,
          deadline_pick_ordinal = 0,
          deadline_at = now() + v_step,
          deadline_fallback = null
      where id = p_room_id;
  elsif v_kind = 'propose-result' then
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
          phase = 'awaiting-confirmation'
      where id = p_room_id;
  elsif v_duel_broadcast and v_kind = 'ready-next-game' then
    update public.fixed_five_room_members
      set next_game_ready = case when (p_payload->>'ready')::boolean then v_game else null end,
          last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now()
      where id = p_room_id;
  elsif v_duel_broadcast and v_kind = 'broadcast-start' then
    update public.fixed_five_room_members
      set next_game_ready = null
      where room_id = p_room_id;
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
          phase = 'broadcasting',
          broadcast = jsonb_build_object(
            'gameNumber', v_game,
            'startedAtIso', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'durationMs', 10000)
      where id = p_room_id;
  elsif v_duel_broadcast and v_kind = 'propose-game-result' then
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
          phase = 'game-results',
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              array['proposals'],
              coalesce(game_state->'proposals', '{}'::jsonb),
              true),
            array['proposals', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'resultDigest', p_payload->>'resultDigest',
              'tapeDigest', p_payload->>'tapeDigest',
              'inputDigest', p_payload->>'inputDigest',
              'winner', p_payload->>'winner'),
            true)
      where id = p_room_id;
  elsif v_duel_broadcast and v_kind = 'confirm-game-result' then
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now(),
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              array['confirmations'],
              coalesce(game_state->'confirmations', '{}'::jsonb),
              true),
            array['confirmations', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'resultDigest', p_payload->>'resultDigest',
              'verified', (p_payload->>'verified')::boolean),
            true)
      where id = p_room_id;
    select * into v_state from public.fixed_five_rooms where id = p_room_id;
    if v_state.game_state->'confirmations'->'p1'->>'gameNumber' = v_game::text
      and v_state.game_state->'confirmations'->'p2'->>'gameNumber' = v_game::text
      and v_state.game_state->'confirmations'->'p1'->>'resultDigest'
        = v_state.game_state->'confirmations'->'p2'->>'resultDigest'
      and v_state.game_state->'confirmations'->'p1'->>'verified' = 'true'
      and v_state.game_state->'confirmations'->'p2'->>'verified' = 'true' then
      v_winner := coalesce(
        case when v_state.game_state->'proposals'->'p1'->>'resultDigest'
            = v_state.game_state->'confirmations'->'p1'->>'resultDigest'
          then v_state.game_state->'proposals'->'p1'->>'winner' end,
        case when v_state.game_state->'proposals'->'p2'->>'resultDigest'
            = v_state.game_state->'confirmations'->'p1'->>'resultDigest'
          then v_state.game_state->'proposals'->'p2'->>'winner' end);
      if v_winner is not null then
        v_home := case when v_game % 2 = 1 then 'p1' else 'p2' end;
        v_away := case when v_home = 'p1' then 'p2' else 'p1' end;
        v_p1 := coalesce((v_state.series->>'p1Wins')::integer, 0)
          + case when v_winner = 'p1' then 1 else 0 end;
        v_p2 := coalesce((v_state.series->>'p2Wins')::integer, 0)
          + case when v_winner = 'p2' then 1 else 0 end;
        if v_p1 >= 4 or v_p2 >= 4 then
          update public.fixed_five_rooms
            set series = jsonb_build_object(
                  'games', coalesce(v_state.series->'games', '[]'::jsonb)
                    || jsonb_build_array(jsonb_build_object(
                      'gameNumber', v_game,
                      'homeParticipantId', v_home,
                      'awayParticipantId', v_away,
                      'winner', v_winner)),
                  'p1Wins', v_p1,
                  'p2Wins', v_p2,
                  'currentGameNumber', null,
                  'champion', case when v_p1 >= 4 then 'p1' else 'p2' end),
                phase = 'awaiting-confirmation',
                broadcast = null,
                game_state = '{}'::jsonb
            where id = p_room_id;
        else
          update public.fixed_five_rooms
            set series = jsonb_build_object(
                  'games', coalesce(v_state.series->'games', '[]'::jsonb)
                    || jsonb_build_array(jsonb_build_object(
                      'gameNumber', v_game,
                      'homeParticipantId', v_home,
                      'awayParticipantId', v_away,
                      'winner', v_winner)),
                  'p1Wins', v_p1,
                  'p2Wins', v_p2,
                  'currentGameNumber', v_game + 1,
                  'champion', null),
                phase = 'preparing-game',
                broadcast = null,
                game_state = '{}'::jsonb
            where id = p_room_id;
        end if;
        update public.fixed_five_room_members
          set next_game_ready = null
          where room_id = p_room_id;
      end if;
    end if;
  else
    update public.fixed_five_rooms
      set command_count = command_count + 1, revision = revision + 1, updated_at = now()
      where id = p_room_id;
  end if;
  if v_duel_broadcast then
    select * into v_state from public.fixed_five_rooms where id = p_room_id;
    if v_state.series is null then
      select count(*) into v_count
        from public.fixed_five_room_commands
        where room_id = p_room_id
          and payload->>'kind' in ('duel-claim', 'classic-pick', 'sandbox-place', 'timeout-autopick');
      if v_count >= 10 then
        update public.fixed_five_rooms
          set phase = 'preparing-game',
              series = jsonb_build_object(
                'games', '[]'::jsonb,
                'p1Wins', 0,
                'p2Wins', 0,
                'currentGameNumber', 1,
                'champion', null),
              broadcast = null,
              game_state = '{}'::jsonb,
              deadline_at = null,
              deadline_cursor = null,
              deadline_participant = null,
              deadline_pick_ordinal = null,
              deadline_fallback = null
          where id = p_room_id;
        update public.fixed_five_room_members
          set next_game_ready = null
          where room_id = p_room_id;
      end if;
    end if;
  end if;
  return jsonb_build_object('accepted', true, 'ordinal', v_ordinal, 'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.fixed_five_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_member public.fixed_five_room_members%rowtype;
  v_pick_ordinal integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if p_cursor is null or octet_length(p_cursor) < 1 or octet_length(p_cursor) > 128 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'payload-too-large');
  end if;
  if p_payload->>'kind' is distinct from 'timeout-autopick'
    or p_payload->>'playerId' is null
    or p_payload->>'seedPath' is null
    or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]{1,2}$'
      or (p_payload->>'slotIndex')::integer not between 0 and 4)
    or (p_payload->>'pickOrdinal' is null or p_payload->>'pickOrdinal' !~ '^[0-9]{1,6}$') then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  v_pick_ordinal := (p_payload->>'pickOrdinal')::integer;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('completed', 'integrity-failed', 'expired') then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_participant is null or v_member.participant_id <> v_room.deadline_participant then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_cursor is null or p_cursor is distinct from v_room.deadline_cursor then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_pick_ordinal is null or v_pick_ordinal <> v_room.deadline_pick_ordinal then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'stale-revision',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  insert into public.fixed_five_deadline_commitments
    (room_id, cursor, participant_id, pick_ordinal, payload)
    values (p_room_id, v_room.deadline_cursor, v_member.participant_id, v_room.deadline_pick_ordinal, p_payload)
    on conflict (room_id, cursor, participant_id)
    do update set pick_ordinal = excluded.pick_ordinal, payload = excluded.payload, updated_at = now();
  update public.fixed_five_rooms
    set deadline_fallback = p_payload, revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'roomId', p_room_id,
    'stored', true,
    'accepted', true,
    'rejectionCode', null,
    'cursor', v_room.deadline_cursor,
    'participantId', v_member.participant_id,
    'pickOrdinal', v_room.deadline_pick_ordinal,
    'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.fixed_five_complete(p_room_id uuid, p_receipt_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_receipt jsonb;
  v_result_digest text;
  v_confirmations integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('completed', 'integrity-failed', 'expired') then
    return jsonb_build_object('completed', v_room.phase = 'completed', 'phase', v_room.phase);
  end if;
  if v_room.phase <> 'awaiting-confirmation' then
    return jsonb_build_object('completed', false, 'rejectionCode', 'phase', 'phase', v_room.phase);
  end if;
  if p_receipt_id is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  select r.receipt into v_receipt
    from public.fixed_five_verification_receipts r
    where r.room_id = p_room_id and r.receipt_id = p_receipt_id
    limit 1;
  if not found then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  if (v_receipt->>'challenge') is distinct from public.fixed_five_verification_challenge(p_room_id) then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  v_result_digest := v_receipt->>'resultDigest';
  if v_result_digest is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  select count(distinct c.actor_participant_id) into v_confirmations
    from public.fixed_five_room_commands c
    where c.room_id = p_room_id
      and c.payload->>'kind' = 'confirm-result'
      and c.payload->>'verified' = 'true'
      and c.payload->>'resultDigest' = v_result_digest
      and exists (
        select 1 from public.fixed_five_room_members m
        where m.room_id = p_room_id and m.participant_id = c.actor_participant_id
      );
  if v_confirmations < 2 then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  update public.fixed_five_rooms
    set phase = 'completed',
        result_digest = v_result_digest,
        confirmed_digest = v_result_digest,
        code_active = false,
        code = null,
        code_expires_at = null,
        updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'completed', true, 'phase', 'completed',
    'resultDigest', v_result_digest, 'receiptId', p_receipt_id);
end;
$$;



CREATE FUNCTION public.fixed_five_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
begin
  for v_room_id in
    select r.id
    from public.fixed_five_rooms r
    where r.phase = 'drafting'
      and r.deadline_at is not null
      and r.deadline_at <= now()
      and exists (
        select 1
        from public.fixed_five_deadline_commitments c
        where c.room_id = r.id
          and c.cursor = r.deadline_cursor
          and c.participant_id = r.deadline_participant
          and c.pick_ordinal = r.deadline_pick_ordinal
      )
  loop
    perform public.fixed_five_timeout_apply(v_room_id);
  end loop;
  delete from public.fixed_five_join_attempts where created_at < now() - interval '24 hours';
  update public.fixed_five_rooms set code = null, code_active = false, code_expires_at = null
    where code_active and code_expires_at is not null and code_expires_at < now();
  update public.fixed_five_rooms set phase = 'expired', updated_at = now()
    where phase not in ('completed', 'expired') and expires_at < now();
  delete from public.fixed_five_rooms where expires_at < now() - interval '24 hours';
end;
$$;



CREATE FUNCTION public.fixed_five_fail(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_receipt_digests integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('completed', 'integrity-failed', 'expired') then
    return jsonb_build_object('failed', v_room.phase = 'integrity-failed', 'phase', v_room.phase);
  end if;
  select count(distinct r.receipt->>'receiptDigest') into v_receipt_digests
    from public.fixed_five_verification_receipts r
    where r.room_id = p_room_id and r.receipt->>'receiptDigest' is not null;
  if v_receipt_digests >= 2 then
    update public.fixed_five_rooms
      set phase = 'integrity-failed', code_active = false, code = null,
          code_expires_at = null, updated_at = now()
      where id = p_room_id;
    return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
  end if;
  if not exists (
    select 1
    from public.fixed_five_room_commands p1
    join public.fixed_five_room_commands p2
      on p2.room_id = p1.room_id
      and p2.payload->>'kind' = 'propose-result'
      and p2.payload->>'resultDigest' <> p1.payload->>'resultDigest'
      and p2.actor_participant_id <> p1.actor_participant_id
    where p1.room_id = p_room_id
      and p1.payload->>'kind' = 'propose-result'
      and exists (select 1 from public.fixed_five_room_members m1
        where m1.room_id = p_room_id and m1.participant_id = p1.actor_participant_id)
      and exists (select 1 from public.fixed_five_room_members m2
        where m2.room_id = p_room_id and m2.participant_id = p2.actor_participant_id)
  ) then
    return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  if not exists (select 1 from public.fixed_five_room_commands c
    where c.room_id = p_room_id and c.payload->>'kind' = 'confirm-result'
      and c.payload->>'verified' = 'false'
      and exists (select 1 from public.fixed_five_room_members m
        where m.room_id = p_room_id and m.participant_id = c.actor_participant_id)) then
    return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  update public.fixed_five_rooms
    set phase = 'integrity-failed', code_active = false, code = null, code_expires_at = null, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
end;
$$;



CREATE FUNCTION public.fixed_five_guest_remove(p_room_id uuid, p_target text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_code text;
  v_tries integer := 0;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
  if v_room.phase <> 'lobby' then
    return jsonb_build_object('accepted', false, 'rejection_code', 'phase');
  end if;
  if not exists (select 1 from public.fixed_five_room_members where room_id = p_room_id and uid = auth.uid() and participant_id = 'p1') then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if p_target <> 'p2' then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  delete from public.fixed_five_room_members where room_id = p_room_id and participant_id = 'p2';
  loop
    v_code := public.fixed_five_random_code();
    begin
      update public.fixed_five_rooms set code = v_code, code_active = true, code_expires_at = now() + interval '15 minutes', revision = revision + 1, updated_at = now()
        where id = p_room_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  return jsonb_build_object('accepted', true, 'code', v_code);
end;
$$;



CREATE FUNCTION public.fixed_five_is_member(p_room_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.fixed_five_room_members m
    where m.room_id = p_room_id and m.uid = auth.uid()
  );
$$;



CREATE FUNCTION public.fixed_five_leave(p_room_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_updated integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  update public.fixed_five_room_members set online = false, last_seen_at = now()
    where room_id = p_room_id and uid = auth.uid();
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  update public.fixed_five_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
end;
$$;



CREATE FUNCTION public.fixed_five_random_code() RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$ select multiplayer_private.allocate_code(); $$;



CREATE FUNCTION public.fixed_five_rematch(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_caller_seat text;
  v_new_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
  v_deadline timestamptz;
  v_existing_code text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
  select participant_id into v_caller_seat from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase <> 'completed' then
    raise exception 'phase' using errcode = 'P0001';
  end if;
  if v_room.successor_room_id is not null then
    select code into v_existing_code from public.fixed_five_rooms
      where id = v_room.successor_room_id limit 1;
    if found then
      return jsonb_build_object('room_id', v_room.successor_room_id, 'code', v_existing_code);
    end if;
  end if;
  select count(*) into v_recent from public.fixed_five_rooms
    where created_at > now() - interval '1 minute'
    and id in (select room_id from public.fixed_five_room_members where uid = auth.uid());
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  if not public.fixed_five_versions_valid(v_room.versions) then
    raise exception 'invalid versions' using errcode = '22023';
  end if;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  if v_room.mode = 'sandbox-shared-82' then
    v_deadline := now() + interval '5 minutes';
  else
    v_deadline := now() + interval '90 seconds';
  end if;
  loop
    v_code := public.fixed_five_random_code();
    begin
      insert into public.fixed_five_rooms (mode, source_mode, variant, versions, root_seed, code, code_active, code_expires_at, phase, deadline_at, deadline_cursor, deadline_participant, deadline_pick_ordinal)
        values (v_room.mode, v_room.source_mode, v_room.variant, v_room.versions, v_seed, v_code, true, now() + interval '15 minutes', 'lobby', v_deadline, 'lobby', 'p1', 0)
        returning id into v_new_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  insert into public.fixed_five_room_members (room_id, uid, participant_id)
    values (v_new_id, auth.uid(), v_caller_seat)
    on conflict (room_id, participant_id) do nothing;
  update public.fixed_five_rooms set successor_room_id = v_new_id, updated_at = now() where id = p_room_id;
  return jsonb_build_object('room_id', v_new_id, 'code', v_code);
end;
$$;



CREATE FUNCTION public.fixed_five_room_create(p_mode text, p_source_mode text, p_variant text, p_versions jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
  v_deadline timestamptz;
begin
  if p_mode not in ('classic-shared-82', 'sandbox-shared-82', 'duel') then
    raise exception 'invalid mode' using errcode = '22023';
  end if;
  if p_source_mode not in ('classic', 'sandbox') then
    raise exception 'invalid source mode' using errcode = '22023';
  end if;
  if p_variant not in ('ratings', 'ball-knowledge') then
    raise exception 'invalid variant' using errcode = '22023';
  end if;
  if not public.fixed_five_versions_valid(p_versions) then
    raise exception 'invalid versions' using errcode = '22023';
  end if;
  perform multiplayer_private.require_actor();
  perform multiplayer_private.record_attempt('fixed-five', 'create', 60, false);
  select count(*) into v_recent from public.fixed_five_rooms
    where created_at > now() - interval '1 minute'
    and id in (select room_id from public.fixed_five_room_members where uid = auth.uid());
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  if p_mode = 'sandbox-shared-82' then
    v_deadline := now() + interval '5 minutes';
  else
    v_deadline := now() + interval '90 seconds';
  end if;
  loop
    v_code := public.fixed_five_random_code();
    begin
      insert into public.fixed_five_rooms (mode, source_mode, variant, versions, root_seed, code, code_active, code_expires_at, phase, deadline_at, deadline_cursor, deadline_participant, deadline_pick_ordinal)
        values (p_mode, p_source_mode, p_variant, p_versions, v_seed, v_code, true, now() + interval '15 minutes', 'lobby', v_deadline, 'lobby', 'p1', 0)
        returning id into v_room_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  insert into public.fixed_five_room_members (room_id, uid, participant_id)
    values (v_room_id, auth.uid(), 'p1');
  return jsonb_build_object('room_id', v_room_id, 'code', v_code);
end;
$$;



CREATE FUNCTION public.fixed_five_room_join(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_count integer;
  v_seat text;
  v_inserted integer;
begin
  perform multiplayer_private.validate_code(p_code);
  perform multiplayer_private.require_actor();
  select * into v_room from public.fixed_five_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1 for update;
  if not found then
    raise exception 'invalid-code' using errcode = 'P0001';
  end if;
  if v_room.phase = 'expired' then
    raise exception 'code-expired' using errcode = 'P0001';
  end if;
  select participant_id into v_seat from public.fixed_five_room_members
    where room_id = v_room.id and uid = auth.uid() limit 1;
  if found then
    update public.fixed_five_room_members set online = true, last_seen_at = now()
      where room_id = v_room.id and uid = auth.uid();
    update public.fixed_five_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
    return jsonb_build_object('room_id', v_room.id, 'participant_id', v_seat);
  end if;
  select count(*) into v_count from public.fixed_five_room_members where room_id = v_room.id;
  if v_count >= 2 then
    raise exception 'room-full' using errcode = 'P0001';
  end if;
  insert into public.fixed_five_room_members (room_id, uid, participant_id)
    values (v_room.id, auth.uid(), 'p2')
    on conflict (room_id, participant_id) do nothing;
  get diagnostics v_inserted = row_count;
  select participant_id into v_seat from public.fixed_five_room_members
    where room_id = v_room.id and uid = auth.uid() limit 1;
  if not found or v_seat <> 'p2' then
    raise exception 'room-full' using errcode = 'P0001';
  end if;
  if v_inserted > 0 then
    update public.fixed_five_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
  end if;
  insert into public.fixed_five_join_attempts (uid, code) values (auth.uid(), p_code);
  return jsonb_build_object('room_id', v_room.id, 'participant_id', 'p2');
end;
$$;



CREATE FUNCTION public.fixed_five_room_preview(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
begin
  perform multiplayer_private.validate_code(p_code);
  perform multiplayer_private.require_actor();
  perform multiplayer_private.record_attempt('fixed-five', p_code, 60, false);
  select * into v_room from public.fixed_five_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1;
  if not found then
    raise exception 'invalid-code' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'room_id', v_room.id, 'mode', v_room.mode, 'source_mode', v_room.source_mode,
    'variant', v_room.variant, 'phase', v_room.phase, 'revision', v_room.revision,
    'versions', v_room.versions);
end;
$$;



CREATE FUNCTION public.fixed_five_sandbox_picker(p_root_seed text, p_pick_ordinal integer) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
declare
  v_first text;
  v_other text;
  v_round_first text;
begin
  if p_root_seed is null or p_pick_ordinal is null or p_pick_ordinal < 0 then
    raise exception 'invalid sandbox draft picker input' using errcode = '22023';
  end if;
  v_first := case
    when get_byte(decode(p_root_seed, 'hex'), 0) % 2 = 0 then 'p1'
    else 'p2'
  end;
  v_other := case when v_first = 'p1' then 'p2' else 'p1' end;
  v_round_first := case
    when (p_pick_ordinal / 2) % 2 = 0 then v_first
    else v_other
  end;
  return case
    when p_pick_ordinal % 2 = 0 then v_round_first
    else case when v_round_first = 'p1' then 'p2' else 'p1' end
  end;
end;
$$;



CREATE FUNCTION public.fixed_five_timeout_apply(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_state public.fixed_five_rooms%rowtype;
  v_commitment public.fixed_five_deadline_commitments%rowtype;
  v_command_id text;
  v_next_cursor text;
  v_ordinal integer;
  v_next_ordinal integer;
  v_step interval;
  v_is_sandbox_snake boolean;
  v_count integer;
begin
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'authorization');
  end if;
  if v_room.phase in ('completed', 'integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_at is null or v_room.deadline_at > now() then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'not-due',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_cursor is null or v_room.deadline_participant is null
    or v_room.deadline_pick_ordinal is null then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'no-commitment',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  select * into v_commitment from public.fixed_five_deadline_commitments
    where room_id = p_room_id
      and cursor = v_room.deadline_cursor
      and participant_id = v_room.deadline_participant
      and pick_ordinal = v_room.deadline_pick_ordinal;
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'no-commitment',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  v_command_id := 'timeout-' || v_room.deadline_cursor || '-' || v_room.deadline_pick_ordinal::text;
  select ordinal into v_ordinal from public.fixed_five_room_commands
    where room_id = p_room_id and command_id = v_command_id limit 1;
  if found then
    return jsonb_build_object(
      'roomId', p_room_id, 'accepted', true, 'rejectionCode', null,
      'commandId', v_command_id, 'ordinal', v_ordinal, 'revision', v_room.revision,
      'cursor', v_room.deadline_cursor, 'participantId', v_room.deadline_participant,
      'pickOrdinal', v_room.deadline_pick_ordinal);
  end if;
  if v_room.mode = 'sandbox-shared-82' then
    v_step := interval '5 minutes';
  else
    v_step := interval '90 seconds';
  end if;
  v_is_sandbox_snake :=
    v_room.versions->>'multiplayerVersion' in (
      'fixed-five-multiplayer-v3', 'fixed-five-multiplayer-v4', 'fixed-five-multiplayer-v5')
    and (
      v_room.mode = 'sandbox-shared-82'
      or (v_room.mode = 'duel' and v_room.source_mode = 'sandbox')
    );
  v_next_ordinal := v_room.deadline_pick_ordinal + 1;
  v_next_cursor := 't' || v_next_ordinal::text;
  v_ordinal := v_room.command_count;
  insert into public.fixed_five_room_commands (room_id, command_id, ordinal, actor_participant_id, payload)
    values (p_room_id, v_command_id, v_ordinal, v_room.deadline_participant, v_commitment.payload);
  if v_is_sandbox_snake and v_next_ordinal >= 10 then
    update public.fixed_five_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          deadline_cursor = v_next_cursor,
          deadline_participant = null,
          deadline_pick_ordinal = v_next_ordinal,
          deadline_at = null,
          deadline_fallback = null
      where id = p_room_id;
  elsif v_is_sandbox_snake then
    update public.fixed_five_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          deadline_cursor = v_next_cursor,
          deadline_participant = public.fixed_five_sandbox_picker(v_room.root_seed, v_next_ordinal),
          deadline_pick_ordinal = v_next_ordinal,
          deadline_at = now() + v_step,
          deadline_fallback = null
      where id = p_room_id;
  else
    update public.fixed_five_rooms
      set command_count = command_count + 1,
          revision = revision + 1,
          updated_at = now(),
          deadline_cursor = v_next_cursor,
          deadline_participant = case when v_room.deadline_participant = 'p1' then 'p2' else 'p1' end,
          deadline_pick_ordinal = v_next_ordinal,
          deadline_at = now() + v_step,
          deadline_fallback = null
      where id = p_room_id;
  end if;
  if v_room.mode = 'duel'
    and v_room.versions->>'multiplayerVersion' = 'fixed-five-multiplayer-v5' then
    select * into v_state from public.fixed_five_rooms where id = p_room_id;
    if v_state.series is null then
      select count(*) into v_count
        from public.fixed_five_room_commands
        where room_id = p_room_id
          and payload->>'kind' in ('duel-claim', 'classic-pick', 'sandbox-place', 'timeout-autopick');
      if v_count >= 10 then
        update public.fixed_five_rooms
          set phase = 'preparing-game',
              series = jsonb_build_object(
                'games', '[]'::jsonb,
                'p1Wins', 0,
                'p2Wins', 0,
                'currentGameNumber', 1,
                'champion', null),
              broadcast = null,
              game_state = '{}'::jsonb,
              deadline_at = null,
              deadline_cursor = null,
              deadline_participant = null,
              deadline_pick_ordinal = null,
              deadline_fallback = null
          where id = p_room_id;
        update public.fixed_five_room_members
          set next_game_ready = null
          where room_id = p_room_id;
      end if;
    end if;
  end if;
  return jsonb_build_object(
    'roomId', p_room_id, 'accepted', true, 'rejectionCode', null,
    'commandId', v_command_id, 'ordinal', v_ordinal, 'revision', v_room.revision + 1,
    'cursor', v_room.deadline_cursor, 'participantId', v_room.deadline_participant,
    'pickOrdinal', v_room.deadline_pick_ordinal);
end;
$$;



CREATE FUNCTION public.fixed_five_timeout_resolve(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  return public.fixed_five_timeout_apply(p_room_id);
end;
$$;



CREATE FUNCTION public.fixed_five_verification_challenge(p_room_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_log text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.fixed_five_rooms where id = p_room_id;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  select coalesce(
    string_agg(
      c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text,
      E'\n' order by c.ordinal
    ), '')
    into v_log
    from public.fixed_five_room_commands c
    where c.room_id = p_room_id;
  return encode(
    extensions.digest(
      'fixed-five-challenge-v1|' || p_room_id::text || '|' || v_room.root_seed || '|'
        || v_room.versions::text || '|' || v_log,
      'sha256'
    ),
    'hex'
  );
end;
$$;



CREATE FUNCTION public.fixed_five_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.fixed_five_rooms%rowtype;
  v_member public.fixed_five_room_members%rowtype;
  v_command_ids jsonb;
  v_result_digest text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.fixed_five_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.fixed_five_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if p_receipt_id is null or octet_length(p_receipt_id) < 1 or octet_length(p_receipt_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if p_receipt is null or jsonb_typeof(p_receipt) is distinct from 'object' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if v_room.phase <> 'awaiting-confirmation' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'schemaVersion') is distinct from '1'
    or (p_receipt->>'roomId') is distinct from p_room_id::text
    or (p_receipt->>'rootSeed') is distinct from v_room.root_seed then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if p_receipt->'versions' is distinct from v_room.versions then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'challenge') is distinct from public.fixed_five_verification_challenge(p_room_id) then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if p_receipt->'participantIds' is distinct from '["p1", "p2"]'::jsonb then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  select coalesce(jsonb_agg(c.command_id order by c.ordinal), '[]'::jsonb)
    into v_command_ids
    from public.fixed_five_room_commands c
    where c.room_id = p_room_id;
  if p_receipt->'commandIds' is distinct from v_command_ids then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  v_result_digest := p_receipt->>'resultDigest';
  if v_result_digest is null or v_result_digest !~* '^[0-9a-f]{64}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'receiptDigest') is null
    or (p_receipt->>'receiptDigest') !~* '^[0-9a-f]{64}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if jsonb_typeof(p_receipt->'gameSeeds') is distinct from 'array' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  if jsonb_array_length(p_receipt->'gameSeeds') < 1 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'invalid-receipt',
      'revision', v_room.revision);
  end if;
  insert into public.fixed_five_verification_receipts
    (room_id, participant_id, receipt_id, receipt)
    values (p_room_id, v_member.participant_id, p_receipt_id, p_receipt)
    on conflict (room_id, participant_id)
    do update set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
  update public.fixed_five_rooms
    set revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object('accepted', true, 'receiptId', p_receipt_id,
    'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.fixed_five_versions_valid(p_versions jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_versions is not null
    and jsonb_typeof(p_versions) = 'object'
    and p_versions ?& array[
      'dataVersion', 'ratingVersion', 'positionNormalizationVersion',
      'engineVersion', 'bracketVersion', 'scheduleVersion',
      'seedDerivationVersion', 'classicRollVersion', 'profileVersion',
      'multiplayerVersion', 'autopickVersion']
    and not exists (
      select 1
      from public.fixed_five_server_versions sv
      where (p_versions->>sv.key) is distinct from sv.value
    );
$$;



CREATE FUNCTION public.havoc_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_member public.havoc_multiplayer_room_members%rowtype;
  v_existing public.havoc_multiplayer_room_commands%rowtype;
  v_ordinal integer;
  v_kind text;
  v_count integer;
  v_turn integer;
  v_next integer;
  v_first text;
  v_picker text;
  v_claimed_players jsonb;
  v_claimed_cards jsonb;
  v_rerolls jsonb;
  v_active_offer text;
  v_commitment public.havoc_multiplayer_deadline_commitments%rowtype;
  v_game integer;
  v_home text;
  v_away text;
  v_winner text;
  v_series jsonb;
  v_p1 integer;
  v_p2 integer;
  v_code text;
  v_tries integer := 0;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'payload-too-large');
  end if;
  if p_command_id is null or octet_length(p_command_id) < 1 or octet_length(p_command_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  v_kind := p_payload->>'kind';
  if v_kind is null or v_kind not in (
    'ready', 'start', 'pick', 'reroll', 'timeout-pick', 'ready-next-game',
    'broadcast-start', 'propose-result', 'confirm-result', 'rematch-request',
    'rematch-confirm', 'leave', 'remove-guest') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  case v_kind
    when 'pick' then
      if p_payload->>'turnOrdinal' is null
        or (p_payload->>'turnOrdinal') !~ '^[0-9]{1,2}$'
        or (p_payload->>'turnOrdinal')::integer not between 0 and 9
        or p_payload->>'offerId' is null or (p_payload->>'offerId') !~ '^hvo-[0-9a-f]{32}$'
        or p_payload->>'cardId' is null or (p_payload->>'cardId') !~ '^hvc-[0-9a-f]{32}$'
        or jsonb_typeof(p_payload->'claimKey') is distinct from 'object'
        or p_payload->'claimKey'->>'playerId' is null
        or (p_payload->'claimKey'->>'playerId') !~ '^[a-z0-9][a-z0-9._:-]*$'
        or octet_length(p_payload->'claimKey'->>'playerId') > 64
        or p_payload->'claimKey'->>'seasonKey' is null
        or (p_payload->'claimKey'->>'seasonKey') !~ '^(19|20)[0-9]{2}-[0-9]{2}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'reroll' then
      if p_payload->>'turnOrdinal' is null
        or (p_payload->>'turnOrdinal') !~ '^[0-9]{1,2}$'
        or (p_payload->>'turnOrdinal')::integer not between 0 and 9
        or p_payload->>'offerId' is null or (p_payload->>'offerId') !~ '^hvo-[0-9a-f]{32}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'timeout-pick' then
      if p_payload->>'turnOrdinal' is null
        or (p_payload->>'turnOrdinal') !~ '^[0-9]{1,2}$'
        or (p_payload->>'turnOrdinal')::integer not between 0 and 9
        or p_payload->>'offerId' is null or (p_payload->>'offerId') !~ '^hvo-[0-9a-f]{32}$'
        or p_payload->>'cardId' is null or (p_payload->>'cardId') !~ '^hvc-[0-9a-f]{32}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'ready-next-game' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7 then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'broadcast-start' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7 then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
      if jsonb_exists(p_payload, 'auto') and jsonb_typeof(p_payload->'auto') is distinct from 'boolean' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'propose-result' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or (p_payload->>'winner' is distinct from 'p1' and p_payload->>'winner' is distinct from 'p2')
        or p_payload->>'inputDigest' is null or (p_payload->>'inputDigest') !~ '^[0-9a-f]{32}$'
        or p_payload->>'resultDigest' is null or (p_payload->>'resultDigest') !~ '^[0-9a-f]{32}$'
        or p_payload->>'tapeDigest' is null or (p_payload->>'tapeDigest') !~ '^[0-9a-f]{32}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'confirm-result' then
      if p_payload->>'gameNumber' is null
        or (p_payload->>'gameNumber') !~ '^[0-9]{1,2}$'
        or (p_payload->>'gameNumber')::integer not between 1 and 7
        or jsonb_typeof(p_payload->'verified') is distinct from 'boolean'
        or p_payload->>'inputDigest' is null or (p_payload->>'inputDigest') !~ '^[0-9a-f]{32}$'
        or p_payload->>'resultDigest' is null or (p_payload->>'resultDigest') !~ '^[0-9a-f]{32}$'
        or p_payload->>'tapeDigest' is null or (p_payload->>'tapeDigest') !~ '^[0-9a-f]{32}$' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    when 'remove-guest' then
      if p_payload->>'targetParticipantId' is distinct from 'p2' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move');
      end if;
    else
      null;
  end case;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  select * into v_existing from public.havoc_multiplayer_room_commands
    where room_id = p_room_id and command_id = p_command_id limit 1;
  if found then
    if v_existing.actor_participant_id is distinct from v_member.participant_id then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    if v_existing.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'duplicate-command', 'revision', v_room.revision);
    end if;
    return jsonb_build_object('accepted', true, 'ordinal', v_existing.ordinal, 'revision', v_room.revision);
  end if;
  if v_room.phase = 'expired' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'expiry', 'revision', v_room.revision);
  end if;
  if v_room.phase = 'integrity-failed' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision', 'revision', v_room.revision);
  end if;
  if v_kind = 'ready' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    update public.havoc_multiplayer_room_members
      set ready = true, last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
  elsif v_kind = 'start' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> 'p1' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    select count(*) into v_count from public.havoc_multiplayer_room_members where room_id = p_room_id;
    if v_count < 2 or exists (
      select 1 from public.havoc_multiplayer_room_members
      where room_id = p_room_id and online = false
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'not-ready', 'revision', v_room.revision);
    end if;
    v_first := public.havoc_multiplayer_first_picker(v_room.root_seed);
    update public.havoc_multiplayer_rooms
      set phase = 'drafting',
          draft_state = jsonb_build_object(
            'turn_ordinal', 0,
            'first_picker', v_first,
            'claimed_player_ids', '[]'::jsonb,
            'claimed_card_ids', '[]'::jsonb,
            'rerolls_used', jsonb_build_object('p1', 0, 'p2', 0),
            'active_offer_id', null),
          series = jsonb_build_object(
            'homeParticipantId', public.havoc_multiplayer_home_court(v_room.root_seed),
            'games', '[]'::jsonb,
            'p1Wins', 0,
            'p2Wins', 0,
            'currentGameNumber', 1,
            'champion', null),
          deadline_at = now() + interval '60 seconds',
          deadline_cursor = 't0',
          deadline_participant = v_first,
          deadline_pick_ordinal = 0,
          deadline_fallback = null
      where id = p_room_id;
    update public.havoc_multiplayer_room_members set next_game_ready = 0, locked = false where room_id = p_room_id;
  elsif v_kind = 'pick' then
    if v_room.phase <> 'drafting' or v_room.draft_state->>'first_picker' is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_first := v_room.draft_state->>'first_picker';
    v_turn := (p_payload->>'turnOrdinal')::integer;
    v_picker := case
      when v_turn % 2 = 0 then v_first
      when v_first = 'p1' then 'p2'
      else 'p1'
    end;
    if v_member.participant_id <> v_picker
      or v_turn <> coalesce((v_room.draft_state->>'turn_ordinal')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    v_active_offer := v_room.draft_state->>'active_offer_id';
    if v_active_offer is not null and v_active_offer <> p_payload->>'offerId' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_player_ids', '[]'::jsonb)) e
      where e = p_payload->'claimKey'->>'playerId'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'claim-taken', 'revision', v_room.revision);
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_card_ids', '[]'::jsonb)) e
      where e = p_payload->>'cardId'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    v_claimed_players := coalesce(v_room.draft_state->'claimed_player_ids', '[]'::jsonb)
      || to_jsonb(p_payload->'claimKey'->>'playerId');
    v_claimed_cards := coalesce(v_room.draft_state->'claimed_card_ids', '[]'::jsonb)
      || to_jsonb(p_payload->>'cardId');
    v_next := v_turn + 1;
    update public.havoc_multiplayer_rooms
      set phase = case when v_next >= 10 then 'lineup-showdown' else phase end,
          draft_state = jsonb_set(
            jsonb_set(
              jsonb_set(
                jsonb_set(coalesce(draft_state, '{}'::jsonb), '{claimed_player_ids}', v_claimed_players, true),
                '{claimed_card_ids}', v_claimed_cards, true),
              '{turn_ordinal}', to_jsonb(v_next), true),
            '{active_offer_id}', 'null'::jsonb, true),
          deadline_at = case when v_next >= 10 then null else now() + interval '60 seconds' end,
          deadline_cursor = case when v_next >= 10 then null else 't' || v_next::text end,
          deadline_participant = case
            when v_next >= 10 then null
            when v_next % 2 = 0 then v_first
            when v_first = 'p1' then 'p2'
            else 'p1'
          end,
          deadline_pick_ordinal = case when v_next >= 10 then null else v_next end,
          deadline_fallback = null
      where id = p_room_id;
  elsif v_kind = 'reroll' then
    if v_room.phase <> 'drafting' or v_room.draft_state->>'first_picker' is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_first := v_room.draft_state->>'first_picker';
    v_turn := (p_payload->>'turnOrdinal')::integer;
    v_picker := case
      when v_turn % 2 = 0 then v_first
      when v_first = 'p1' then 'p2'
      else 'p1'
    end;
    if v_member.participant_id <> v_picker
      or v_turn <> coalesce((v_room.draft_state->>'turn_ordinal')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    v_active_offer := v_room.draft_state->>'active_offer_id';
    if v_active_offer is not null and v_active_offer <> p_payload->>'offerId' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    v_rerolls := coalesce(v_room.draft_state->'rerolls_used', '{}'::jsonb);
    if coalesce((v_rerolls->>v_member.participant_id)::integer, 0) >= 1 then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    v_rerolls := jsonb_set(v_rerolls, array[v_member.participant_id], '1'::jsonb, true);
    update public.havoc_multiplayer_rooms
      set draft_state = jsonb_set(
            jsonb_set(coalesce(draft_state, '{}'::jsonb), '{rerolls_used}', v_rerolls, true),
            '{active_offer_id}', 'null'::jsonb, true),
          deadline_fallback = null
      where id = p_room_id;
    delete from public.havoc_multiplayer_deadline_commitments
      where room_id = p_room_id
        and cursor = v_room.deadline_cursor
        and participant_id = v_member.participant_id;
  elsif v_kind = 'timeout-pick' then
    if v_room.phase <> 'drafting' or v_room.draft_state->>'first_picker' is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_first := v_room.draft_state->>'first_picker';
    v_turn := (p_payload->>'turnOrdinal')::integer;
    v_picker := case
      when v_turn % 2 = 0 then v_first
      when v_first = 'p1' then 'p2'
      else 'p1'
    end;
    if v_room.deadline_at is null or v_room.deadline_at > now() then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if v_room.deadline_cursor is null or v_room.deadline_participant is null
      or v_room.deadline_pick_ordinal is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> v_room.deadline_participant
      or v_member.participant_id <> v_picker
      or v_turn <> v_room.deadline_pick_ordinal
      or v_turn <> coalesce((v_room.draft_state->>'turn_ordinal')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if v_room.deadline_fallback is null or p_payload is distinct from v_room.deadline_fallback then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    select * into v_commitment from public.havoc_multiplayer_deadline_commitments
      where room_id = p_room_id
        and cursor = v_room.deadline_cursor
        and participant_id = v_room.deadline_participant
        and pick_ordinal = v_room.deadline_pick_ordinal;
    if not found or v_commitment.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    if p_command_id is distinct from
      ('timeout-' || v_room.deadline_cursor || '-' || v_room.deadline_pick_ordinal::text) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    v_active_offer := v_room.draft_state->>'active_offer_id';
    if v_active_offer is not null and v_active_offer <> p_payload->>'offerId' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_card_ids', '[]'::jsonb)) e
      where e = p_payload->>'cardId'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    v_claimed_cards := coalesce(v_room.draft_state->'claimed_card_ids', '[]'::jsonb)
      || to_jsonb(p_payload->>'cardId');
    v_next := v_turn + 1;
    update public.havoc_multiplayer_rooms
      set phase = case when v_next >= 10 then 'lineup-showdown' else phase end,
          draft_state = jsonb_set(
            jsonb_set(
              jsonb_set(coalesce(draft_state, '{}'::jsonb), '{claimed_card_ids}', v_claimed_cards, true),
              '{turn_ordinal}', to_jsonb(v_next), true),
            '{active_offer_id}', 'null'::jsonb, true),
          deadline_at = case when v_next >= 10 then null else now() + interval '60 seconds' end,
          deadline_cursor = case when v_next >= 10 then null else 't' || v_next::text end,
          deadline_participant = case
            when v_next >= 10 then null
            when v_next % 2 = 0 then v_first
            when v_first = 'p1' then 'p2'
            else 'p1'
          end,
          deadline_pick_ordinal = case when v_next >= 10 then null else v_next end,
          deadline_fallback = null
      where id = p_room_id;
  elsif v_kind = 'ready-next-game' then
    if v_room.phase not in ('lineup-showdown', 'preparing-game', 'game-results') or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    update public.havoc_multiplayer_room_members
      set next_game_ready = v_game, last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
    if v_room.phase <> 'preparing-game' then
      update public.havoc_multiplayer_rooms set phase = 'preparing-game' where id = p_room_id;
    end if;
  elsif v_kind = 'broadcast-start' then
    if v_room.phase <> 'preparing-game' or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    select count(*) into v_count from public.havoc_multiplayer_room_members
      where room_id = p_room_id and next_game_ready = v_game;
    if v_count < 2 then
      if coalesce((p_payload->>'auto')::boolean, false) is not true
        or v_room.updated_at > now() - interval '60 seconds' then
        return jsonb_build_object('accepted', false, 'rejectionCode', 'not-ready', 'revision', v_room.revision);
      end if;
      update public.havoc_multiplayer_room_members set next_game_ready = v_game where room_id = p_room_id;
    end if;
    update public.havoc_multiplayer_rooms
      set phase = 'broadcasting',
          broadcast = jsonb_build_object(
            'gameNumber', v_game,
            'startedAtIso', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'durationMs', 8000)
      where id = p_room_id;
    update public.havoc_multiplayer_room_members set next_game_ready = 0 where room_id = p_room_id;
  elsif v_kind = 'propose-result' then
    if v_room.phase not in ('broadcasting', 'game-results') or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    update public.havoc_multiplayer_rooms
      set phase = case when phase = 'broadcasting' then 'game-results' else phase end,
          result_digest = p_payload->>'resultDigest',
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              array['proposals'],
              coalesce(game_state->'proposals', '{}'::jsonb),
              true),
            array['proposals', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'winner', p_payload->>'winner',
              'inputDigest', p_payload->>'inputDigest',
              'resultDigest', p_payload->>'resultDigest',
              'tapeDigest', p_payload->>'tapeDigest'),
            true)
      where id = p_room_id;
  elsif v_kind = 'confirm-result' then
    if v_room.phase not in ('broadcasting', 'game-results') or v_room.series is null then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    v_game := (p_payload->>'gameNumber')::integer;
    if v_game <> coalesce((v_room.series->>'currentGameNumber')::integer, -1) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'turn', 'revision', v_room.revision);
    end if;
    if not exists (
      select 1 from public.havoc_multiplayer_room_commands c
      where c.room_id = p_room_id
        and c.payload->>'kind' = 'propose-result'
        and (c.payload->>'gameNumber')::integer = v_game
        and c.payload->>'inputDigest' = p_payload->>'inputDigest'
        and c.payload->>'resultDigest' = p_payload->>'resultDigest'
        and c.payload->>'tapeDigest' = p_payload->>'tapeDigest'
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move', 'revision', v_room.revision);
    end if;
    update public.havoc_multiplayer_rooms
      set phase = case when phase = 'broadcasting' then 'game-results' else phase end,
          game_state = jsonb_set(
            jsonb_set(
              coalesce(game_state, '{}'::jsonb),
              array['confirmations'],
              coalesce(game_state->'confirmations', '{}'::jsonb),
              true),
            array['confirmations', v_member.participant_id],
            jsonb_build_object(
              'gameNumber', v_game,
              'inputDigest', p_payload->>'inputDigest',
              'resultDigest', p_payload->>'resultDigest',
              'tapeDigest', p_payload->>'tapeDigest',
              'verified', (p_payload->>'verified')::boolean),
            true)
      where id = p_room_id;
    select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id;
    if v_room.game_state->'confirmations'->'p1'->>'gameNumber' = v_game::text
      and v_room.game_state->'confirmations'->'p2'->>'gameNumber' = v_game::text
      and v_room.game_state->'confirmations'->'p1'->>'inputDigest' = v_room.game_state->'confirmations'->'p2'->>'inputDigest'
      and v_room.game_state->'confirmations'->'p1'->>'resultDigest' = v_room.game_state->'confirmations'->'p2'->>'resultDigest'
      and v_room.game_state->'confirmations'->'p1'->>'tapeDigest' = v_room.game_state->'confirmations'->'p2'->>'tapeDigest'
      and v_room.game_state->'confirmations'->'p1'->>'verified' = 'true'
      and v_room.game_state->'confirmations'->'p2'->>'verified' = 'true' then
      v_winner := coalesce(
        v_room.game_state->'proposals'->'p1'->>'winner',
        v_room.game_state->'proposals'->'p2'->>'winner');
      v_series := v_room.series;
      if v_winner is not null then
        v_home := case
          when v_game in (1, 2, 5, 7) then v_series->>'homeParticipantId'
          when v_series->>'homeParticipantId' = 'p1' then 'p2'
          else 'p1'
        end;
        v_away := case when v_home = 'p1' then 'p2' else 'p1' end;
        v_p1 := coalesce((v_series->>'p1Wins')::integer, 0) + case when v_winner = 'p1' then 1 else 0 end;
        v_p2 := coalesce((v_series->>'p2Wins')::integer, 0) + case when v_winner = 'p2' then 1 else 0 end;
        v_series := jsonb_build_object(
          'homeParticipantId', v_series->>'homeParticipantId',
          'games', coalesce(v_series->'games', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
            'gameNumber', v_game,
            'homeParticipantId', v_home,
            'awayParticipantId', v_away,
            'status', 'verified',
            'winner', v_winner,
            'inputDigest', p_payload->>'inputDigest',
            'resultDigest', p_payload->>'resultDigest',
            'tapeDigest', p_payload->>'tapeDigest')),
          'p1Wins', v_p1,
          'p2Wins', v_p2,
          'currentGameNumber', case when v_p1 >= 4 or v_p2 >= 4 then null else v_game + 1 end,
          'champion', case when v_p1 >= 4 then 'p1' when v_p2 >= 4 then 'p2' else null end);
      else
        v_series := jsonb_build_object(
          'homeParticipantId', v_series->>'homeParticipantId',
          'games', coalesce(v_series->'games', '[]'::jsonb),
          'p1Wins', coalesce((v_series->>'p1Wins')::integer, 0),
          'p2Wins', coalesce((v_series->>'p2Wins')::integer, 0),
          'currentGameNumber', case when v_game >= 7 then null else v_game + 1 end,
          'champion', null);
      end if;
      if v_series->>'champion' is not null then
        update public.havoc_multiplayer_rooms
          set series = v_series,
              phase = 'championship',
              broadcast = null,
              game_state = '{}'::jsonb,
              result_digest = p_payload->>'resultDigest',
              confirmed_digest = p_payload->>'resultDigest',
              code = null,
              code_active = false,
              code_expires_at = null
          where id = p_room_id;
      else
        update public.havoc_multiplayer_rooms
          set series = v_series,
              phase = 'preparing-game',
              broadcast = null,
              game_state = '{}'::jsonb,
              confirmed_digest = p_payload->>'resultDigest'
          where id = p_room_id;
      end if;
    end if;
  elsif v_kind = 'rematch-request' then
    if v_room.phase <> 'championship' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
  elsif v_kind = 'rematch-confirm' then
    if v_room.phase <> 'championship' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if not exists (
      select 1 from public.havoc_multiplayer_room_commands c
      where c.room_id = p_room_id
        and c.payload->>'kind' = 'rematch-request'
        and c.actor_participant_id <> v_member.participant_id
    ) then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'not-ready', 'revision', v_room.revision);
    end if;
  elsif v_kind = 'leave' then
    update public.havoc_multiplayer_room_members set online = false, last_seen_at = now()
      where room_id = p_room_id and uid = auth.uid();
  elsif v_kind = 'remove-guest' then
    if v_room.phase <> 'lobby' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_room.revision);
    end if;
    if v_member.participant_id <> 'p1' then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    delete from public.havoc_multiplayer_room_members where room_id = p_room_id and participant_id = 'p2';
    loop
      v_code := public.havoc_multiplayer_random_code();
      begin
        update public.havoc_multiplayer_rooms
          set code = v_code, code_active = true, code_expires_at = now() + interval '15 minutes'
          where id = p_room_id;
        exit;
      exception when unique_violation then
        v_tries := v_tries + 1;
        if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
      end;
    end loop;
  end if;
  v_ordinal := v_room.command_count;
  begin
    insert into public.havoc_multiplayer_room_commands (room_id, command_id, ordinal, actor_participant_id, payload)
      values (p_room_id, p_command_id, v_ordinal, v_member.participant_id, p_payload);
  exception when unique_violation then
    select * into v_existing from public.havoc_multiplayer_room_commands
      where room_id = p_room_id and command_id = p_command_id limit 1;
    if v_existing.actor_participant_id is distinct from v_member.participant_id then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'membership', 'revision', v_room.revision);
    end if;
    if v_existing.payload is distinct from p_payload then
      return jsonb_build_object('accepted', false, 'rejectionCode', 'duplicate-command', 'revision', v_room.revision);
    end if;
    return jsonb_build_object('accepted', true, 'ordinal', v_existing.ordinal, 'revision', v_room.revision);
  end;
  update public.havoc_multiplayer_rooms
    set command_count = command_count + 1, revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'roomId', p_room_id,
    'commandId', p_command_id,
    'accepted', true,
    'rejectionCode', null,
    'ordinal', v_ordinal,
    'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.havoc_multiplayer_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_member public.havoc_multiplayer_room_members%rowtype;
  v_pick_ordinal integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if p_cursor is null or octet_length(p_cursor) < 1 or octet_length(p_cursor) > 128 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'payload-too-large');
  end if;
  if p_payload->>'kind' is distinct from 'timeout-pick'
    or p_payload->>'turnOrdinal' is null or (p_payload->>'turnOrdinal') !~ '^[0-9]{1,2}$'
    or p_payload->>'offerId' is null or (p_payload->>'offerId') !~ '^hvo-[0-9a-f]{32}$'
    or p_payload->>'cardId' is null or (p_payload->>'cardId') !~ '^hvc-[0-9a-f]{32}$' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  v_pick_ordinal := (p_payload->>'turnOrdinal')::integer;
  if v_pick_ordinal not between 0 and 9 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.phase <> 'drafting' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_participant is null or v_member.participant_id <> v_room.deadline_participant then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_cursor is null or p_cursor is distinct from v_room.deadline_cursor then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_pick_ordinal is null or v_pick_ordinal <> v_room.deadline_pick_ordinal then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'stale-revision',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  insert into public.havoc_multiplayer_deadline_commitments
    (room_id, cursor, participant_id, pick_ordinal, payload)
    values (p_room_id, v_room.deadline_cursor, v_member.participant_id, v_room.deadline_pick_ordinal, p_payload)
    on conflict (room_id, cursor, participant_id)
    do update set pick_ordinal = excluded.pick_ordinal, payload = excluded.payload, updated_at = now();
  update public.havoc_multiplayer_rooms
    set deadline_fallback = p_payload, revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'roomId', p_room_id,
    'stored', true,
    'accepted', true,
    'rejectionCode', null,
    'cursor', v_room.deadline_cursor,
    'participantId', v_member.participant_id,
    'pickOrdinal', v_room.deadline_pick_ordinal,
    'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.havoc_multiplayer_complete(p_room_id uuid, p_receipt_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_receipt jsonb;
  v_result_digest text;
  v_seats integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('completed', false, 'phase', v_room.phase);
  end if;
  if v_room.phase <> 'championship' then
    return jsonb_build_object('completed', false, 'rejectionCode', 'phase', 'phase', v_room.phase);
  end if;
  if p_receipt_id is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  select r.receipt into v_receipt
    from public.havoc_multiplayer_verification_receipts r
    where r.room_id = p_room_id and r.receipt_id = p_receipt_id
    limit 1;
  if not found then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  if (v_receipt->>'challenge') is distinct from public.havoc_multiplayer_verification_challenge(p_room_id) then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  v_result_digest := v_receipt->>'resultDigest';
  if v_result_digest is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  select count(distinct r.participant_id) into v_seats
    from public.havoc_multiplayer_verification_receipts r
    where r.room_id = p_room_id and r.receipt->>'resultDigest' = v_result_digest;
  if v_seats < 2 then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
  end if;
  update public.havoc_multiplayer_rooms
    set confirmed_digest = v_result_digest, updated_at = now()
    where id = p_room_id;
  update public.havoc_multiplayer_room_members set locked = true where room_id = p_room_id;
  return jsonb_build_object(
    'completed', true, 'phase', 'championship',
    'resultDigest', v_result_digest, 'receiptId', p_receipt_id);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
begin
  for v_room_id in
    select r.id
    from public.havoc_multiplayer_rooms r
    where r.phase = 'drafting'
      and r.deadline_at is not null
      and r.deadline_at <= now()
      and exists (
        select 1
        from public.havoc_multiplayer_deadline_commitments c
        where c.room_id = r.id
          and c.cursor = r.deadline_cursor
          and c.participant_id = r.deadline_participant
          and c.pick_ordinal = r.deadline_pick_ordinal
      )
  loop
    perform public.havoc_multiplayer_timeout_apply(v_room_id);
  end loop;
  delete from public.havoc_multiplayer_join_attempts where created_at < now() - interval '24 hours';
  update public.havoc_multiplayer_rooms set code = null, code_active = false, code_expires_at = null
    where code_active and code_expires_at is not null and code_expires_at < now();
  update public.havoc_multiplayer_rooms set phase = 'expired', updated_at = now()
    where phase not in ('championship', 'expired') and expires_at < now();
  delete from public.havoc_multiplayer_rooms where expires_at < now() - interval '24 hours';
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_fail(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_receipt_digests integer;
  v_conflicts integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('failed', v_room.phase = 'integrity-failed', 'phase', v_room.phase);
  end if;
  select count(distinct r.receipt->>'receiptDigest') into v_receipt_digests
    from public.havoc_multiplayer_verification_receipts r
    where r.room_id = p_room_id and r.receipt->>'receiptDigest' is not null;
  if v_receipt_digests >= 2 then
    update public.havoc_multiplayer_rooms
      set phase = 'integrity-failed', code_active = false, code = null,
          code_expires_at = null, updated_at = now()
      where id = p_room_id;
    return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
  end if;
  select count(*) into v_conflicts
    from public.havoc_multiplayer_room_commands p1
    join public.havoc_multiplayer_room_commands p2
      on p2.room_id = p1.room_id
      and p2.payload->>'kind' = 'propose-result'
      and p2.payload->>'gameNumber' = p1.payload->>'gameNumber'
      and p2.payload->>'resultDigest' <> p1.payload->>'resultDigest'
      and p2.actor_participant_id <> p1.actor_participant_id
    where p1.room_id = p_room_id
      and p1.payload->>'kind' = 'propose-result'
      and p1.payload->>'resultDigest' is not null;
  if v_conflicts > 0 then
    update public.havoc_multiplayer_rooms
      set phase = 'integrity-failed', code_active = false, code = null,
          code_expires_at = null, updated_at = now()
      where id = p_room_id;
    return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
  end if;
  if exists (
    select 1 from public.havoc_multiplayer_room_commands c
    where c.room_id = p_room_id and c.payload->>'kind' = 'confirm-result'
      and c.payload->>'verified' = 'false'
  ) then
    update public.havoc_multiplayer_rooms
      set phase = 'integrity-failed', code_active = false, code = null,
          code_expires_at = null, updated_at = now()
      where id = p_room_id;
    return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
  end if;
  return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_room.phase);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_first_picker(p_root_seed text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case
    when (('x' || substr(p_root_seed, 1, 2))::bit(8)::integer) % 2 = 0 then 'p1'
    else 'p2'
  end;
$$;



CREATE FUNCTION public.havoc_multiplayer_home_court(p_root_seed text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case
    when (('x' || substr(p_root_seed, 3, 2))::bit(8)::integer) % 2 = 0 then 'p1'
    else 'p2'
  end;
$$;



CREATE FUNCTION public.havoc_multiplayer_is_member(p_room_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.havoc_multiplayer_room_members m
    where m.room_id = p_room_id and m.uid = auth.uid()
  );
$$;



CREATE FUNCTION public.havoc_multiplayer_leave(p_room_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_updated integer;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  update public.havoc_multiplayer_room_members set online = false, last_seen_at = now()
    where room_id = p_room_id and uid = auth.uid();
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  update public.havoc_multiplayer_rooms set revision = revision + 1, updated_at = now() where id = p_room_id;
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_random_code() RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.fixed_five_random_code();
$$;



CREATE FUNCTION public.havoc_multiplayer_rematch(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_caller_seat text;
  v_new_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
  v_existing_code text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
  select participant_id into v_caller_seat from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if v_room.phase <> 'championship' then
    raise exception 'phase' using errcode = 'P0001';
  end if;
  if v_room.successor_room_id is not null then
    select code into v_existing_code from public.havoc_multiplayer_rooms
      where id = v_room.successor_room_id limit 1;
    if found then
      return jsonb_build_object('room_id', v_room.successor_room_id, 'code', v_existing_code);
    end if;
  end if;
  select count(*) into v_recent from public.havoc_multiplayer_rooms
    where created_at > now() - interval '1 minute'
    and id in (select room_id from public.havoc_multiplayer_room_members where uid = auth.uid());
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  if not public.havoc_multiplayer_versions_valid(v_room.versions) then
    raise exception 'invalid versions' using errcode = '22023';
  end if;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  loop
    v_code := public.havoc_multiplayer_random_code();
    begin
      insert into public.havoc_multiplayer_rooms (versions, variant, root_seed, code, code_active, code_expires_at, phase)
        values (v_room.versions, v_room.variant, v_seed, v_code, true, now() + interval '15 minutes', 'lobby')
        returning id into v_new_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  insert into public.havoc_multiplayer_room_members (room_id, uid, participant_id)
    values (v_new_id, auth.uid(), v_caller_seat)
    on conflict (room_id, participant_id) do nothing;
  update public.havoc_multiplayer_rooms set successor_room_id = v_new_id, updated_at = now() where id = p_room_id;
  return jsonb_build_object('room_id', v_new_id, 'code', v_code);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_room_create(p_versions jsonb, p_variant text DEFAULT 'standard'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
begin
  if p_variant is null or p_variant not in ('standard', 'curated') then
    raise exception 'invalid-variant' using errcode = '22023';
  end if;
  if not public.havoc_multiplayer_versions_valid(p_versions) then
    raise exception 'invalid versions' using errcode = '22023';
  end if;
  perform multiplayer_private.require_actor();
  perform multiplayer_private.record_attempt('havoc', 'create', 60, false);
  select count(*) into v_recent from public.havoc_multiplayer_rooms
    where created_at > now() - interval '1 minute'
    and id in (select room_id from public.havoc_multiplayer_room_members where uid = auth.uid());
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  loop
    v_code := public.havoc_multiplayer_random_code();
    begin
      insert into public.havoc_multiplayer_rooms (versions, variant, root_seed, code, code_active, code_expires_at, phase)
        values (p_versions, p_variant, v_seed, v_code, true, now() + interval '15 minutes', 'lobby')
        returning id into v_room_id;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  insert into public.havoc_multiplayer_room_members (room_id, uid, participant_id)
    values (v_room_id, auth.uid(), 'p1');
  return jsonb_build_object('room_id', v_room_id, 'code', v_code);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_room_join(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_count integer;
  v_seat text;
  v_inserted integer;
begin
  perform multiplayer_private.validate_code(p_code);
  perform multiplayer_private.require_actor();
  select * into v_room from public.havoc_multiplayer_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1 for update;
  if not found then
    raise exception 'invalid-code' using errcode = 'P0001';
  end if;
  if v_room.phase = 'expired' then
    raise exception 'code-expired' using errcode = 'P0001';
  end if;
  select participant_id into v_seat from public.havoc_multiplayer_room_members
    where room_id = v_room.id and uid = auth.uid() limit 1;
  if found then
    update public.havoc_multiplayer_room_members set online = true, last_seen_at = now()
      where room_id = v_room.id and uid = auth.uid();
    update public.havoc_multiplayer_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
    return jsonb_build_object('room_id', v_room.id, 'participant_id', v_seat);
  end if;
  select count(*) into v_count from public.havoc_multiplayer_room_members where room_id = v_room.id;
  if v_count >= 2 then
    raise exception 'room-full' using errcode = 'P0001';
  end if;
  insert into public.havoc_multiplayer_room_members (room_id, uid, participant_id)
    values (v_room.id, auth.uid(), 'p2')
    on conflict (room_id, participant_id) do nothing;
  get diagnostics v_inserted = row_count;
  select participant_id into v_seat from public.havoc_multiplayer_room_members
    where room_id = v_room.id and uid = auth.uid() limit 1;
  if not found or v_seat <> 'p2' then
    raise exception 'room-full' using errcode = 'P0001';
  end if;
  if v_inserted > 0 then
    update public.havoc_multiplayer_rooms set revision = revision + 1, updated_at = now() where id = v_room.id;
  end if;
  insert into public.havoc_multiplayer_join_attempts (uid, code) values (auth.uid(), p_code);
  return jsonb_build_object('room_id', v_room.id, 'participant_id', 'p2');
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_room_preview(p_code text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
begin
  perform multiplayer_private.validate_code(p_code);
  perform multiplayer_private.require_actor();
  perform multiplayer_private.record_attempt('havoc', p_code, 60, false);
  select * into v_room from public.havoc_multiplayer_rooms
    where code = p_code and code_active and code_expires_at > now() limit 1;
  if not found then
    raise exception 'invalid-code' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'room_id', v_room.id,
    'phase', v_room.phase,
    'revision', v_room.revision,
    'versions', v_room.versions,
    'variant', v_room.variant,
    'expires_at', v_room.expires_at,
    'created_at', v_room.created_at);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_timeout_apply(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_commitment public.havoc_multiplayer_deadline_commitments%rowtype;
  v_command_id text;
  v_ordinal integer;
  v_pick_ordinal integer;
  v_next integer;
  v_first text;
  v_claimed_cards jsonb;
begin
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'authorization');
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.phase <> 'drafting' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_at is null or v_room.deadline_at > now() then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'not-due',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  if v_room.deadline_cursor is null or v_room.deadline_participant is null
    or v_room.deadline_pick_ordinal is null then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'no-commitment',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  select * into v_commitment from public.havoc_multiplayer_deadline_commitments
    where room_id = p_room_id
      and cursor = v_room.deadline_cursor
      and participant_id = v_room.deadline_participant
      and pick_ordinal = v_room.deadline_pick_ordinal;
  if not found then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'no-commitment',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  v_command_id := 'timeout-' || v_room.deadline_cursor || '-' || v_room.deadline_pick_ordinal::text;
  select ordinal into v_ordinal from public.havoc_multiplayer_room_commands
    where room_id = p_room_id and command_id = v_command_id limit 1;
  if found then
    return jsonb_build_object(
      'roomId', p_room_id, 'accepted', true, 'rejectionCode', null,
      'commandId', v_command_id, 'ordinal', v_ordinal, 'revision', v_room.revision,
      'cursor', v_room.deadline_cursor, 'participantId', v_room.deadline_participant,
      'pickOrdinal', v_room.deadline_pick_ordinal);
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(coalesce(v_room.draft_state->'claimed_card_ids', '[]'::jsonb)) e
    where e = v_commitment.payload->>'cardId'
  ) then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'claim-taken',
      'roomId', p_room_id, 'revision', v_room.revision);
  end if;
  v_first := coalesce(v_room.draft_state->>'first_picker', 'p1');
  v_pick_ordinal := v_room.deadline_pick_ordinal;
  v_claimed_cards := coalesce(v_room.draft_state->'claimed_card_ids', '[]'::jsonb)
    || to_jsonb(v_commitment.payload->>'cardId');
  v_next := v_pick_ordinal + 1;
  v_ordinal := v_room.command_count;
  insert into public.havoc_multiplayer_room_commands (room_id, command_id, ordinal, actor_participant_id, payload)
    values (p_room_id, v_command_id, v_ordinal, v_room.deadline_participant, v_commitment.payload);
  update public.havoc_multiplayer_rooms
    set command_count = command_count + 1,
        revision = revision + 1,
        updated_at = now(),
        phase = case when v_next >= 10 then 'lineup-showdown' else phase end,
        draft_state = jsonb_set(
          jsonb_set(
            jsonb_set(coalesce(draft_state, '{}'::jsonb), '{claimed_card_ids}', v_claimed_cards, true),
            '{turn_ordinal}', to_jsonb(v_next), true),
          '{active_offer_id}', 'null'::jsonb, true),
        deadline_at = case when v_next >= 10 then null else now() + interval '60 seconds' end,
        deadline_cursor = case when v_next >= 10 then null else 't' || v_next::text end,
        deadline_participant = case
          when v_next >= 10 then null
          when v_next % 2 = 0 then v_first
          when v_first = 'p1' then 'p2'
          else 'p1'
        end,
        deadline_pick_ordinal = case when v_next >= 10 then null else v_next end,
        deadline_fallback = null
    where id = p_room_id;
  return jsonb_build_object(
    'roomId', p_room_id, 'accepted', true, 'rejectionCode', null,
    'commandId', v_command_id, 'ordinal', v_ordinal, 'revision', v_room.revision + 1,
    'cursor', v_room.deadline_cursor, 'participantId', v_room.deadline_participant,
    'pickOrdinal', v_room.deadline_pick_ordinal);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_timeout_resolve(p_room_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  return public.havoc_multiplayer_timeout_apply(p_room_id);
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_verification_challenge(p_room_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_log text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid()
  ) then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  select coalesce(
    string_agg(
      c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text,
      E'\n' order by c.ordinal
    ), '')
    into v_log
    from public.havoc_multiplayer_room_commands c
    where c.room_id = p_room_id;
  return encode(
    extensions.digest(
      'havoc-multiplayer-challenge-v1|' || p_room_id::text || '|' || v_room.root_seed || '|'
        || v_room.versions::text || '|' || v_log,
      'sha256'
    ),
    'hex'
  );
end;
$$;



CREATE FUNCTION public.havoc_multiplayer_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_room public.havoc_multiplayer_rooms%rowtype;
  v_member public.havoc_multiplayer_room_members%rowtype;
  v_command_ids jsonb;
  v_result_digest text;
begin
  if auth.uid() is null then
    raise exception 'anonymous session required' using errcode = '28000';
  end if;
  select * into v_room from public.havoc_multiplayer_rooms where id = p_room_id for update;
  if not found then
    raise exception 'authorization' using errcode = 'P0001';
  end if;
  select * into v_member from public.havoc_multiplayer_room_members
    where room_id = p_room_id and uid = auth.uid() limit 1;
  if not found then
    raise exception 'membership' using errcode = 'P0001';
  end if;
  if p_receipt_id is null or octet_length(p_receipt_id) < 1 or octet_length(p_receipt_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  if p_receipt is null or jsonb_typeof(p_receipt) is distinct from 'object' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  if v_room.phase in ('integrity-failed', 'expired') then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'revision', v_room.revision);
  end if;
  if v_room.phase <> 'championship' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase',
      'revision', v_room.revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_room.revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'challenge') is distinct from public.havoc_multiplayer_verification_challenge(p_room_id) then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  v_result_digest := p_receipt->>'resultDigest';
  if v_result_digest is null or v_result_digest !~* '^[0-9a-f]{32}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  if (p_receipt->>'receiptDigest') is null
    or (p_receipt->>'receiptDigest') !~* '^[0-9a-f]{64}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  select coalesce(jsonb_agg(c.command_id order by c.ordinal), '[]'::jsonb)
    into v_command_ids
    from public.havoc_multiplayer_room_commands c
    where c.room_id = p_room_id;
  if p_receipt->'commandIds' is distinct from v_command_ids then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  if jsonb_typeof(p_receipt->'gameSeeds') is distinct from 'array' then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  if jsonb_array_length(p_receipt->'gameSeeds') < 1 then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'illegal-move',
      'revision', v_room.revision);
  end if;
  insert into public.havoc_multiplayer_verification_receipts
    (room_id, participant_id, receipt_id, receipt)
    values (p_room_id, v_member.participant_id, p_receipt_id, p_receipt)
    on conflict (room_id, participant_id)
    do update set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
  update public.havoc_multiplayer_rooms
    set revision = revision + 1, updated_at = now()
    where id = p_room_id;
  return jsonb_build_object(
    'accepted', true, 'rejectionCode', null,
    'receiptId', p_receipt_id, 'revision', v_room.revision + 1);
end;
$_$;



CREATE FUNCTION public.havoc_multiplayer_versions_valid(p_versions jsonb) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select case
    when p_versions is null or jsonb_typeof(p_versions) is distinct from 'object' then false
    when not (p_versions ?& array[
      'schemaVersion', 'engineVersion', 'rulesVersion', 'mutationCatalogVersion',
      'profileVersion', 'dataVersion', 'catalogVersion', 'catalogHash',
      'profileHash', 'multiplayerVersion']) then false
    when exists (
      select 1 from jsonb_each_text(p_versions) e
      where e.value is null or length(e.value) < 1 or length(e.value) > 64
    ) then false
    when (p_versions->>'catalogHash') !~ '^[0-9a-f]{64}$' then false
    when (p_versions->>'profileHash') !~ '^[0-9a-f]{64}$' then false
    else not exists (
      select 1
      from public.havoc_multiplayer_server_versions sv
      where (p_versions->>sv.key) is distinct from sv.value
    )
  end;
$_$;



CREATE FUNCTION public.multiplayer_lobby_command(p_command jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_kind text := p_command->>'kind';
  v_lobby public.multiplayer_lobbies%rowtype;
  v_id uuid;
  v_created jsonb;
  v_settings jsonb := p_command->'settings';
  v_game_kind text;
  v_room_id uuid;
  v_code text := p_command->>'code';
  v_count integer;
  v_candidate text;
  v_status jsonb;
begin
  perform multiplayer_private.require_actor('P0001');
  if p_command is null or jsonb_typeof(p_command) <> 'object' then raise exception 'invalid-command'; end if;
  if octet_length(p_command::text) > 32768 then raise exception 'payload-too-large'; end if;
  if v_kind in ('create', 'join', 'preview') then
    perform multiplayer_private.record_attempt('fixed-five', coalesce(v_code, v_kind), 90, true);
  end if;
  if v_kind = 'create' then
    delete from public.multiplayer_lobbies where expires_at <= now();
    select count(*) into v_count from public.multiplayer_lobbies where host_uid = auth.uid();
    if v_count >= 20 then raise exception 'rate-limit'; end if;
    insert into public.multiplayer_lobbies(code, host_uid)
      values(public.fixed_five_random_code(), auth.uid()) returning id into v_id;
    return public.multiplayer_lobby_snapshot(v_id);
  elsif v_kind in ('join', 'preview') then
    perform multiplayer_private.validate_code(v_code);
    select * into v_lobby from public.multiplayer_lobbies where code = v_code for update;
    if not found then
      v_count := 0;
      foreach v_candidate in array array['fixed-five', 'draft-duel', 'havoc', 'cap-rush'] loop
        v_created := multiplayer_private.dispatch(v_candidate, 'lookup', null, jsonb_build_object('code', v_code));
        if v_created is not null then v_count := v_count + 1; v_game_kind := v_candidate; end if;
      end loop;
      if v_count <> 1 then raise exception 'invalid-code'; end if;
      v_created := multiplayer_private.dispatch(v_game_kind, v_kind, null, jsonb_build_object('code', v_code));
      return jsonb_build_object('legacy', true, 'gameKind', v_game_kind, 'gameRoomId', v_created->>'room_id');
    end if;
    if v_lobby.expires_at <= now() then raise exception 'code-expired'; end if;
    if v_kind = 'preview' then
      return jsonb_build_object('legacy', false, 'code', v_lobby.code, 'guestJoined', v_lobby.guest_uid is not null);
    end if;
    if auth.uid() <> v_lobby.host_uid and auth.uid() is distinct from v_lobby.guest_uid then
      if v_lobby.guest_uid is not null then raise exception 'room-full'; end if;
      v_status := multiplayer_private.dispatch(v_lobby.game_kind, 'status', v_lobby.game_room_id);
      if v_status->>'phase' not in ('lobby', 'completed', 'championship', 'integrity-failed', 'expired') then raise exception 'room-full'; end if;
      update public.multiplayer_lobbies set guest_uid = auth.uid(), revision = revision + 1 where id = v_lobby.id;
      perform multiplayer_private.dispatch(v_lobby.game_kind, 'seat-guest', v_lobby.game_room_id, jsonb_build_object('uid', auth.uid()));
    end if;
    return public.multiplayer_lobby_snapshot(v_lobby.id);
  end if;
  select * into v_lobby from public.multiplayer_lobbies where id = (p_command->>'lobbyId')::uuid for update;
  if not found then raise exception 'membership'; end if;
  v_created := public.multiplayer_lobby_snapshot(v_lobby.id);
  if v_kind = 'get' then return v_created; end if;
  if v_kind = 'leave' then
    if auth.uid() = v_lobby.host_uid then
      delete from public.multiplayer_lobbies where id = v_lobby.id;
    else
      update public.multiplayer_lobbies set guest_uid = null, revision = revision + 1 where id = v_lobby.id;
    end if;
    return jsonb_build_object('left', true);
  end if;
  if v_kind = 'remove-guest' then
    if auth.uid() <> v_lobby.host_uid then raise exception 'authorization'; end if;
    if v_lobby.game_kind is null then v_code := public.fixed_five_random_code();
    else
      v_created := multiplayer_private.dispatch(v_lobby.game_kind, 'remove-guest', v_lobby.game_room_id);
      v_code := v_created->>'code';
    end if;
    update public.multiplayer_lobbies set guest_uid = null, code = v_code, revision = revision + 1 where id = v_lobby.id;
    return public.multiplayer_lobby_snapshot(v_lobby.id);
  end if;
  if v_kind <> 'start' then raise exception 'invalid-command'; end if;
  if auth.uid() <> v_lobby.host_uid then raise exception 'authorization'; end if;
  if (p_command->>'expectedRevision')::integer is distinct from v_lobby.revision then raise exception 'stale-revision'; end if;
  if not (v_created->>'canStart')::boolean then raise exception 'game-in-progress'; end if;
  v_game_kind := v_settings->>'gameKind';
  v_created := multiplayer_private.dispatch(v_game_kind, 'create', null, v_settings);
  v_room_id := (v_created->>'room_id')::uuid;
  perform multiplayer_private.dispatch('fixed-five', 'deactivate', v_lobby.game_room_id);
  perform multiplayer_private.dispatch('draft-duel', 'deactivate', v_lobby.game_room_id);
  perform multiplayer_private.dispatch('havoc', 'deactivate', v_lobby.game_room_id);
  perform multiplayer_private.dispatch('cap-rush', 'deactivate', v_lobby.game_room_id);
  perform multiplayer_private.dispatch(v_game_kind, 'set-invitation', v_room_id, jsonb_build_object('code', v_lobby.code, 'expiresAt', v_lobby.expires_at));
  perform multiplayer_private.dispatch(v_game_kind, 'transfer-guest', v_room_id, jsonb_build_object('uid', v_lobby.guest_uid));
  update public.multiplayer_lobbies set game_kind = v_game_kind, game_room_id = v_room_id,
    revision = revision + 1 where id = v_lobby.id;
  return public.multiplayer_lobby_snapshot(v_lobby.id);
end $$;



CREATE FUNCTION public.multiplayer_lobby_snapshot(p_lobby_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_lobby public.multiplayer_lobbies%rowtype; v_phase text; v_expiry timestamptz; v_status jsonb;
begin
  select * into v_lobby from public.multiplayer_lobbies where id = p_lobby_id;
  if auth.uid() is null or not found or
    (auth.uid() <> v_lobby.host_uid and auth.uid() is distinct from v_lobby.guest_uid) then
    raise exception 'membership';
  end if;
  if v_lobby.expires_at <= now() then raise exception 'code-expired'; end if;
  v_status := multiplayer_private.dispatch(v_lobby.game_kind, 'status', v_lobby.game_room_id);
  v_phase := v_status->>'phase';
  v_expiry := (v_status->>'expires_at')::timestamptz;
  return jsonb_build_object(
    'id', v_lobby.id, 'code', v_lobby.code, 'revision', v_lobby.revision,
    'participantId', case when auth.uid() = v_lobby.host_uid then 'p1' else 'p2' end,
    'guestJoined', v_lobby.guest_uid is not null,
    'gameKind', v_lobby.game_kind, 'gameRoomId', v_lobby.game_room_id,
    'canStart', v_phase is null or v_phase in ('completed', 'championship', 'integrity-failed', 'expired') or v_expiry <= now()
  );
end $$;



CREATE FUNCTION public.multiplayer_room_protocol_version() RETURNS smallint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ select multiplayer_private.required_room_protocol_version() $$;



CREATE FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer DEFAULT '-1'::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  raise exception 'unsupported-protocol'
    using detail = jsonb_build_object('reason', 'unsupported-version', 'required', 2)::text,
    hint = 'Reload the page to update, then start a new room.';
end;
$$;



CREATE FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer DEFAULT '-1'::integer, p_protocol_version smallint DEFAULT NULL::smallint) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_result jsonb;
begin
  if (select auth.uid()) is null then raise exception 'authorization'; end if;
  if p_after_ordinal is null or p_after_ordinal < -1 then raise exception 'invalid-ordinal'; end if;
  perform multiplayer_private.assert_room_protocol(p_mode, p_room_id, p_protocol_version);
  case p_mode
    when 'fixed-five' then
      select jsonb_build_object(
        'room', to_jsonb(r),
        'members', (select coalesce(jsonb_agg(to_jsonb(m) order by m.participant_id), '[]'::jsonb) from public.fixed_five_room_members m where m.room_id = r.id),
        'commands', (select coalesce(jsonb_agg(to_jsonb(c) order by c.ordinal), '[]'::jsonb) from public.fixed_five_room_commands c where c.room_id = r.id and c.ordinal > p_after_ordinal)
      ) into v_result
      from public.fixed_five_rooms r
      where r.id = p_room_id and public.fixed_five_is_member(r.id);
    when 'draft-duel' then
      select jsonb_build_object(
        'room', to_jsonb(r),
        'members', (select coalesce(jsonb_agg(to_jsonb(m) order by m.participant_id), '[]'::jsonb) from public.draft_duel_room_members m where m.room_id = r.id),
        'commands', (select coalesce(jsonb_agg(to_jsonb(c) order by c.ordinal), '[]'::jsonb) from public.draft_duel_room_commands c where c.room_id = r.id and c.ordinal > p_after_ordinal)
      ) into v_result
      from public.draft_duel_rooms r
      where r.id = p_room_id and public.draft_duel_is_member(r.id);
    when 'havoc' then
      select jsonb_build_object(
        'room', to_jsonb(r),
        'members', (select coalesce(jsonb_agg(to_jsonb(m) order by m.participant_id), '[]'::jsonb) from public.havoc_multiplayer_room_members m where m.room_id = r.id),
        'commands', (select coalesce(jsonb_agg(to_jsonb(c) order by c.ordinal), '[]'::jsonb) from public.havoc_multiplayer_room_commands c where c.room_id = r.id and c.ordinal > p_after_ordinal)
      ) into v_result
      from public.havoc_multiplayer_rooms r
      where r.id = p_room_id and public.havoc_multiplayer_is_member(r.id);
    when 'cap-rush' then
      select jsonb_build_object(
        'room', to_jsonb(r),
        'members', (select coalesce(jsonb_agg(to_jsonb(m) order by m.participant_id), '[]'::jsonb) from public.cap_rush_multiplayer_room_members m where m.room_id = r.id),
        'commands', (select coalesce(jsonb_agg(to_jsonb(c) order by c.ordinal), '[]'::jsonb) from public.cap_rush_multiplayer_room_commands c where c.room_id = r.id and c.ordinal > p_after_ordinal)
      ) into v_result
      from public.cap_rush_multiplayer_rooms r
      where r.id = p_room_id and public.cap_rush_multiplayer_is_member(r.id);
    else raise exception 'invalid-mode';
  end case;
  if v_result is null then raise exception 'authorization'; end if;
  return v_result;
end;
$$;



CREATE FUNCTION public.multiplayer_verify_rematch(p_kind text, p_previous_room_id uuid, p_room_id uuid, p_protocol_version integer) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_required integer := multiplayer_private.required_room_protocol_version();
  v_previous_successor_id uuid;
  v_previous_protocol smallint;
  v_successor_protocol smallint;
  v_previous_members uuid[];
  v_successor_members uuid[];
  v_previous_member_count integer;
  v_successor_member_count integer;
  v_confirmed boolean := false;
begin
  if v_uid is null
    or p_kind is null
    or p_previous_room_id is null
    or p_room_id is null
    or p_protocol_version is null
    or p_previous_room_id = p_room_id
    or p_protocol_version <> v_required
    or p_kind not in ('draft-duel', 'havoc') then
    return false;
  end if;

  if p_kind = 'draft-duel' then
    select r.successor_room_id, r.room_protocol_version
      into v_previous_successor_id, v_previous_protocol
      from public.draft_duel_rooms r
      where r.id = p_previous_room_id;
    if not found then
      return false;
    end if;

    select r.room_protocol_version
      into v_successor_protocol
      from public.draft_duel_rooms r
      where r.id = p_room_id;
    if not found then
      return false;
    end if;

    select count(*), array_agg(m.uid order by m.uid)
      into v_previous_member_count, v_previous_members
      from public.draft_duel_room_members m
      where m.room_id = p_previous_room_id;

    select count(*), array_agg(m.uid order by m.uid)
      into v_successor_member_count, v_successor_members
      from public.draft_duel_room_members m
      where m.room_id = p_room_id;

    select exists (
      select 1
      from public.draft_duel_room_commands c
      where c.room_id = p_previous_room_id
        and c.payload->>'kind' = 'rematch-confirm'
        and exists (
          select 1
          from public.draft_duel_room_commands r
          where r.room_id = c.room_id
            and r.payload->>'kind' = 'rematch-request'
            and r.actor_participant_id <> c.actor_participant_id
            and r.ordinal < c.ordinal
        )
    )
    into v_confirmed;
  elsif p_kind = 'havoc' then
    select r.successor_room_id, r.room_protocol_version
      into v_previous_successor_id, v_previous_protocol
      from public.havoc_multiplayer_rooms r
      where r.id = p_previous_room_id;
    if not found then
      return false;
    end if;

    select r.room_protocol_version
      into v_successor_protocol
      from public.havoc_multiplayer_rooms r
      where r.id = p_room_id;
    if not found then
      return false;
    end if;

    select count(*), array_agg(m.uid order by m.uid)
      into v_previous_member_count, v_previous_members
      from public.havoc_multiplayer_room_members m
      where m.room_id = p_previous_room_id;

    select count(*), array_agg(m.uid order by m.uid)
      into v_successor_member_count, v_successor_members
      from public.havoc_multiplayer_room_members m
      where m.room_id = p_room_id;

    select exists (
      select 1
      from public.havoc_multiplayer_room_commands c
      where c.room_id = p_previous_room_id
        and c.payload->>'kind' = 'rematch-confirm'
        and exists (
          select 1
          from public.havoc_multiplayer_room_commands r
          where r.room_id = c.room_id
            and r.payload->>'kind' = 'rematch-request'
            and r.actor_participant_id <> c.actor_participant_id
            and r.ordinal < c.ordinal
        )
    )
    into v_confirmed;
  else
    return false;
  end if;

  if v_previous_successor_id is distinct from p_room_id
    or v_previous_protocol is distinct from v_required::smallint
    or v_successor_protocol is distinct from v_required::smallint
    or v_previous_member_count <> 2
    or v_successor_member_count <> 2
    or v_previous_members is distinct from v_successor_members
    or not (v_uid = any (v_previous_members))
    or not (v_uid = any (v_successor_members))
    or not v_confirmed then
    return false;
  end if;

  return true;
end;
$$;



SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.cap_rush_multiplayer_join_attempts (
    id bigint NOT NULL,
    uid uuid NOT NULL,
    code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);



CREATE SEQUENCE public.cap_rush_multiplayer_join_attempts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;



ALTER SEQUENCE public.cap_rush_multiplayer_join_attempts_id_seq OWNED BY public.cap_rush_multiplayer_join_attempts.id;


CREATE TABLE public.cap_rush_multiplayer_room_commands (
    room_id uuid NOT NULL,
    command_id text NOT NULL,
    ordinal integer NOT NULL,
    actor_participant_id text NOT NULL,
    payload jsonb NOT NULL,
    accepted_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cap_rush_multiplayer_room_commands_actor_participant_id_check CHECK ((actor_participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT cap_rush_multiplayer_room_commands_ordinal_check CHECK ((ordinal >= 0))
);

ALTER TABLE ONLY public.cap_rush_multiplayer_room_commands REPLICA IDENTITY FULL;



CREATE TABLE public.cap_rush_multiplayer_room_members (
    room_id uuid NOT NULL,
    uid uuid NOT NULL,
    participant_id text NOT NULL,
    display_name text DEFAULT 'Player'::text NOT NULL,
    online boolean DEFAULT true NOT NULL,
    last_seen_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cap_rush_multiplayer_room_members_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.cap_rush_multiplayer_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text,
    code_active boolean DEFAULT true NOT NULL,
    code_expires_at timestamp with time zone,
    variant text NOT NULL,
    settings jsonb NOT NULL,
    root_seed text NOT NULL,
    phase text DEFAULT 'lobby'::text NOT NULL,
    revision integer DEFAULT 0 NOT NULL,
    command_count integer DEFAULT 0 NOT NULL,
    state jsonb,
    state_digest text,
    deadline jsonb,
    result_digest text,
    confirmed_digest text,
    successor_room_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    room_protocol_version smallint DEFAULT 2 NOT NULL,
    CONSTRAINT cap_rush_multiplayer_rooms_code_check CHECK ((code ~ '^\d{4}$'::text)),
    CONSTRAINT cap_rush_multiplayer_rooms_variant_check CHECK ((variant = ANY (ARRAY['clash'::text, 'roulette'::text])))
);

ALTER TABLE ONLY public.cap_rush_multiplayer_rooms REPLICA IDENTITY FULL;



CREATE TABLE public.cap_rush_multiplayer_verification_receipts (
    room_id uuid NOT NULL,
    participant_id text NOT NULL,
    receipt_id text NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cap_rush_multiplayer_verification_receipts_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.draft_duel_deadline_commitments (
    room_id uuid NOT NULL,
    cursor text NOT NULL,
    participant_id text NOT NULL,
    pick_ordinal integer NOT NULL,
    payload jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT draft_duel_deadline_commitments_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT draft_duel_deadline_commitments_pick_ordinal_check CHECK ((pick_ordinal >= 0))
);



CREATE TABLE public.draft_duel_join_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    uid uuid,
    code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);



CREATE TABLE public.draft_duel_room_commands (
    room_id uuid NOT NULL,
    command_id text NOT NULL,
    ordinal integer NOT NULL,
    actor_participant_id text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT draft_duel_room_commands_actor_participant_id_check CHECK ((actor_participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT draft_duel_room_commands_ordinal_check CHECK ((ordinal >= 0))
);

ALTER TABLE ONLY public.draft_duel_room_commands REPLICA IDENTITY FULL;



CREATE TABLE public.draft_duel_room_members (
    room_id uuid NOT NULL,
    uid uuid NOT NULL,
    participant_id text NOT NULL,
    online boolean DEFAULT true NOT NULL,
    ready boolean DEFAULT false NOT NULL,
    next_game_ready smallint DEFAULT 0 NOT NULL,
    locked boolean DEFAULT false NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT draft_duel_room_members_next_game_ready_check CHECK (((next_game_ready >= 0) AND (next_game_ready <= 7))),
    CONSTRAINT draft_duel_room_members_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.draft_duel_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text,
    code_active boolean DEFAULT true NOT NULL,
    code_expires_at timestamp with time zone,
    fairness text NOT NULL,
    presentation text NOT NULL,
    room_schema_version smallint DEFAULT 1 NOT NULL,
    room_protocol_version smallint DEFAULT 2 NOT NULL,
    versions jsonb NOT NULL,
    root_seed text NOT NULL,
    phase text DEFAULT 'lobby'::text NOT NULL,
    revision integer DEFAULT 0 NOT NULL,
    command_count integer DEFAULT 0 NOT NULL,
    digest text,
    result_digest text,
    confirmed_digest text,
    successor_room_id uuid,
    deadline_at timestamp with time zone,
    deadline_cursor text,
    deadline_participant text,
    deadline_fallback jsonb,
    deadline_pick_ordinal integer,
    draft_state jsonb DEFAULT '{}'::jsonb NOT NULL,
    series jsonb,
    broadcast jsonb,
    game_state jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    CONSTRAINT draft_duel_rooms_code_check CHECK (((code IS NULL) OR (code ~ '^[0-9]{4}$'::text))),
    CONSTRAINT draft_duel_rooms_deadline_participant_check CHECK (((deadline_participant IS NULL) OR (deadline_participant = ANY (ARRAY['p1'::text, 'p2'::text])))),
    CONSTRAINT draft_duel_rooms_fairness_check CHECK ((fairness = ANY (ARRAY['fair'::text, 'unfair'::text]))),
    CONSTRAINT draft_duel_rooms_phase_check CHECK ((phase = ANY (ARRAY['lobby'::text, 'drafting'::text, 'lineup-showdown'::text, 'preparing-game'::text, 'broadcasting'::text, 'game-results'::text, 'championship'::text, 'integrity-failed'::text, 'expired'::text]))),
    CONSTRAINT draft_duel_rooms_presentation_check CHECK ((presentation = ANY (ARRAY['ratings'::text, 'ball-knowledge'::text])))
);

ALTER TABLE ONLY public.draft_duel_rooms REPLICA IDENTITY FULL;



CREATE TABLE public.draft_duel_server_versions (
    key text NOT NULL,
    value text NOT NULL
);



CREATE TABLE public.draft_duel_verification_receipts (
    room_id uuid NOT NULL,
    participant_id text NOT NULL,
    receipt_id text NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT draft_duel_verification_receipts_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.fixed_five_deadline_commitments (
    room_id uuid NOT NULL,
    cursor text NOT NULL,
    participant_id text NOT NULL,
    pick_ordinal integer NOT NULL,
    payload jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fixed_five_deadline_commitments_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT fixed_five_deadline_commitments_pick_ordinal_check CHECK ((pick_ordinal >= 0))
);



CREATE TABLE public.fixed_five_join_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    uid uuid,
    code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);



CREATE TABLE public.fixed_five_room_commands (
    room_id uuid NOT NULL,
    command_id text NOT NULL,
    ordinal integer NOT NULL,
    actor_participant_id text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fixed_five_room_commands_actor_participant_id_check CHECK ((actor_participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT fixed_five_room_commands_ordinal_check CHECK ((ordinal >= 0))
);

ALTER TABLE ONLY public.fixed_five_room_commands REPLICA IDENTITY FULL;



CREATE TABLE public.fixed_five_room_members (
    room_id uuid NOT NULL,
    uid uuid NOT NULL,
    participant_id text NOT NULL,
    online boolean DEFAULT true NOT NULL,
    ready boolean DEFAULT false NOT NULL,
    picks_committed integer DEFAULT 0 NOT NULL,
    locked boolean DEFAULT false NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    next_game_ready smallint,
    CONSTRAINT fixed_five_room_members_next_game_ready_check CHECK (((next_game_ready IS NULL) OR ((next_game_ready >= 1) AND (next_game_ready <= 7)))),
    CONSTRAINT fixed_five_room_members_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT fixed_five_room_members_picks_committed_check CHECK (((picks_committed >= 0) AND (picks_committed <= 10)))
);



CREATE TABLE public.fixed_five_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text,
    code_active boolean DEFAULT true NOT NULL,
    code_expires_at timestamp with time zone,
    mode text NOT NULL,
    source_mode text NOT NULL,
    variant text NOT NULL,
    room_schema_version smallint DEFAULT 1 NOT NULL,
    room_protocol_version smallint DEFAULT 2 NOT NULL,
    multiplayer_version text DEFAULT 'fixed-five-multiplayer-v1'::text NOT NULL,
    timer_policy_version text DEFAULT 'fixed-five-autopick-v1'::text NOT NULL,
    versions jsonb NOT NULL,
    root_seed text NOT NULL,
    phase text DEFAULT 'lobby'::text NOT NULL,
    revision integer DEFAULT 0 NOT NULL,
    command_count integer DEFAULT 0 NOT NULL,
    digest text,
    result_digest text,
    confirmed_digest text,
    successor_room_id uuid,
    deadline_at timestamp with time zone,
    deadline_cursor text,
    deadline_participant text,
    deadline_fallback jsonb,
    deadline_pick_ordinal integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    series jsonb,
    broadcast jsonb,
    game_state jsonb,
    CONSTRAINT fixed_five_rooms_code_check CHECK (((code IS NULL) OR (code ~ '^[0-9]{4}$'::text))),
    CONSTRAINT fixed_five_rooms_deadline_participant_check CHECK (((deadline_participant IS NULL) OR (deadline_participant = ANY (ARRAY['p1'::text, 'p2'::text])))),
    CONSTRAINT fixed_five_rooms_mode_check CHECK ((mode = ANY (ARRAY['classic-shared-82'::text, 'sandbox-shared-82'::text, 'duel'::text]))),
    CONSTRAINT fixed_five_rooms_phase_check CHECK ((phase = ANY (ARRAY['lobby'::text, 'drafting'::text, 'simulating'::text, 'preparing-game'::text, 'broadcasting'::text, 'game-results'::text, 'awaiting-confirmation'::text, 'completed'::text, 'integrity-failed'::text, 'expired'::text]))),
    CONSTRAINT fixed_five_rooms_source_mode_check CHECK ((source_mode = ANY (ARRAY['classic'::text, 'sandbox'::text]))),
    CONSTRAINT fixed_five_rooms_variant_check CHECK ((variant = ANY (ARRAY['ratings'::text, 'ball-knowledge'::text])))
);

ALTER TABLE ONLY public.fixed_five_rooms REPLICA IDENTITY FULL;



CREATE TABLE public.fixed_five_server_versions (
    key text NOT NULL,
    value text NOT NULL
);



CREATE TABLE public.fixed_five_verification_receipts (
    room_id uuid NOT NULL,
    participant_id text NOT NULL,
    receipt_id text NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fixed_five_verification_receipts_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.havoc_multiplayer_deadline_commitments (
    room_id uuid NOT NULL,
    cursor text NOT NULL,
    participant_id text NOT NULL,
    pick_ordinal integer NOT NULL,
    payload jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT havoc_multiplayer_deadline_commitments_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT havoc_multiplayer_deadline_commitments_pick_ordinal_check CHECK ((pick_ordinal >= 0))
);



CREATE TABLE public.havoc_multiplayer_join_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    uid uuid,
    code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);



CREATE TABLE public.havoc_multiplayer_room_commands (
    room_id uuid NOT NULL,
    command_id text NOT NULL,
    ordinal integer NOT NULL,
    actor_participant_id text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT havoc_multiplayer_room_commands_actor_participant_id_check CHECK ((actor_participant_id = ANY (ARRAY['p1'::text, 'p2'::text]))),
    CONSTRAINT havoc_multiplayer_room_commands_ordinal_check CHECK ((ordinal >= 0))
);

ALTER TABLE ONLY public.havoc_multiplayer_room_commands REPLICA IDENTITY FULL;



CREATE TABLE public.havoc_multiplayer_room_members (
    room_id uuid NOT NULL,
    uid uuid NOT NULL,
    participant_id text NOT NULL,
    online boolean DEFAULT true NOT NULL,
    ready boolean DEFAULT false NOT NULL,
    next_game_ready smallint DEFAULT 0 NOT NULL,
    locked boolean DEFAULT false NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT havoc_multiplayer_room_members_next_game_ready_check CHECK (((next_game_ready >= 0) AND (next_game_ready <= 7))),
    CONSTRAINT havoc_multiplayer_room_members_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.havoc_multiplayer_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text,
    code_active boolean DEFAULT true NOT NULL,
    code_expires_at timestamp with time zone,
    versions jsonb NOT NULL,
    root_seed text NOT NULL,
    phase text DEFAULT 'lobby'::text NOT NULL,
    revision integer DEFAULT 0 NOT NULL,
    command_count integer DEFAULT 0 NOT NULL,
    digest text,
    result_digest text,
    confirmed_digest text,
    successor_room_id uuid,
    deadline_at timestamp with time zone,
    deadline_cursor text,
    deadline_participant text,
    deadline_fallback jsonb,
    deadline_pick_ordinal integer,
    draft_state jsonb DEFAULT '{}'::jsonb NOT NULL,
    series jsonb,
    broadcast jsonb,
    game_state jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    variant text DEFAULT 'standard'::text NOT NULL,
    room_protocol_version smallint DEFAULT 2 NOT NULL,
    CONSTRAINT havoc_multiplayer_rooms_code_check CHECK (((code IS NULL) OR (code ~ '^[0-9]{4}$'::text))),
    CONSTRAINT havoc_multiplayer_rooms_deadline_participant_check CHECK (((deadline_participant IS NULL) OR (deadline_participant = ANY (ARRAY['p1'::text, 'p2'::text])))),
    CONSTRAINT havoc_multiplayer_rooms_phase_check CHECK ((phase = ANY (ARRAY['lobby'::text, 'drafting'::text, 'lineup-showdown'::text, 'preparing-game'::text, 'broadcasting'::text, 'game-results'::text, 'championship'::text, 'integrity-failed'::text, 'expired'::text]))),
    CONSTRAINT havoc_multiplayer_rooms_variant_check CHECK ((variant = ANY (ARRAY['standard'::text, 'curated'::text])))
);

ALTER TABLE ONLY public.havoc_multiplayer_rooms REPLICA IDENTITY FULL;



CREATE TABLE public.havoc_multiplayer_server_versions (
    key text NOT NULL,
    value text NOT NULL
);



CREATE TABLE public.havoc_multiplayer_verification_receipts (
    room_id uuid NOT NULL,
    participant_id text NOT NULL,
    receipt_id text NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT havoc_multiplayer_verification_receipts_participant_id_check CHECK ((participant_id = ANY (ARRAY['p1'::text, 'p2'::text])))
);



CREATE TABLE public.multiplayer_lobbies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    host_uid uuid NOT NULL,
    guest_uid uuid,
    game_kind text,
    game_room_id uuid,
    revision integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    CONSTRAINT multiplayer_lobbies_check CHECK (((guest_uid IS NULL) OR (guest_uid <> host_uid))),
    CONSTRAINT multiplayer_lobbies_check1 CHECK (((game_kind IS NULL) = (game_room_id IS NULL))),
    CONSTRAINT multiplayer_lobbies_code_check CHECK ((code ~ '^[0-9]{4}$'::text)),
    CONSTRAINT multiplayer_lobbies_game_kind_check CHECK ((game_kind = ANY (ARRAY['fixed-five'::text, 'draft-duel'::text, 'havoc'::text, 'cap-rush'::text])))
);



ALTER TABLE ONLY public.cap_rush_multiplayer_join_attempts ALTER COLUMN id SET DEFAULT nextval('public.cap_rush_multiplayer_join_attempts_id_seq'::regclass);


ALTER TABLE ONLY public.cap_rush_multiplayer_join_attempts
    ADD CONSTRAINT cap_rush_multiplayer_join_attempts_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.cap_rush_multiplayer_room_commands
    ADD CONSTRAINT cap_rush_multiplayer_room_commands_pkey PRIMARY KEY (room_id, command_id);


ALTER TABLE ONLY public.cap_rush_multiplayer_room_commands
    ADD CONSTRAINT cap_rush_multiplayer_room_commands_room_id_ordinal_key UNIQUE (room_id, ordinal);


ALTER TABLE ONLY public.cap_rush_multiplayer_room_members
    ADD CONSTRAINT cap_rush_multiplayer_room_members_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.cap_rush_multiplayer_room_members
    ADD CONSTRAINT cap_rush_multiplayer_room_members_room_id_uid_key UNIQUE (room_id, uid);


ALTER TABLE ONLY public.cap_rush_multiplayer_rooms
    ADD CONSTRAINT cap_rush_multiplayer_rooms_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.cap_rush_multiplayer_verification_receipts
    ADD CONSTRAINT cap_rush_multiplayer_verification_receipts_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.draft_duel_deadline_commitments
    ADD CONSTRAINT draft_duel_deadline_commitments_pkey PRIMARY KEY (room_id, cursor, participant_id);


ALTER TABLE ONLY public.draft_duel_join_attempts
    ADD CONSTRAINT draft_duel_join_attempts_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.draft_duel_room_commands
    ADD CONSTRAINT draft_duel_room_commands_pkey PRIMARY KEY (room_id, command_id);


ALTER TABLE ONLY public.draft_duel_room_commands
    ADD CONSTRAINT draft_duel_room_commands_room_id_ordinal_key UNIQUE (room_id, ordinal);


ALTER TABLE ONLY public.draft_duel_room_members
    ADD CONSTRAINT draft_duel_room_members_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.draft_duel_room_members
    ADD CONSTRAINT draft_duel_room_members_room_id_uid_key UNIQUE (room_id, uid);


ALTER TABLE ONLY public.draft_duel_rooms
    ADD CONSTRAINT draft_duel_rooms_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.draft_duel_server_versions
    ADD CONSTRAINT draft_duel_server_versions_pkey PRIMARY KEY (key);


ALTER TABLE ONLY public.draft_duel_verification_receipts
    ADD CONSTRAINT draft_duel_verification_receipts_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.fixed_five_deadline_commitments
    ADD CONSTRAINT fixed_five_deadline_commitments_pkey PRIMARY KEY (room_id, cursor, participant_id);


ALTER TABLE ONLY public.fixed_five_join_attempts
    ADD CONSTRAINT fixed_five_join_attempts_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.fixed_five_room_commands
    ADD CONSTRAINT fixed_five_room_commands_pkey PRIMARY KEY (room_id, command_id);


ALTER TABLE ONLY public.fixed_five_room_commands
    ADD CONSTRAINT fixed_five_room_commands_room_id_ordinal_key UNIQUE (room_id, ordinal);


ALTER TABLE ONLY public.fixed_five_room_members
    ADD CONSTRAINT fixed_five_room_members_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.fixed_five_room_members
    ADD CONSTRAINT fixed_five_room_members_room_id_uid_key UNIQUE (room_id, uid);


ALTER TABLE ONLY public.fixed_five_rooms
    ADD CONSTRAINT fixed_five_rooms_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.fixed_five_server_versions
    ADD CONSTRAINT fixed_five_server_versions_pkey PRIMARY KEY (key);


ALTER TABLE ONLY public.fixed_five_verification_receipts
    ADD CONSTRAINT fixed_five_verification_receipts_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.havoc_multiplayer_deadline_commitments
    ADD CONSTRAINT havoc_multiplayer_deadline_commitments_pkey PRIMARY KEY (room_id, cursor, participant_id);


ALTER TABLE ONLY public.havoc_multiplayer_join_attempts
    ADD CONSTRAINT havoc_multiplayer_join_attempts_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.havoc_multiplayer_room_commands
    ADD CONSTRAINT havoc_multiplayer_room_commands_pkey PRIMARY KEY (room_id, command_id);


ALTER TABLE ONLY public.havoc_multiplayer_room_commands
    ADD CONSTRAINT havoc_multiplayer_room_commands_room_id_ordinal_key UNIQUE (room_id, ordinal);


ALTER TABLE ONLY public.havoc_multiplayer_room_members
    ADD CONSTRAINT havoc_multiplayer_room_members_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.havoc_multiplayer_room_members
    ADD CONSTRAINT havoc_multiplayer_room_members_room_id_uid_key UNIQUE (room_id, uid);


ALTER TABLE ONLY public.havoc_multiplayer_rooms
    ADD CONSTRAINT havoc_multiplayer_rooms_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.havoc_multiplayer_server_versions
    ADD CONSTRAINT havoc_multiplayer_server_versions_pkey PRIMARY KEY (key);


ALTER TABLE ONLY public.havoc_multiplayer_verification_receipts
    ADD CONSTRAINT havoc_multiplayer_verification_receipts_pkey PRIMARY KEY (room_id, participant_id);


ALTER TABLE ONLY public.multiplayer_lobbies
    ADD CONSTRAINT multiplayer_lobbies_code_key UNIQUE (code);


ALTER TABLE ONLY public.multiplayer_lobbies
    ADD CONSTRAINT multiplayer_lobbies_pkey PRIMARY KEY (id);


CREATE INDEX cap_rush_multiplayer_attempts_uid ON public.cap_rush_multiplayer_join_attempts USING btree (uid, created_at);


CREATE INDEX cap_rush_multiplayer_commands_ordinal ON public.cap_rush_multiplayer_room_commands USING btree (room_id, ordinal);


CREATE UNIQUE INDEX cap_rush_multiplayer_rooms_active_code ON public.cap_rush_multiplayer_rooms USING btree (code) WHERE code_active;


CREATE INDEX cap_rush_multiplayer_rooms_expiry ON public.cap_rush_multiplayer_rooms USING btree (expires_at);


CREATE INDEX draft_duel_join_attempts_created_idx ON public.draft_duel_join_attempts USING btree (created_at);


CREATE INDEX draft_duel_join_attempts_uid_idx ON public.draft_duel_join_attempts USING btree (uid, created_at);


CREATE INDEX draft_duel_room_commands_room_ordinal_idx ON public.draft_duel_room_commands USING btree (room_id, ordinal);


CREATE INDEX draft_duel_room_members_uid_idx ON public.draft_duel_room_members USING btree (uid);


CREATE UNIQUE INDEX draft_duel_rooms_active_code_uidx ON public.draft_duel_rooms USING btree (code) WHERE (code_active AND (code IS NOT NULL));


CREATE INDEX draft_duel_rooms_code_expires_idx ON public.draft_duel_rooms USING btree (code_expires_at) WHERE (code IS NOT NULL);


CREATE INDEX draft_duel_rooms_expires_idx ON public.draft_duel_rooms USING btree (expires_at);


CREATE INDEX fixed_five_join_attempts_created_idx ON public.fixed_five_join_attempts USING btree (created_at);


CREATE INDEX fixed_five_join_attempts_uid_idx ON public.fixed_five_join_attempts USING btree (uid, created_at);


CREATE INDEX fixed_five_room_commands_room_ordinal_idx ON public.fixed_five_room_commands USING btree (room_id, ordinal);


CREATE INDEX fixed_five_room_members_uid_idx ON public.fixed_five_room_members USING btree (uid);


CREATE UNIQUE INDEX fixed_five_rooms_active_code_uidx ON public.fixed_five_rooms USING btree (code) WHERE (code_active AND (code IS NOT NULL));


CREATE INDEX fixed_five_rooms_code_expires_idx ON public.fixed_five_rooms USING btree (code_expires_at) WHERE (code IS NOT NULL);


CREATE INDEX fixed_five_rooms_expires_idx ON public.fixed_five_rooms USING btree (expires_at);


CREATE INDEX havoc_multiplayer_join_attempts_created_idx ON public.havoc_multiplayer_join_attempts USING btree (created_at);


CREATE INDEX havoc_multiplayer_join_attempts_uid_idx ON public.havoc_multiplayer_join_attempts USING btree (uid, created_at);


CREATE INDEX havoc_multiplayer_room_commands_room_ordinal_idx ON public.havoc_multiplayer_room_commands USING btree (room_id, ordinal);


CREATE INDEX havoc_multiplayer_room_members_uid_idx ON public.havoc_multiplayer_room_members USING btree (uid);


CREATE UNIQUE INDEX havoc_multiplayer_rooms_active_code_uidx ON public.havoc_multiplayer_rooms USING btree (code) WHERE (code_active AND (code IS NOT NULL));


CREATE INDEX havoc_multiplayer_rooms_code_expires_idx ON public.havoc_multiplayer_rooms USING btree (code_expires_at) WHERE (code IS NOT NULL);


CREATE INDEX havoc_multiplayer_rooms_expires_idx ON public.havoc_multiplayer_rooms USING btree (expires_at);


ALTER TABLE ONLY public.cap_rush_multiplayer_room_commands
    ADD CONSTRAINT cap_rush_multiplayer_room_commands_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.cap_rush_multiplayer_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.cap_rush_multiplayer_room_members
    ADD CONSTRAINT cap_rush_multiplayer_room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.cap_rush_multiplayer_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.cap_rush_multiplayer_verification_receipts
    ADD CONSTRAINT cap_rush_multiplayer_verification_receipts_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.cap_rush_multiplayer_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.draft_duel_deadline_commitments
    ADD CONSTRAINT draft_duel_deadline_commitments_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.draft_duel_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.draft_duel_room_commands
    ADD CONSTRAINT draft_duel_room_commands_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.draft_duel_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.draft_duel_room_members
    ADD CONSTRAINT draft_duel_room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.draft_duel_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.draft_duel_rooms
    ADD CONSTRAINT draft_duel_rooms_successor_room_id_fkey FOREIGN KEY (successor_room_id) REFERENCES public.draft_duel_rooms(id) ON DELETE SET NULL;


ALTER TABLE ONLY public.draft_duel_verification_receipts
    ADD CONSTRAINT draft_duel_verification_receipts_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.draft_duel_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.fixed_five_deadline_commitments
    ADD CONSTRAINT fixed_five_deadline_commitments_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.fixed_five_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.fixed_five_room_commands
    ADD CONSTRAINT fixed_five_room_commands_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.fixed_five_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.fixed_five_room_members
    ADD CONSTRAINT fixed_five_room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.fixed_five_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.fixed_five_rooms
    ADD CONSTRAINT fixed_five_rooms_successor_room_id_fkey FOREIGN KEY (successor_room_id) REFERENCES public.fixed_five_rooms(id) ON DELETE SET NULL;


ALTER TABLE ONLY public.fixed_five_verification_receipts
    ADD CONSTRAINT fixed_five_verification_receipts_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.fixed_five_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.havoc_multiplayer_deadline_commitments
    ADD CONSTRAINT havoc_multiplayer_deadline_commitments_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.havoc_multiplayer_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.havoc_multiplayer_room_commands
    ADD CONSTRAINT havoc_multiplayer_room_commands_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.havoc_multiplayer_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.havoc_multiplayer_room_members
    ADD CONSTRAINT havoc_multiplayer_room_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.havoc_multiplayer_rooms(id) ON DELETE CASCADE;


ALTER TABLE ONLY public.havoc_multiplayer_rooms
    ADD CONSTRAINT havoc_multiplayer_rooms_successor_room_id_fkey FOREIGN KEY (successor_room_id) REFERENCES public.havoc_multiplayer_rooms(id) ON DELETE SET NULL;


ALTER TABLE ONLY public.havoc_multiplayer_verification_receipts
    ADD CONSTRAINT havoc_multiplayer_verification_receipts_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.havoc_multiplayer_rooms(id) ON DELETE CASCADE;


CREATE POLICY cap_rush_multiplayer_commands_read ON public.cap_rush_multiplayer_room_commands FOR SELECT TO authenticated USING (public.cap_rush_multiplayer_is_member(room_id));


ALTER TABLE public.cap_rush_multiplayer_join_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY cap_rush_multiplayer_members_read ON public.cap_rush_multiplayer_room_members FOR SELECT TO authenticated USING (public.cap_rush_multiplayer_is_member(room_id));


CREATE POLICY cap_rush_multiplayer_receipts_read ON public.cap_rush_multiplayer_verification_receipts FOR SELECT TO authenticated USING (public.cap_rush_multiplayer_is_member(room_id));


ALTER TABLE public.cap_rush_multiplayer_room_commands ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.cap_rush_multiplayer_room_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.cap_rush_multiplayer_rooms ENABLE ROW LEVEL SECURITY;

CREATE POLICY cap_rush_multiplayer_rooms_read ON public.cap_rush_multiplayer_rooms FOR SELECT TO authenticated USING (public.cap_rush_multiplayer_is_member(id));


ALTER TABLE public.cap_rush_multiplayer_verification_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "dd authenticated read server versions" ON public.draft_duel_server_versions FOR SELECT TO authenticated USING (true);


CREATE POLICY "dd members read deadline commitments" ON public.draft_duel_deadline_commitments FOR SELECT TO authenticated USING (public.draft_duel_is_member(room_id));


CREATE POLICY "dd members read room membership" ON public.draft_duel_room_members FOR SELECT TO authenticated USING (public.draft_duel_is_member(room_id));


CREATE POLICY "dd members read their commands" ON public.draft_duel_room_commands FOR SELECT TO authenticated USING (public.draft_duel_is_member(room_id));


CREATE POLICY "dd members read their room" ON public.draft_duel_rooms FOR SELECT TO authenticated USING (public.draft_duel_is_member(id));


CREATE POLICY "dd members read verification receipts" ON public.draft_duel_verification_receipts FOR SELECT TO authenticated USING (public.draft_duel_is_member(room_id));


ALTER TABLE public.draft_duel_deadline_commitments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.draft_duel_join_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.draft_duel_room_commands ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.draft_duel_room_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.draft_duel_rooms ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.draft_duel_server_versions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.draft_duel_verification_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ff authenticated read server versions" ON public.fixed_five_server_versions FOR SELECT TO authenticated USING (true);


CREATE POLICY "ff members read deadline commitments" ON public.fixed_five_deadline_commitments FOR SELECT TO authenticated USING (public.fixed_five_is_member(room_id));


CREATE POLICY "ff members read room membership" ON public.fixed_five_room_members FOR SELECT TO authenticated USING (public.fixed_five_is_member(room_id));


CREATE POLICY "ff members read their commands" ON public.fixed_five_room_commands FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.fixed_five_room_members m
  WHERE ((m.room_id = fixed_five_room_commands.room_id) AND (m.uid = auth.uid())))));


CREATE POLICY "ff members read their room" ON public.fixed_five_rooms FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.fixed_five_room_members m
  WHERE ((m.room_id = fixed_five_rooms.id) AND (m.uid = auth.uid())))));


CREATE POLICY "ff members read verification receipts" ON public.fixed_five_verification_receipts FOR SELECT TO authenticated USING (public.fixed_five_is_member(room_id));


ALTER TABLE public.fixed_five_deadline_commitments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_five_join_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_five_room_commands ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_five_room_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_five_rooms ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_five_server_versions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_five_verification_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_deadline_commitments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_join_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_room_commands ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_room_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_rooms ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_server_versions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.havoc_multiplayer_verification_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "hm authenticated read server versions" ON public.havoc_multiplayer_server_versions FOR SELECT TO authenticated USING (true);


CREATE POLICY "hm members read deadline commitments" ON public.havoc_multiplayer_deadline_commitments FOR SELECT TO authenticated USING (public.havoc_multiplayer_is_member(room_id));


CREATE POLICY "hm members read room membership" ON public.havoc_multiplayer_room_members FOR SELECT TO authenticated USING (public.havoc_multiplayer_is_member(room_id));


CREATE POLICY "hm members read their commands" ON public.havoc_multiplayer_room_commands FOR SELECT TO authenticated USING (public.havoc_multiplayer_is_member(room_id));


CREATE POLICY "hm members read their room" ON public.havoc_multiplayer_rooms FOR SELECT TO authenticated USING (public.havoc_multiplayer_is_member(id));


CREATE POLICY "hm members read verification receipts" ON public.havoc_multiplayer_verification_receipts FOR SELECT TO authenticated USING (public.havoc_multiplayer_is_member(room_id));


CREATE POLICY "lobby members read their lobby" ON public.multiplayer_lobbies FOR SELECT TO authenticated USING (((( SELECT auth.uid() AS uid) = host_uid) OR (( SELECT auth.uid() AS uid) = guest_uid)));


ALTER TABLE public.multiplayer_lobbies ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


REVOKE ALL ON FUNCTION multiplayer_private.allocate_code() FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.cap_rush_adapter(p_operation text, p_room_id uuid, p_payload jsonb) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.dispatch(p_kind text, p_operation text, p_room_id uuid, p_payload jsonb) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.draft_duel_adapter(p_operation text, p_room_id uuid, p_payload jsonb) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.fixed_five_adapter(p_operation text, p_room_id uuid, p_payload jsonb) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.fixed_five_command_submit_shared82_core(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION multiplayer_private.fixed_five_command_submit_shared82_core(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) TO service_role;


REVOKE ALL ON FUNCTION multiplayer_private.havoc_multiplayer_adapter(p_operation text, p_room_id uuid, p_payload jsonb) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.record_attempt(p_kind text, p_code text, p_limit integer, p_inclusive boolean) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.require_actor(p_sqlstate text) FROM PUBLIC;


REVOKE ALL ON FUNCTION multiplayer_private.validate_code(p_code text) FROM PUBLIC;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_clock() TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_clock() TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_clock() TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb, p_state jsonb, p_state_digest text, p_accepted_at text, p_deadline jsonb) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb, p_state jsonb, p_state_digest text, p_accepted_at text, p_deadline jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb, p_state jsonb, p_state_digest text, p_accepted_at text, p_deadline jsonb) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_cron_tick() TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_cron_tick() TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_cron_tick() TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_initial_state(p_root_seed text) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_initial_state(p_root_seed text) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_initial_state(p_root_seed text) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_is_member(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_is_member(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_is_member(p_room_id uuid) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_complete(p_room_id uuid, p_result_digest text) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_complete(p_room_id uuid, p_result_digest text) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_complete(p_room_id uuid, p_result_digest text) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_create(p_variant text, p_settings jsonb) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_create(p_variant text, p_settings jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_create(p_variant text, p_settings jsonb) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_fail(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_fail(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_fail(p_room_id uuid) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_init(p_room_id uuid, p_state jsonb) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_init(p_room_id uuid, p_state jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_init(p_room_id uuid, p_state jsonb) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_join(p_code text) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_join(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_join(p_code text) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_json(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_json(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_json(p_room_id uuid) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_leave(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_leave(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_leave(p_room_id uuid) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_preview(p_code text) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_preview(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_preview(p_code text) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_remove_guest(p_room_id uuid, p_target text) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_remove_guest(p_room_id uuid, p_target text) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_remove_guest(p_room_id uuid, p_target text) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_resume(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_resume(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_resume(p_room_id uuid) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_verification_challenge(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_verification_challenge(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_verification_challenge(p_room_id uuid) TO service_role;


GRANT ALL ON FUNCTION public.cap_rush_multiplayer_verification_submit(p_room_id uuid, p_participant text, p_receipt jsonb) TO anon;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_verification_submit(p_room_id uuid, p_participant text, p_receipt jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.cap_rush_multiplayer_verification_submit(p_room_id uuid, p_participant text, p_receipt jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_complete(p_room_id uuid, p_receipt_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_complete(p_room_id uuid, p_receipt_id text) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_complete(p_room_id uuid, p_receipt_id text) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_cron_tick() FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_cron_tick() TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_fail(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_fail(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_fail(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_first_picker(p_root_seed text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_first_picker(p_root_seed text) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_home_winner(p_root_seed text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_home_winner(p_root_seed text) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_is_member(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_is_member(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.draft_duel_is_member(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_is_member(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_leave(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_leave(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_leave(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_random_code() FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_random_code() TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_rematch(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_rematch(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_rematch(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_room_create(p_fairness text, p_presentation text, p_versions jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_room_create(p_fairness text, p_presentation text, p_versions jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_room_create(p_fairness text, p_presentation text, p_versions jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_room_join(p_code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_room_join(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_room_join(p_code text) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_room_preview(p_code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_room_preview(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_room_preview(p_code text) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_timeout_apply(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_timeout_apply(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_timeout_resolve(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_timeout_resolve(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_timeout_resolve(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_verification_challenge(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_verification_challenge(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_verification_challenge(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) TO service_role;


REVOKE ALL ON FUNCTION public.draft_duel_versions_valid(p_versions jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.draft_duel_versions_valid(p_versions jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.draft_duel_versions_valid(p_versions jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_command_submit_legacy(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_command_submit_legacy(p_room_id uuid, p_command_id text, p_expected_revision integer, p_actor text, p_payload jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_complete(p_room_id uuid, p_receipt_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_complete(p_room_id uuid, p_receipt_id text) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_complete(p_room_id uuid, p_receipt_id text) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_cron_tick() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_cron_tick() TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_fail(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_fail(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_fail(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_guest_remove(p_room_id uuid, p_target text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_guest_remove(p_room_id uuid, p_target text) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_guest_remove(p_room_id uuid, p_target text) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_is_member(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_is_member(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.fixed_five_is_member(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_is_member(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_leave(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_leave(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_leave(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_random_code() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_random_code() TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_rematch(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_rematch(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_rematch(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_room_create(p_mode text, p_source_mode text, p_variant text, p_versions jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_room_create(p_mode text, p_source_mode text, p_variant text, p_versions jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_room_create(p_mode text, p_source_mode text, p_variant text, p_versions jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_room_join(p_code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_room_join(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_room_join(p_code text) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_room_preview(p_code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_room_preview(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_room_preview(p_code text) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_sandbox_picker(p_root_seed text, p_pick_ordinal integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_sandbox_picker(p_root_seed text, p_pick_ordinal integer) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_timeout_apply(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_timeout_apply(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_timeout_resolve(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_timeout_resolve(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_timeout_resolve(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_verification_challenge(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_verification_challenge(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_verification_challenge(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) TO service_role;


REVOKE ALL ON FUNCTION public.fixed_five_versions_valid(p_versions jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fixed_five_versions_valid(p_versions jsonb) TO anon;
GRANT ALL ON FUNCTION public.fixed_five_versions_valid(p_versions jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.fixed_five_versions_valid(p_versions jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_command_submit(p_room_id uuid, p_command_id text, p_expected_revision integer, p_payload jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_complete(p_room_id uuid, p_receipt_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_complete(p_room_id uuid, p_receipt_id text) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_complete(p_room_id uuid, p_receipt_id text) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_cron_tick() FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_cron_tick() TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_fail(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_fail(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_fail(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_first_picker(p_root_seed text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_first_picker(p_root_seed text) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_home_court(p_root_seed text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_home_court(p_root_seed text) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_is_member(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_is_member(p_room_id uuid) TO anon;
GRANT ALL ON FUNCTION public.havoc_multiplayer_is_member(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_is_member(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_leave(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_leave(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_leave(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_random_code() FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_random_code() TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_rematch(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_rematch(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_rematch(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_room_create(p_versions jsonb, p_variant text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_room_create(p_versions jsonb, p_variant text) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_room_create(p_versions jsonb, p_variant text) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_room_join(p_code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_room_join(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_room_join(p_code text) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_room_preview(p_code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_room_preview(p_code text) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_room_preview(p_code text) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_timeout_apply(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_timeout_apply(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_timeout_resolve(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_timeout_resolve(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_timeout_resolve(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_verification_challenge(p_room_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_verification_challenge(p_room_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_verification_challenge(p_room_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer) TO service_role;


REVOKE ALL ON FUNCTION public.havoc_multiplayer_versions_valid(p_versions jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.havoc_multiplayer_versions_valid(p_versions jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.havoc_multiplayer_versions_valid(p_versions jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.multiplayer_lobby_command(p_command jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.multiplayer_lobby_command(p_command jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.multiplayer_lobby_command(p_command jsonb) TO service_role;


REVOKE ALL ON FUNCTION public.multiplayer_lobby_snapshot(p_lobby_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.multiplayer_lobby_snapshot(p_lobby_id uuid) TO service_role;


REVOKE ALL ON FUNCTION public.multiplayer_room_protocol_version() FROM PUBLIC;
GRANT ALL ON FUNCTION public.multiplayer_room_protocol_version() TO authenticated;
GRANT ALL ON FUNCTION public.multiplayer_room_protocol_version() TO service_role;


REVOKE ALL ON FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer) TO authenticated;
GRANT ALL ON FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer) TO service_role;


REVOKE ALL ON FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer, p_protocol_version smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer, p_protocol_version smallint) TO authenticated;
GRANT ALL ON FUNCTION public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer, p_protocol_version smallint) TO service_role;


REVOKE ALL ON FUNCTION public.multiplayer_verify_rematch(p_kind text, p_previous_room_id uuid, p_room_id uuid, p_protocol_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.multiplayer_verify_rematch(p_kind text, p_previous_room_id uuid, p_room_id uuid, p_protocol_version integer) TO authenticated;
GRANT ALL ON FUNCTION public.multiplayer_verify_rematch(p_kind text, p_previous_room_id uuid, p_room_id uuid, p_protocol_version integer) TO service_role;


GRANT ALL ON TABLE public.cap_rush_multiplayer_join_attempts TO anon;
GRANT ALL ON TABLE public.cap_rush_multiplayer_join_attempts TO authenticated;
GRANT ALL ON TABLE public.cap_rush_multiplayer_join_attempts TO service_role;


GRANT ALL ON SEQUENCE public.cap_rush_multiplayer_join_attempts_id_seq TO anon;
GRANT ALL ON SEQUENCE public.cap_rush_multiplayer_join_attempts_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.cap_rush_multiplayer_join_attempts_id_seq TO service_role;


GRANT ALL ON TABLE public.cap_rush_multiplayer_room_commands TO anon;
GRANT ALL ON TABLE public.cap_rush_multiplayer_room_commands TO authenticated;
GRANT ALL ON TABLE public.cap_rush_multiplayer_room_commands TO service_role;


GRANT ALL ON TABLE public.cap_rush_multiplayer_room_members TO anon;
GRANT ALL ON TABLE public.cap_rush_multiplayer_room_members TO authenticated;
GRANT ALL ON TABLE public.cap_rush_multiplayer_room_members TO service_role;


GRANT ALL ON TABLE public.cap_rush_multiplayer_rooms TO anon;
GRANT ALL ON TABLE public.cap_rush_multiplayer_rooms TO authenticated;
GRANT ALL ON TABLE public.cap_rush_multiplayer_rooms TO service_role;


GRANT ALL ON TABLE public.cap_rush_multiplayer_verification_receipts TO anon;
GRANT ALL ON TABLE public.cap_rush_multiplayer_verification_receipts TO authenticated;
GRANT ALL ON TABLE public.cap_rush_multiplayer_verification_receipts TO service_role;


GRANT ALL ON TABLE public.draft_duel_deadline_commitments TO anon;
GRANT ALL ON TABLE public.draft_duel_deadline_commitments TO authenticated;
GRANT ALL ON TABLE public.draft_duel_deadline_commitments TO service_role;


GRANT ALL ON TABLE public.draft_duel_join_attempts TO anon;
GRANT ALL ON TABLE public.draft_duel_join_attempts TO authenticated;
GRANT ALL ON TABLE public.draft_duel_join_attempts TO service_role;


GRANT ALL ON TABLE public.draft_duel_room_commands TO anon;
GRANT ALL ON TABLE public.draft_duel_room_commands TO authenticated;
GRANT ALL ON TABLE public.draft_duel_room_commands TO service_role;


GRANT ALL ON TABLE public.draft_duel_room_members TO anon;
GRANT ALL ON TABLE public.draft_duel_room_members TO authenticated;
GRANT ALL ON TABLE public.draft_duel_room_members TO service_role;


GRANT ALL ON TABLE public.draft_duel_rooms TO anon;
GRANT ALL ON TABLE public.draft_duel_rooms TO authenticated;
GRANT ALL ON TABLE public.draft_duel_rooms TO service_role;


GRANT ALL ON TABLE public.draft_duel_server_versions TO anon;
GRANT ALL ON TABLE public.draft_duel_server_versions TO authenticated;
GRANT ALL ON TABLE public.draft_duel_server_versions TO service_role;


GRANT ALL ON TABLE public.draft_duel_verification_receipts TO anon;
GRANT ALL ON TABLE public.draft_duel_verification_receipts TO authenticated;
GRANT ALL ON TABLE public.draft_duel_verification_receipts TO service_role;


GRANT ALL ON TABLE public.fixed_five_deadline_commitments TO anon;
GRANT ALL ON TABLE public.fixed_five_deadline_commitments TO authenticated;
GRANT ALL ON TABLE public.fixed_five_deadline_commitments TO service_role;


GRANT ALL ON TABLE public.fixed_five_join_attempts TO anon;
GRANT ALL ON TABLE public.fixed_five_join_attempts TO authenticated;
GRANT ALL ON TABLE public.fixed_five_join_attempts TO service_role;


GRANT ALL ON TABLE public.fixed_five_room_commands TO anon;
GRANT ALL ON TABLE public.fixed_five_room_commands TO authenticated;
GRANT ALL ON TABLE public.fixed_five_room_commands TO service_role;


GRANT ALL ON TABLE public.fixed_five_room_members TO anon;
GRANT ALL ON TABLE public.fixed_five_room_members TO authenticated;
GRANT ALL ON TABLE public.fixed_five_room_members TO service_role;


GRANT ALL ON TABLE public.fixed_five_rooms TO anon;
GRANT ALL ON TABLE public.fixed_five_rooms TO authenticated;
GRANT ALL ON TABLE public.fixed_five_rooms TO service_role;


GRANT ALL ON TABLE public.fixed_five_server_versions TO anon;
GRANT ALL ON TABLE public.fixed_five_server_versions TO authenticated;
GRANT ALL ON TABLE public.fixed_five_server_versions TO service_role;


GRANT ALL ON TABLE public.fixed_five_verification_receipts TO anon;
GRANT ALL ON TABLE public.fixed_five_verification_receipts TO authenticated;
GRANT ALL ON TABLE public.fixed_five_verification_receipts TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_deadline_commitments TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_deadline_commitments TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_deadline_commitments TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_join_attempts TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_join_attempts TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_join_attempts TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_room_commands TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_room_commands TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_room_commands TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_room_members TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_room_members TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_room_members TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_rooms TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_rooms TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_rooms TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_server_versions TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_server_versions TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_server_versions TO service_role;


GRANT ALL ON TABLE public.havoc_multiplayer_verification_receipts TO anon;
GRANT ALL ON TABLE public.havoc_multiplayer_verification_receipts TO authenticated;
GRANT ALL ON TABLE public.havoc_multiplayer_verification_receipts TO service_role;


GRANT ALL ON TABLE public.multiplayer_lobbies TO service_role;
GRANT SELECT ON TABLE public.multiplayer_lobbies TO authenticated;


ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;




ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;




ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;




--
-- PostgreSQL database dump complete
--

-- Seed rows: final contents of the *_server_versions tables, previously
-- maintained by per-migration upserts.
insert into public.fixed_five_server_versions (key, value) values
  ('autopickVersion', 'fixed-five-autopick-v1'),
  ('classicRollVersion', 'classic-roll-v1'),
  ('engineVersion', 'm3-engine-v29'),
  ('multiplayerVersion', 'fixed-five-multiplayer-v5'),
  ('positionNormalizationVersion', 'position-v4'),
  ('seedDerivationVersion', 'seed-v1')
on conflict (key) do update set value = excluded.value;

insert into public.draft_duel_server_versions (key, value) values
  ('autopickVersion', 'draft-duel-autopick-v1'),
  ('multiplayerVersion', 'draft-duel-multiplayer-v2')
on conflict (key) do update set value = excluded.value;

insert into public.havoc_multiplayer_server_versions (key, value) values
  ('multiplayerVersion', 'havoc-multiplayer-v2')
on conflict (key) do update set value = excluded.value;

-- Realtime: publication membership + topic authorization policies.
alter publication supabase_realtime add table
  public.cap_rush_multiplayer_room_commands,
  public.cap_rush_multiplayer_rooms,
  public.draft_duel_room_commands,
  public.draft_duel_rooms,
  public.fixed_five_room_commands,
  public.fixed_five_rooms,
  public.havoc_multiplayer_room_commands,
  public.havoc_multiplayer_rooms,
  public.multiplayer_lobbies;

set search_path = public, pg_catalog;
create policy "dd members read room transient channel" on realtime.messages for SELECT to authenticated using (draft_duel_is_member(("substring"(realtime.topic(), '^draft-duel:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "dd members send room transient channel" on realtime.messages for INSERT to authenticated with check (draft_duel_is_member(("substring"(realtime.topic(), '^draft-duel:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "draft duel members read profile presence" on realtime.messages for SELECT to authenticated using (draft_duel_is_member(("substring"(realtime.topic(), '^profile-draft-duel:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "draft duel members send profile presence" on realtime.messages for INSERT to authenticated with check (draft_duel_is_member(("substring"(realtime.topic(), '^profile-draft-duel:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "fixed five members read profile presence" on realtime.messages for SELECT to authenticated using (fixed_five_is_member(("substring"(realtime.topic(), '^profile-fixed-five:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "fixed five members send profile presence" on realtime.messages for INSERT to authenticated with check (fixed_five_is_member(("substring"(realtime.topic(), '^profile-fixed-five:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "havoc members read profile presence" on realtime.messages for SELECT to authenticated using (havoc_multiplayer_is_member(("substring"(realtime.topic(), '^profile-havoc-multiplayer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "havoc members send profile presence" on realtime.messages for INSERT to authenticated with check (havoc_multiplayer_is_member(("substring"(realtime.topic(), '^profile-havoc-multiplayer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "hm members read room transient channel" on realtime.messages for SELECT to authenticated using (havoc_multiplayer_is_member(("substring"(realtime.topic(), '^havoc-multiplayer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "hm members send room transient channel" on realtime.messages for INSERT to authenticated with check (havoc_multiplayer_is_member(("substring"(realtime.topic(), '^havoc-multiplayer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));
create policy "lobby members read profile presence" on realtime.messages for SELECT to authenticated using ((EXISTS ( SELECT 1
   FROM multiplayer_lobbies l
  WHERE ((l.id = ("substring"(realtime.topic(), '^profile-lobby:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid) AND ((( SELECT auth.uid() AS uid) = l.host_uid) OR (( SELECT auth.uid() AS uid) = l.guest_uid))))));
create policy "lobby members send profile presence" on realtime.messages for INSERT to authenticated with check ((EXISTS ( SELECT 1
   FROM multiplayer_lobbies l
  WHERE ((l.id = ("substring"(realtime.topic(), '^profile-lobby:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid) AND ((( SELECT auth.uid() AS uid) = l.host_uid) OR (( SELECT auth.uid() AS uid) = l.guest_uid))))));
reset search_path;
