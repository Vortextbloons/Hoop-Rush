-- Consolidate the remaining duplicated Draft Duel / Fixed Five / Havoc room
-- helpers into static helpers in multiplayer_private, following the
-- 20261229000001 lifecycle pattern: explicit p_kind allowlist, one static
-- branch per mode table, no dynamic SQL. Public signatures, security definer
-- wrappers, grants, auth order, room locking, and error messages/codes are
-- unchanged.
--
-- Consolidated (public RPCs become thin security definer wrappers):
--   - is_member (draft_duel / fixed_five / havoc / cap_rush): identical
--     membership lookup on each mode's room_members table.
--   - commit_fallback (draft_duel / fixed_five / havoc): same validation
--     envelope, room lock, turn/cursor staleness checks, commitment upsert,
--     revision bump, and response shape; only payload shape validation and
--     the per-mode phase reject set differ.
--   - complete (draft_duel / fixed_five / havoc): same auth/member gate,
--     receipt lookup, challenge check, result-digest quorum check, and
--     finalization; only the required phase, quorum source, final room
--     update, and success phase differ.
--   - fail (draft_duel / fixed_five / havoc): same auth/member gate,
--     terminal-phase short circuit, receipt-digest conflict check, and
--     integrity-failed update; only the per-mode conflict/confirmation
--     queries and terminal phase set differ.
--   - verification_submit (draft_duel / fixed_five / havoc): same auth/member
--     gate, receipt envelope checks, phase/stale-revision checks, challenge
--     and command-log validation, gameSeeds checks, and receipt upsert; only
--     the rejection code, strict receipt checks (draft/fixed), result-digest
--     length, and success payload differ.
--   - rematch (draft_duel / fixed_five / havoc): same auth/member/phase gate,
--     successor reuse, rate limit, version validation, code retry loop,
--     member seat copy, successor link, and response; only the room-seat
--     fields and fixed-five deadline differ.
--
-- Deliberately skipped:
--   - room_preview (draft_duel / fixed_five / havoc): each mode returns a
--     distinct preview JSON shape; the shared 3-line preamble is already
--     composed from multiplayer_private helpers (validate_code,
--     require_actor, record_attempt), so a CASE helper would not remove
--     meaningful duplication.
--   - cron_tick (draft_duel / fixed_five / havoc / cap_rush): timeout sweep,
--     code deactivation, phase expiry sets, and deletion cutoffs/ordering
--     differ per table; a static CASE helper would just relocate the four
--     bodies with near-zero savings.
--   - versions_valid (draft_duel / fixed_five / havoc): required key sets,
--     value-length and hash rules, and server-version tables differ per
--     mode; there is no shared body beyond the function shell.
--   - cap_rush_multiplayer_* other than is_member: complete/fail/verification
--     submit signatures and table/phase shapes differ (void returns, receipt
--     keyed by participant_id, code handling, room preview returns full room
--     JSON), so they are not forced into the three-mode helpers.

