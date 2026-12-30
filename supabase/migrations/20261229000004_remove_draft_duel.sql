-- Retire Draft Duel. Drops its realtime policies, publication membership,
-- tables, and public RPCs, then replaces every live multiplayer_private
-- helper and public sync/rematch function so no branch or query references
-- the removed tables or the retired 'draft-duel' mode.

drop policy if exists "dd members read room transient channel" on realtime.messages;
drop policy if exists "dd members send room transient channel" on realtime.messages;
drop policy if exists "draft duel members read profile presence" on realtime.messages;
drop policy if exists "draft duel members send profile presence" on realtime.messages;

alter publication supabase_realtime drop table
  public.draft_duel_room_commands,
  public.draft_duel_rooms;

drop table if exists public.draft_duel_verification_receipts;
drop table if exists public.draft_duel_deadline_commitments;
drop table if exists public.draft_duel_room_commands;
drop table if exists public.draft_duel_room_members;
drop table if exists public.draft_duel_rooms;
drop table if exists public.draft_duel_join_attempts;
drop table if exists public.draft_duel_server_versions;

drop function if exists public.draft_duel_command_submit(uuid, text, integer, jsonb);
drop function if exists public.draft_duel_commit_fallback(uuid, text, jsonb, integer);
drop function if exists public.draft_duel_complete(uuid, text);
drop function if exists public.draft_duel_cron_tick();
drop function if exists public.draft_duel_fail(uuid);
drop function if exists public.draft_duel_first_picker(text);
drop function if exists public.draft_duel_home_winner(text);
drop function if exists public.draft_duel_is_member(uuid);
drop function if exists public.draft_duel_leave(uuid);
drop function if exists public.draft_duel_random_code();
drop function if exists public.draft_duel_rematch(uuid);
drop function if exists public.draft_duel_room_create(text, text, jsonb);
drop function if exists public.draft_duel_room_join(text);
drop function if exists public.draft_duel_room_preview(text);
drop function if exists public.draft_duel_timeout_apply(uuid);
drop function if exists public.draft_duel_timeout_resolve(uuid);
drop function if exists public.draft_duel_verification_challenge(uuid);
drop function if exists public.draft_duel_verification_submit(uuid, text, jsonb, integer);
drop function if exists public.draft_duel_versions_valid(jsonb);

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
      and not exists (select 1 from public.havoc_multiplayer_rooms where code = v_code and code_active)
      and not exists (select 1 from public.cap_rush_multiplayer_rooms where code = v_code and code_active) then
      return v_code;
    end if;
  end loop;
  raise exception 'code capacity exhausted';
end $$;
revoke all on function multiplayer_private.allocate_code() from public, anon, authenticated;

create or replace function multiplayer_private.record_attempt(p_kind text, p_code text, p_limit integer, p_inclusive boolean) returns void
  language plpgsql set search_path = '' as $$
declare v_count integer;
begin
  case p_kind
    when 'fixed-five' then select count(*) into v_count from public.fixed_five_join_attempts where uid = auth.uid() and created_at > now() - interval '1 minute';
    when 'havoc' then select count(*) into v_count from public.havoc_multiplayer_join_attempts where uid = auth.uid() and created_at > now() - interval '1 minute';
    else raise exception 'invalid-mode';
  end case;
  if v_count > p_limit or (p_inclusive and v_count = p_limit) then raise exception 'rate-limit'; end if;
  case p_kind
    when 'fixed-five' then insert into public.fixed_five_join_attempts(uid, code) values(auth.uid(), p_code);
    when 'havoc' then insert into public.havoc_multiplayer_join_attempts(uid, code) values(auth.uid(), p_code);
  end case;
end $$;
revoke all on function multiplayer_private.record_attempt(text, text, integer, boolean) from public, anon, authenticated;

create or replace function multiplayer_private.room_protocol_version(p_kind text, p_room_id uuid) returns smallint
  language plpgsql stable set search_path = '' as $$
declare v_version smallint;
begin
  if p_room_id is null then return null; end if;
  case p_kind
    when 'fixed-five' then
      select room_protocol_version into v_version
        from public.fixed_five_rooms where id = p_room_id;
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
revoke all on function multiplayer_private.room_protocol_version(text, uuid) from public, anon, authenticated;

create or replace function multiplayer_private.require_member(p_kind text, p_room_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  case p_kind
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

create or replace function multiplayer_private.is_member(p_kind text, p_room_id uuid)
returns boolean language plpgsql stable set search_path = '' as $$
begin
  case p_kind
    when 'fixed-five' then
      return exists (select 1 from public.fixed_five_room_members m where m.room_id = p_room_id and m.uid = auth.uid());
    when 'havoc' then
      return exists (select 1 from public.havoc_multiplayer_room_members m where m.room_id = p_room_id and m.uid = auth.uid());
    when 'cap-rush' then
      return exists (select 1 from public.cap_rush_multiplayer_room_members m where m.room_id = p_room_id and m.uid = auth.uid());
    else raise exception 'invalid-mode';
  end case;
end $$;
revoke all on function multiplayer_private.is_member(text, uuid) from public, anon, authenticated;

create or replace function multiplayer_private.commit_fallback(
  p_kind text, p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_pick_ordinal integer;
  v_phase text;
  v_revision integer;
  v_deadline_participant text;
  v_deadline_cursor text;
  v_deadline_pick_ordinal integer;
  v_participant_id text;
begin
  perform multiplayer_private.require_actor();
  if p_cursor is null or octet_length(p_cursor) < 1 or octet_length(p_cursor) > 128 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
  end if;
  if octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'payload-too-large');
  end if;
  case p_kind
    when 'fixed-five' then
      if p_payload->>'kind' is distinct from 'timeout-autopick'
        or p_payload->>'playerId' is null
        or p_payload->>'seedPath' is null
        or (p_payload->>'slotIndex' is null or p_payload->>'slotIndex' !~ '^[0-9]{1,2}$'
          or (p_payload->>'slotIndex')::integer not between 0 and 4)
        or (p_payload->>'pickOrdinal' is null or p_payload->>'pickOrdinal' !~ '^[0-9]{1,6}$') then
        return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'illegal-move');
      end if;
      v_pick_ordinal := (p_payload->>'pickOrdinal')::integer;
    when 'havoc' then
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
    else raise exception 'invalid-mode';
  end case;
  case p_kind
    when 'fixed-five' then
      select phase, revision, deadline_participant, deadline_cursor, deadline_pick_ordinal
        into v_phase, v_revision, v_deadline_participant, v_deadline_cursor, v_deadline_pick_ordinal
        from public.fixed_five_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_participant_id from public.fixed_five_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      if v_phase in ('completed', 'integrity-failed', 'expired') then
        return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
          'roomId', p_room_id, 'revision', v_revision);
      end if;
    when 'havoc' then
      select phase, revision, deadline_participant, deadline_cursor, deadline_pick_ordinal
        into v_phase, v_revision, v_deadline_participant, v_deadline_cursor, v_deadline_pick_ordinal
        from public.havoc_multiplayer_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_participant_id from public.havoc_multiplayer_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      if v_phase <> 'drafting' then
        return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
          'roomId', p_room_id, 'revision', v_revision);
      end if;
    else raise exception 'invalid-mode';
  end case;
  if v_deadline_participant is null or v_participant_id <> v_deadline_participant then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_revision);
  end if;
  if v_deadline_cursor is null or p_cursor is distinct from v_deadline_cursor then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_revision);
  end if;
  if v_deadline_pick_ordinal is null or v_pick_ordinal <> v_deadline_pick_ordinal then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'turn',
      'roomId', p_room_id, 'revision', v_revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_revision then
    return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'stale-revision',
      'roomId', p_room_id, 'revision', v_revision);
  end if;
  case p_kind
    when 'fixed-five' then
      insert into public.fixed_five_deadline_commitments
        (room_id, cursor, participant_id, pick_ordinal, payload)
        values (p_room_id, v_deadline_cursor, v_participant_id, v_deadline_pick_ordinal, p_payload)
        on conflict (room_id, cursor, participant_id)
        do update set pick_ordinal = excluded.pick_ordinal, payload = excluded.payload, updated_at = now();
      update public.fixed_five_rooms
        set deadline_fallback = p_payload, revision = revision + 1, updated_at = now()
        where id = p_room_id;
    when 'havoc' then
      insert into public.havoc_multiplayer_deadline_commitments
        (room_id, cursor, participant_id, pick_ordinal, payload)
        values (p_room_id, v_deadline_cursor, v_participant_id, v_deadline_pick_ordinal, p_payload)
        on conflict (room_id, cursor, participant_id)
        do update set pick_ordinal = excluded.pick_ordinal, payload = excluded.payload, updated_at = now();
      update public.havoc_multiplayer_rooms
        set deadline_fallback = p_payload, revision = revision + 1, updated_at = now()
        where id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
  return jsonb_build_object(
    'roomId', p_room_id,
    'stored', true,
    'accepted', true,
    'rejectionCode', null,
    'cursor', v_deadline_cursor,
    'participantId', v_participant_id,
    'pickOrdinal', v_deadline_pick_ordinal,
    'revision', v_revision + 1);