create or replace function multiplayer_private.is_member(p_kind text, p_room_id uuid)
returns boolean language plpgsql stable set search_path = '' as $$
begin
  case p_kind
    when 'draft-duel' then
      return exists (select 1 from public.draft_duel_room_members m where m.room_id = p_room_id and m.uid = auth.uid());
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
    when 'draft-duel' then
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
    when 'draft-duel' then
      select phase, revision, deadline_participant, deadline_cursor, deadline_pick_ordinal
        into v_phase, v_revision, v_deadline_participant, v_deadline_cursor, v_deadline_pick_ordinal
        from public.draft_duel_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_participant_id from public.draft_duel_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      if v_phase <> 'drafting' then
        return jsonb_build_object('stored', false, 'accepted', false, 'rejectionCode', 'phase',
          'roomId', p_room_id, 'revision', v_revision);
      end if;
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
    when 'draft-duel' then
      insert into public.draft_duel_deadline_commitments
        (room_id, cursor, participant_id, pick_ordinal, payload)
        values (p_room_id, v_deadline_cursor, v_participant_id, v_deadline_pick_ordinal, p_payload)
        on conflict (room_id, cursor, participant_id)
        do update set pick_ordinal = excluded.pick_ordinal, payload = excluded.payload, updated_at = now();
      update public.draft_duel_rooms
        set deadline_fallback = p_payload, revision = revision + 1, updated_at = now()
        where id = p_room_id;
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
    when 'draft-duel' then
      select phase into v_phase from public.draft_duel_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('draft-duel', p_room_id);
      if v_phase in ('integrity-failed', 'expired') then
        return jsonb_build_object('completed', false, 'phase', v_phase);
      end if;
      if v_phase <> 'championship' then
        return jsonb_build_object('completed', false, 'rejectionCode', 'phase', 'phase', v_phase);
      end if;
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
    when 'draft-duel' then
      select r.receipt into v_receipt
        from public.draft_duel_verification_receipts r
        where r.room_id = p_room_id and r.receipt_id = p_receipt_id
        limit 1;
      if not found then
        return jsonb_build_object('completed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
      end if;
      v_challenge := public.draft_duel_verification_challenge(p_room_id);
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
    when 'draft-duel' then
      select count(distinct r.participant_id) into v_seats
        from public.draft_duel_verification_receipts r
        where r.room_id = p_room_id and r.receipt->>'resultDigest' = v_result_digest;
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
    when 'draft-duel' then
      update public.draft_duel_rooms
        set confirmed_digest = v_result_digest, updated_at = now()
        where id = p_room_id;
      update public.draft_duel_room_members set locked = true where room_id = p_room_id;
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
    when 'draft-duel' then
      select phase into v_phase from public.draft_duel_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      perform multiplayer_private.require_member('draft-duel', p_room_id);
      if v_phase in ('integrity-failed', 'expired') then
        return jsonb_build_object('failed', v_phase = 'integrity-failed', 'phase', v_phase);
      end if;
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
    when 'draft-duel' then
      select count(distinct r.receipt->>'receiptDigest') into v_receipt_digests
        from public.draft_duel_verification_receipts r
        where r.room_id = p_room_id and r.receipt->>'receiptDigest' is not null;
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
      when 'draft-duel' then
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
          return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
        end if;
        if not exists (
          select 1 from public.draft_duel_room_commands c
          where c.room_id = p_room_id and c.payload->>'kind' = 'confirm-result'
            and c.payload->>'verified' = 'false'
            and exists (select 1 from public.draft_duel_room_members m
              where m.room_id = p_room_id and m.participant_id = c.actor_participant_id)
        ) then
          return jsonb_build_object('failed', false, 'rejectionCode', 'not-ready', 'phase', v_phase);
        end if;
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
    when 'draft-duel' then
      update public.draft_duel_rooms
        set phase = 'integrity-failed', code_active = false, code = null,
            code_expires_at = null, updated_at = now()
        where id = p_room_id;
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
    when 'draft-duel' then
      select phase, revision, root_seed, versions
        into v_phase, v_revision, v_root_seed, v_versions
        from public.draft_duel_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_participant_id from public.draft_duel_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      v_required_phase := 'championship';
      v_error_code := 'invalid-receipt';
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
  if p_kind in ('draft-duel', 'fixed-five') then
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
    when 'draft-duel' then
      v_challenge := public.draft_duel_verification_challenge(p_room_id);
    when 'fixed-five' then
      v_challenge := public.fixed_five_verification_challenge(p_room_id);
    when 'havoc' then
      v_challenge := public.havoc_multiplayer_verification_challenge(p_room_id);
    else raise exception 'invalid-mode';
  end case;
  if (p_receipt->>'challenge') is distinct from v_challenge then
    return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
  end if;
  if p_kind in ('draft-duel', 'fixed-five') then
    if p_receipt->'participantIds' is distinct from '["p1", "p2"]'::jsonb then
      return jsonb_build_object('accepted', false, 'rejectionCode', v_error_code, 'revision', v_revision);
    end if;
  end if;
  case p_kind
    when 'draft-duel' then
      select coalesce(jsonb_agg(c.command_id order by c.ordinal), '[]'::jsonb)
        into v_command_ids
        from public.draft_duel_room_commands c
        where c.room_id = p_room_id;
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
    when 'draft-duel' then
      insert into public.draft_duel_verification_receipts
        (room_id, participant_id, receipt_id, receipt)
        values (p_room_id, v_participant_id, p_receipt_id, p_receipt)
        on conflict (room_id, participant_id)
        do update set receipt_id = excluded.receipt_id, receipt = excluded.receipt, created_at = now();
      update public.draft_duel_rooms
        set revision = revision + 1, updated_at = now()
        where id = p_room_id;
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
  v_fairness text;
  v_presentation text;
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
    when 'draft-duel' then
      select phase, versions, successor_room_id, fairness, presentation
        into v_phase, v_versions, v_successor_room_id, v_fairness, v_presentation
        from public.draft_duel_rooms where id = p_room_id for update;
      if not found then raise exception 'authorization' using errcode = 'P0001'; end if;
      select participant_id into v_caller_seat from public.draft_duel_room_members
        where room_id = p_room_id and uid = auth.uid() limit 1;
      if not found then raise exception 'membership' using errcode = 'P0001'; end if;
      if v_phase <> 'championship' then raise exception 'phase' using errcode = 'P0001'; end if;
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
      when 'draft-duel' then
        select code into v_existing_code from public.draft_duel_rooms
          where id = v_successor_room_id limit 1;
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
    when 'draft-duel' then
      select count(*) into v_recent from public.draft_duel_rooms
        where created_at > now() - interval '1 minute'
        and id in (select room_id from public.draft_duel_room_members where uid = auth.uid());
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
    when 'draft-duel' then
      if not public.draft_duel_versions_valid(v_versions) then
        raise exception 'invalid versions' using errcode = '22023';
      end if;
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
      when 'draft-duel' then
        v_code := public.draft_duel_random_code();
      when 'fixed-five' then
        v_code := public.fixed_five_random_code();
      when 'havoc' then
        v_code := public.havoc_multiplayer_random_code();
      else raise exception 'invalid-mode';
    end case;
    begin
      case p_kind
        when 'draft-duel' then
          insert into public.draft_duel_rooms
            (fairness, presentation, versions, root_seed, code, code_active, code_expires_at, phase)
            values (v_fairness, v_presentation, v_versions, v_seed, v_code, true,
              now() + interval '15 minutes', 'lobby')
            returning id into v_new_id;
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
    when 'draft-duel' then
      insert into public.draft_duel_room_members (room_id, uid, participant_id)
        values (v_new_id, auth.uid(), v_caller_seat)
        on conflict (room_id, participant_id) do nothing;
      update public.draft_duel_rooms
        set successor_room_id = v_new_id, updated_at = now()
        where id = p_room_id;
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

create or replace function public.draft_duel_is_member(p_room_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select multiplayer_private.is_member('draft-duel', p_room_id);
$$;

create or replace function public.fixed_five_is_member(p_room_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select multiplayer_private.is_member('fixed-five', p_room_id);
$$;

create or replace function public.havoc_multiplayer_is_member(p_room_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  select multiplayer_private.is_member('havoc', p_room_id);
$$;

create or replace function public.cap_rush_multiplayer_is_member(p_room_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select multiplayer_private.is_member('cap-rush', p_room_id);
$$;

create or replace function public.draft_duel_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.commit_fallback('draft-duel', p_room_id, p_cursor, p_payload, p_expected_revision); end $$;

create or replace function public.fixed_five_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.commit_fallback('fixed-five', p_room_id, p_cursor, p_payload, p_expected_revision); end $$;

create or replace function public.havoc_multiplayer_commit_fallback(p_room_id uuid, p_cursor text, p_payload jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.commit_fallback('havoc', p_room_id, p_cursor, p_payload, p_expected_revision); end $$;

create or replace function public.draft_duel_complete(p_room_id uuid, p_receipt_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.complete_room('draft-duel', p_room_id, p_receipt_id); end $$;

create or replace function public.fixed_five_complete(p_room_id uuid, p_receipt_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.complete_room('fixed-five', p_room_id, p_receipt_id); end $$;

create or replace function public.havoc_multiplayer_complete(p_room_id uuid, p_receipt_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.complete_room('havoc', p_room_id, p_receipt_id); end $$;

create or replace function public.draft_duel_fail(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.fail_room('draft-duel', p_room_id); end $$;

create or replace function public.fixed_five_fail(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.fail_room('fixed-five', p_room_id); end $$;

create or replace function public.havoc_multiplayer_fail(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.fail_room('havoc', p_room_id); end $$;

create or replace function public.draft_duel_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.verification_submit('draft-duel', p_room_id, p_receipt_id, p_receipt, p_expected_revision); end $$;

create or replace function public.fixed_five_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.verification_submit('fixed-five', p_room_id, p_receipt_id, p_receipt, p_expected_revision); end $$;

create or replace function public.havoc_multiplayer_verification_submit(p_room_id uuid, p_receipt_id text, p_receipt jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.verification_submit('havoc', p_room_id, p_receipt_id, p_receipt, p_expected_revision); end $$;

create or replace function public.draft_duel_rematch(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.rematch('draft-duel', p_room_id); end $$;

create or replace function public.fixed_five_rematch(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.rematch('fixed-five', p_room_id); end $$;

create or replace function public.havoc_multiplayer_rematch(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin return multiplayer_private.rematch('havoc', p_room_id); end $$;