end $$;
revoke all on function multiplayer_private.commit_fallback(text, uuid, text, jsonb, integer) from public, anon, authenticated;

create or replace function multiplayer_private.complete_room(p_kind text, p_room_id uuid, p_receipt_id text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_phase text;
  v_receipt jsonb;
  v_challenge text;
  v_result_digest text;
  v_seats integer;
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'fixed-five' then
      select phase into v_phase from public.fixed_five_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('fixed-five', p_room_id);
      if v_phase in ('completed', 'integrity-failed', 'expired') then
        return jsonb_build_object('completed', v_phase = 'completed', 'phase', v_phase);
      end if;
      if v_phase <> 'awaiting-confirmation' then
        return jsonb_build_object('completed', false, 'rejectionCode', 'phase', 'phase', v_phase);
      end if;
    when 'havoc' then
      select phase into v_phase from public.havoc_multiplayer_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('havoc', p_room_id);
      if v_phase in ('integrity-failed', 'expired') then
        return jsonb_build_object('completed', false, 'phase', v_phase);
      end if;
      if v_phase <> 'championship' then
        return jsonb_build_object('completed', false, 'rejectionCode', 'phase', 'phase', v_phase);
      end if;
    else raise exception 'invalid-mode';
  end case;
  if p_receipt_id is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
  end if;
  case p_kind
    when 'fixed-five' then
      select r.receipt into v_receipt
        from public.fixed_five_verification_receipts r
        where r.room_id = p_room_id and r.receipt_id = p_receipt_id
        limit 1;
      if not found then
        return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
      end if;
      v_challenge := public.fixed_five_verification_challenge(p_room_id);
    when 'havoc' then
      select r.receipt into v_receipt
        from public.havoc_multiplayer_verification_receipts r
        where r.room_id = p_room_id and r.receipt_id = p_receipt_id
        limit 1;
      if not found then
        return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
      end if;
      v_challenge := public.havoc_multiplayer_verification_challenge(p_room_id);
    else raise exception 'invalid-mode';
  end case;
  if (v_receipt->>'challenge') is distinct from v_challenge then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
  end if;
  v_result_digest := v_receipt->>'resultDigest';
  if v_result_digest is null then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
  end if;
  case p_kind
    when 'fixed-five' then
      select count(distinct c.actor_participant_id) into v_seats
        from public.fixed_five_room_commands c
        where c.room_id = p_room_id
          and c.payload->>'kind' = 'confirm-result'
          and c.payload->>'verified' = 'true'
          and c.payload->>'resultDigest' = v_result_digest
          and exists (
            select 1 from public.fixed_five_room_members m
            where m.room_id = p_room_id and m.participant_id = c.actor_participant_id
          );
    when 'havoc' then
      select count(distinct r.participant_id) into v_seats
        from public.havoc_multiplayer_verification_receipts r
        where r.room_id = p_room_id and r.receipt->>'resultDigest' = v_result_digest;
    else raise exception 'invalid-mode';
  end case;
  if v_seats < 2 then
    return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
  end if;
  case p_kind
    when 'fixed-five' then
      update public.fixed_five_rooms
        set phase = 'completed',
            result_digest = v_result_digest,
            confirmed_digest = v_result_digest,
            code_active = false,
            code = null,
            code_expires_at = null,
            updated_at = now()
        where id = p_room_id;
    when 'havoc' then
      update public.havoc_multiplayer_rooms
        set confirmed_digest = v_result_digest, updated_at = now()
        where id = p_room_id;
      update public.havoc_multiplayer_room_members set locked = true where room_id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
  if p_kind = 'fixed-five' then
    return jsonb_build_object(
      'completed', true, 'phase', 'completed',
      'resultDigest', v_result_digest, 'receiptId', p_receipt_id);
  end if;
  return jsonb_build_object(
    'completed', true, 'phase', 'championship',
    'resultDigest', v_result_digest, 'receiptId', p_receipt_id);
end $$;
revoke all on function multiplayer_private.complete_room(text, uuid, text) from public, anon, authenticated;

create or replace function multiplayer_private.fail_room(p_kind text, p_room_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_phase text;
  v_receipt_digests integer;
  v_conflicts integer;
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'fixed-five' then
      select phase into v_phase from public.fixed_five_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('fixed-five', p_room_id);
      if v_phase in ('completed', 'integrity-failed', 'expired') then
        return jsonb_build_object('failed', v_phase = 'integrity-failed', 'phase', v_phase);
      end if;
    when 'havoc' then
      select phase into v_phase from public.havoc_multiplayer_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('havoc', p_room_id);
      if v_phase in ('integrity-failed', 'expired') then
        return jsonb_build_object('failed', v_phase = 'integrity-failed', 'phase', v_phase);
      end if;
    else raise exception 'invalid-mode';
  end case;
  case p_kind
    when 'fixed-five' then
      select count(distinct r.receipt->>'receiptDigest') into v_receipt_digests
        from public.fixed_five_verification_receipts r
        where r.room_id = p_room_id and r.receipt->>'receiptDigest' is not null;
    when 'havoc' then
      select count(distinct r.receipt->>'receiptDigest') into v_receipt_digests
        from public.havoc_multiplayer_verification_receipts r
        where r.room_id = p_room_id and r.receipt->>'receiptDigest' is not null;
    else raise exception 'invalid-mode';
  end case;
  if v_receipt_digests < 2 then
    case p_kind
      when 'fixed-five' then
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
          return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
        end if;
        if not exists (
          select 1 from public.fixed_five_room_commands c
          where c.room_id = p_room_id and c.payload->>'kind' = 'confirm-result'
            and c.payload->>'verified' = 'false'
            and exists (select 1 from public.fixed_five_room_members m
              where m.room_id = p_room_id and m.participant_id = c.actor_participant_id)
        ) then
          return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
        end if;
      when 'havoc' then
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
        if v_conflicts = 0 and not exists (
          select 1 from public.havoc_multiplayer_room_commands c
          where c.room_id = p_room_id and c.payload->>'kind' = 'confirm-result'
            and c.payload->>'verified' = 'false'
        ) then
          return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
        end if;
      else raise exception 'invalid-mode';
    end case;
  end if;
  case p_kind
    when 'fixed-five' then
      update public.fixed_five_rooms
        set phase = 'integrity-failed', code_active = false, code = null,
            code_expires_at = null, updated_at = now()
        where id = p_room_id;
    when 'havoc' then
      update public.havoc_multiplayer_rooms
        set phase = 'integrity-failed', code_active = false, code = null,
            code_expires_at = null, updated_at = now()
        where id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
  return jsonb_build_object('failed', true, 'phase', 'integrity-failed');
end $$;
revoke all on function multiplayer_private.fail_room(text, uuid) from public, anon, authenticated;

create or replace function multiplayer_private.verification_submit(
  p_kind text, p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_phase text;
  v_required_phase text;
  v_revision integer;
  v_root_seed text;
  v_versions jsonb;
  v_participant_id text;
  v_error_code text;
  v_challenge text;
  v_command_ids jsonb;
  v_result_digest text;
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'fixed-five' then
      select phase, revision, root_seed, versions
        into v_phase, v_revision, v_root_seed, v_versions
        from public.fixed_five_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_participant_id from public.fixed_five_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      v_required_phase := 'awaiting-confirmation';
      v_error_code := 'invalid-receipt';
    when 'havoc' then
      select phase, revision
        into v_phase, v_revision
        from public.havoc_multiplayer_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_participant_id from public.havoc_multiplayer_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      v_required_phase := 'championship';
      v_error_code := 'illegal-move';
    else raise exception 'invalid-mode';
  end case;
  if p_receipt_id is null or octet_length(p_receipt_id) < 1 or octet_length(p_receipt_id) > 128 then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  if p_receipt is null or jsonb_typeof(p_receipt) is distinct from 'object' then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  if v_phase <> v_required_phase then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'phase', 'revision', v_revision);
  end if;
  if p_expected_revision is not null and p_expected_revision <> v_revision then
    return jsonb_build_object('accepted', false, 'rejectionCode', 'stale-revision', 'revision', v_revision);
  end if;
  if p_kind = 'fixed-five' then
    if (p_receipt->>'schemaVersion') is distinct from '1'
      or (p_receipt->>'roomId') is distinct from p_room_id::text
      or (p_receipt->>'rootSeed') is distinct from v_root_seed then
      return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
    end if;
    if p_receipt->'versions' is distinct from v_versions then
      return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
    end if;
  end if;
  case p_kind
    when 'fixed-five' then
      v_challenge := public.fixed_five_verification_challenge(p_room_id);
    when 'havoc' then
      v_challenge := public.havoc_multiplayer_verification_challenge(p_room_id);
    else raise exception 'invalid-mode';
  end case;
  if (p_receipt->>'challenge') is distinct from v_challenge then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  if p_kind = 'fixed-five' then
    if p_receipt->'participantIds' is distinct from '["p1", "p2"]'::jsonb then
      return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
    end if;
  end if;
  case p_kind
    when 'fixed-five' then
      select coalesce(jsonb_agg(c.command_id order by c.ordinal), '[]'::jsonb)
        into v_command_ids
        from public.fixed_five_room_commands c
        where c.room_id = p_room_id;
    when 'havoc' then
      select coalesce(jsonb_agg(c.command_id order by c.ordinal), '[]'::jsonb)
        into v_command_ids
        from public.havoc_multiplayer_room_commands c
        where c.room_id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
  if p_receipt->'commandIds' is distinct from v_command_ids then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  v_result_digest := p_receipt->>'resultDigest';
  if p_kind = 'havoc' then
    if v_result_digest is null or v_result_digest !~* '^[0-9a-f]{32}$' then
      return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
    end if;
  else
    if v_result_digest is null or v_result_digest !~* '^[0-9a-f]{64}$' then
      return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
    end if;
  end if;
  if (p_receipt->>'receiptDigest') is null
    or (p_receipt->>'receiptDigest') !~* '^[0-9a-f]{64}$' then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  if jsonb_typeof(p_receipt->'gameSeeds') is distinct from 'array' then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  if jsonb_array_length(p_receipt->'gameSeeds') < 1 then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  case p_kind
    when 'fixed-five' then
      insert into public.fixed_five_verification_receipts
        (room_id, participant_id, receipt_id, receipt)
        values (p_room_id, v_participant_id, p_receipt_id, p_receipt)
        on conflict (room_id, participant_id)
        do update set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
      update public.fixed_five_rooms
        set revision = revision + 1, updated_at = now()
        where id = p_room_id;
    when 'havoc' then
      insert into public.havoc_multiplayer_verification_receipts
        (room_id, participant_id, receipt_id, receipt)
        values (p_room_id, v_participant_id, p_receipt_id, p_receipt)
        on conflict (room_id, participant_id)
        do update set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
      update public.havoc_multiplayer_rooms
        set revision = revision + 1, updated_at = now()
        where id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
  if p_kind = 'fixed-five' then
    return jsonb_build_object('accepted', true, 'receiptId', p_receipt_id,
      'revision', v_revision + 1);
  end if;
  return jsonb_build_object(
    'accepted', true, 'rejectionCode', null,
    'receiptId', p_receipt_id, 'revision', v_revision + 1);
end $$;
revoke all on function multiplayer_private.verification_submit(text, uuid, text, jsonb, integer) from public, anon, authenticated;

create or replace function multiplayer_private.rematch(p_kind text, p_room_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_phase text;
  v_versions jsonb;
  v_successor_room_id uuid;
  v_mode text;
  v_source_mode text;
  v_variant text;
  v_caller_seat text;
  v_new_id uuid;
  v_code text;
  v_seed text;
  v_tries integer := 0;
  v_recent integer;
  v_deadline timestamptz;
  v_existing_code text;
begin
  perform multiplayer_private.require_actor();
  case p_kind
    when 'fixed-five' then
      select phase, versions, successor_room_id, mode, source_mode, variant
        into v_phase, v_versions, v_successor_room_id, v_mode, v_source_mode, v_variant
        from public.fixed_five_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_caller_seat from public.fixed_five_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      if v_phase <> 'completed' then raise exception 'phase' using errcode = 'P0001'; end if;
    when 'havoc' then
      select phase, versions, successor_room_id, variant
        into v_phase, v_versions, v_successor_room_id, v_variant
        from public.havoc_multiplayer_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_caller_seat from public.havoc_multiplayer_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      if v_phase <> 'championship' then raise exception 'phase' using errcode = 'P0001'; end if;
    else raise exception 'invalid-mode';
  end case;
  if v_successor_room_id is not null then
    case p_kind
      when 'fixed-five' then
        select code into v_existing_code from public.fixed_five_rooms
          where id = v_successor_room_id limit 1;
      when 'havoc' then
        select code into v_existing_code from public.havoc_multiplayer_rooms
          where id = v_successor_room_id limit 1;
      else raise exception 'invalid-mode';
    end case;
    if found then
      return jsonb_build_object('room_id', v_successor_room_id, 'code', v_existing_code);
    end if;
  end if;
  case p_kind
    when 'fixed-five' then
      select count(*) into v_recent from public.fixed_five_rooms
        where created_at > now() - interval '1 minute'
        and id in (select room_id from public.fixed_five_room_members where uid = auth.uid());
    when 'havoc' then
      select count(*) into v_recent from public.havoc_multiplayer_rooms
        where created_at > now() - interval '1 minute'
        and id in (select room_id from public.havoc_multiplayer_room_members where uid = auth.uid());
    else raise exception 'invalid-mode';
  end case;
  if v_recent >= 10 then
    raise exception 'rate-limit' using errcode = 'P0001';
  end if;
  case p_kind
    when 'fixed-five' then
      if not public.fixed_five_versions_valid(v_versions) then
        raise exception 'invalid versions' using errcode = '22023';
      end if;
    when 'havoc' then
      if not public.havoc_multiplayer_versions_valid(v_versions) then
        raise exception 'invalid versions' using errcode = '22023';
      end if;
    else raise exception 'invalid-mode';
  end case;
  v_seed := encode(extensions.gen_random_bytes(16), 'hex');
  if p_kind = 'fixed-five' then
    if v_mode = 'sandbox-shared-82' then
      v_deadline := now() + interval '5 minutes';
    else
      v_deadline := now() + interval '90 seconds';
    end if;
  end if;
  loop
    case p_kind
      when 'fixed-five' then
        v_code := public.fixed_five_random_code();
      when 'havoc' then
        v_code := public.havoc_multiplayer_random_code();
      else raise exception 'invalid-mode';
    end case;
    begin
      case p_kind
        when 'fixed-five' then
          insert into public.fixed_five_rooms
            (mode, source_mode, variant, versions, root_seed, code, code_active, code_expires_at,
             phase, deadline_at, deadline_cursor, deadline_participant, deadline_pick_ordinal)
            values (v_mode, v_source_mode, v_variant, v_versions, v_seed, v_code, true,
              now() + interval '15 minutes', 'lobby', v_deadline, 'lobby', 'p1', 0)
            returning id into v_new_id;
        when 'havoc' then
          insert into public.havoc_multiplayer_rooms
            (versions, variant, root_seed, code, code_active, code_expires_at, phase)
            values (v_versions, v_variant, v_seed, v_code, true,
              now() + interval '15 minutes', 'lobby')
            returning id into v_new_id;
        else raise exception 'invalid-mode';
      end case;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 20 then raise exception 'code collision retry exhausted'; end if;
    end;
  end loop;
  case p_kind
    when 'fixed-five' then
      insert into public.fixed_five_room_members (room_id, uid, participant_id)
        values (v_new_id, auth.uid(), v_caller_seat)
        on conflict (room_id, participant_id) do nothing;
      update public.fixed_five_rooms
        set successor_room_id = v_new_id, updated_at = now()
        where id = p_room_id;
    when 'havoc' then
      insert into public.havoc_multiplayer_room_members (room_id, uid, participant_id)
        values (v_new_id, auth.uid(), v_caller_seat)
        on conflict (room_id, participant_id) do nothing;
      update public.havoc_multiplayer_rooms
        set successor_room_id = v_new_id, updated_at = now()
        where id = p_room_id;
    else raise exception 'invalid-mode';
  end case;
  return jsonb_build_object('room_id', v_new_id, 'code', v_code);
end $$;
revoke all on function multiplayer_private.rematch(text, uuid) from public, anon, authenticated;

create or replace function public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer default '-1'::integer) returns jsonb
    language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'unsupported-protocol'
    using detail = jsonb_build_object('reason', 'unsupported-version', 'required', 2)::text,
    hint = 'Reload the page to update, then start a new room.';
end;
$$;

create or replace function public.multiplayer_room_sync(p_mode text, p_room_id uuid, p_after_ordinal integer default '-1'::integer, p_protocol_version smallint default null::smallint) returns jsonb
    language plpgsql stable security definer set search_path = '' as $$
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

create or replace function public.multiplayer_verify_rematch(p_kind text, p_previous_room_id uuid, p_room_id uuid, p_protocol_version integer) returns boolean
    language plpgsql stable security definer set search_path = '' as $$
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
    or p_kind <> 'havoc' then
    return false;
  end if;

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
