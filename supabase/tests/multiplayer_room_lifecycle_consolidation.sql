-- Behavioral tests for 20261229000001_room_lifecycle_consolidation.sql.
-- Run with: supabase test db
--
-- Verifies the consolidated multiplayer_private leave / timeout_resolve /
-- verification_challenge helpers and their public wrappers preserve the
-- pre-consolidation behavior for Draft Duel, Fixed Five, and Havoc:
-- auth order and errors (28000 anonymous, P0001 membership/authorization),
-- leave bookkeeping (online flag, revision bump), timeout delegation to the
-- untouched per-mode timeout_apply handlers, challenge digests (per-mode
-- prefix, ordered command log), and the unchanged room_join path.
-- Assertions run as the session role with auth claims set via GUCs, the
-- pattern used by multiplayer_internal.sql; everything rolls back.

begin;
select plan(17);

create function public.lc_claim(p_uid text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid)::text, true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
end $$;

create function public.lc_clear_claim() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- Private helpers exist with the consolidated signatures and stay closed.
select has_function('multiplayer_private', 'require_member', array['text', 'uuid'], 'require_member helper exists');
select has_function('multiplayer_private', 'leave_room', array['text', 'uuid'], 'leave_room helper exists');
select has_function('multiplayer_private', 'timeout_resolve', array['text', 'uuid'], 'timeout_resolve helper exists');
select has_function('multiplayer_private', 'verification_challenge', array['text', 'uuid'], 'verification_challenge helper exists');
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'multiplayer_private'
     and p.proname in ('require_member', 'leave_room', 'timeout_resolve', 'verification_challenge')
     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  0, 'consolidated helpers are not executable by clients');
select is(
  (select
    has_function_privilege('authenticated', 'public.draft_duel_leave(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.fixed_five_leave(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.havoc_multiplayer_leave(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.draft_duel_timeout_resolve(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.fixed_five_timeout_resolve(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.havoc_multiplayer_timeout_resolve(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.draft_duel_verification_challenge(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.fixed_five_verification_challenge(uuid)', 'EXECUTE')::integer
    + has_function_privilege('authenticated', 'public.havoc_multiplayer_verification_challenge(uuid)', 'EXECUTE')::integer
    + has_function_privilege('anon', 'public.draft_duel_leave(uuid)', 'EXECUTE')::integer
    + has_function_privilege('anon', 'public.draft_duel_timeout_resolve(uuid)', 'EXECUTE')::integer
    + has_function_privilege('anon', 'public.draft_duel_verification_challenge(uuid)', 'EXECUTE')::integer),
  9, 'public wrapper grants are unchanged (authenticated yes, anon no)');

-- Explicit kind allowlist on every helper.
select public.lc_claim('00000000-0000-4000-8000-000000000001');
select throws_ok($$select multiplayer_private.require_member('unknown-mode', gen_random_uuid())$$, 'P0001', 'invalid-mode', 'require_member allowlists kinds');
select throws_ok($$select multiplayer_private.leave_room('unknown-mode', gen_random_uuid())$$, 'P0001', 'invalid-mode', 'leave_room allowlists kinds');
select throws_ok($$select multiplayer_private.timeout_resolve('unknown-mode', gen_random_uuid())$$, 'P0001', 'invalid-mode', 'timeout_resolve allowlists kinds');
select throws_ok($$select multiplayer_private.verification_challenge('unknown-mode', gen_random_uuid())$$, 'P0001', 'invalid-mode', 'verification_challenge allowlists kinds');
select ok(
  position('multiplayer_private.leave_room' in pg_get_functiondef('public.draft_duel_leave(uuid)'::regprocedure)) > 0
  and position('multiplayer_private.timeout_resolve' in pg_get_functiondef('public.fixed_five_timeout_resolve(uuid)'::regprocedure)) > 0
  and position('multiplayer_private.verification_challenge' in pg_get_functiondef('public.havoc_multiplayer_verification_challenge(uuid)'::regprocedure)) > 0,
  'public wrappers delegate to the private helpers');

-- require_member: members pass in every mode, strangers get membership.
do $$
declare
  v_host constant uuid := '00000000-0000-4000-8000-000000000001';
  v_stranger constant uuid := '00000000-0000-4000-8000-000000000099';
  v_room uuid;
begin
  insert into public.draft_duel_rooms(code, code_expires_at, fairness, presentation, versions, root_seed)
    values('3001', now() + interval '1 hour', 'fair', 'ratings', '{"lifecycle":1}'::jsonb, 'draft-seed-lifecycle') returning id into v_room;
  insert into public.draft_duel_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  insert into public.fixed_five_rooms(code, code_expires_at, mode, source_mode, variant, versions, root_seed)
    values('3002', now() + interval '1 hour', 'duel', 'classic', 'ratings', '{"lifecycle":1}'::jsonb, 'fixed-seed-lifecycle') returning id into v_room;
  insert into public.fixed_five_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  insert into public.havoc_multiplayer_rooms(code, code_expires_at, versions, root_seed)
    values('3003', now() + interval '1 hour', '{"lifecycle":1}'::jsonb, 'havoc-seed-lifecycle') returning id into v_room;
  insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');

  perform public.lc_claim(v_host::text);
  perform multiplayer_private.require_member('draft-duel', (select id from public.draft_duel_rooms where code = '3001'));
  perform multiplayer_private.require_member('fixed-five', (select id from public.fixed_five_rooms where code = '3002'));
  perform multiplayer_private.require_member('havoc', (select id from public.havoc_multiplayer_rooms where code = '3003'));

  perform public.lc_claim(v_stranger::text);
  begin
    perform multiplayer_private.require_member('draft-duel', (select id from public.draft_duel_rooms where code = '3001'));
    raise exception 'non-member unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'draft-duel non-member is membership'; end;
  begin
    perform multiplayer_private.require_member('fixed-five', (select id from public.fixed_five_rooms where code = '3002'));
    raise exception 'non-member unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'fixed-five non-member is membership'; end;
  begin
    perform multiplayer_private.require_member('havoc', (select id from public.havoc_multiplayer_rooms where code = '3003'));
    raise exception 'non-member unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'havoc non-member is membership'; end;
end $$;
select pass('require_member preserves membership semantics in all three modes');

-- Leave: member goes offline and revision bumps once; stranger and
-- anonymous leave change nothing.
do $$
declare
  v_host constant uuid := '00000000-0000-4000-8000-000000000001';
  v_guest constant uuid := '00000000-0000-4000-8000-000000000002';
  v_stranger constant uuid := '00000000-0000-4000-8000-000000000099';
  v_room uuid;
  v_before integer;
begin
  insert into public.draft_duel_rooms(code, code_expires_at, fairness, presentation, versions, root_seed)
    values('3011', now() + interval '1 hour', 'fair', 'ratings', '{"lifecycle":1}'::jsonb, 'draft-seed-lifecycle') returning id into v_room;
  insert into public.draft_duel_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1'), (v_room, v_guest, 'p2');
  select revision into v_before from public.draft_duel_rooms where id = v_room;
  perform public.lc_claim(v_guest::text);
  perform public.draft_duel_leave(v_room);
  assert not (select online from public.draft_duel_room_members where room_id = v_room and uid = v_guest), 'draft-duel leave marks the guest offline';
  assert (select revision from public.draft_duel_rooms where id = v_room) = v_before + 1, 'draft-duel leave bumps revision once';

  insert into public.fixed_five_rooms(code, code_expires_at, mode, source_mode, variant, versions, root_seed)
    values('3012', now() + interval '1 hour', 'duel', 'classic', 'ratings', '{"lifecycle":1}'::jsonb, 'fixed-seed-lifecycle') returning id into v_room;
  insert into public.fixed_five_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1'), (v_room, v_guest, 'p2');
  select revision into v_before from public.fixed_five_rooms where id = v_room;
  perform public.fixed_five_leave(v_room);
  assert not (select online from public.fixed_five_room_members where room_id = v_room and uid = v_guest), 'fixed-five leave marks the guest offline';
  assert (select revision from public.fixed_five_rooms where id = v_room) = v_before + 1, 'fixed-five leave bumps revision once';

  insert into public.havoc_multiplayer_rooms(code, code_expires_at, versions, root_seed)
    values('3013', now() + interval '1 hour', '{"lifecycle":1}'::jsonb, 'havoc-seed-lifecycle') returning id into v_room;
  insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1'), (v_room, v_guest, 'p2');
  select revision into v_before from public.havoc_multiplayer_rooms where id = v_room;
  perform public.havoc_multiplayer_leave(v_room);
  assert not (select online from public.havoc_multiplayer_room_members where room_id = v_room and uid = v_guest), 'havoc leave marks the guest offline';
  assert (select revision from public.havoc_multiplayer_rooms where id = v_room) = v_before + 1, 'havoc leave bumps revision once';

  select id into v_room from public.draft_duel_rooms where code = '3011';
  select revision into v_before from public.draft_duel_rooms where id = v_room;
  perform public.lc_claim(v_stranger::text);
  begin
    perform public.draft_duel_leave(v_room);
    raise exception 'stranger leave unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'stranger leave is membership'; end;
  assert (select revision from public.draft_duel_rooms where id = v_room) = v_before, 'rejected leave does not bump revision';

  perform public.lc_clear_claim();
  begin
    perform public.draft_duel_leave(v_room);
    raise exception 'anonymous leave unexpectedly passed';
  exception when others then assert sqlerrm = 'anonymous session required' and sqlstate = '28000', 'anonymous leave is rejected'; end;
  assert (select revision from public.draft_duel_rooms where id = v_room) = v_before, 'anonymous leave does not bump revision';
end $$;
select pass('leave preserves offline/revision bookkeeping and rejects strangers and anonymous callers');

-- Timeout resolve: a lobby member reaches the per-mode timeout_apply
-- (accepted=false without a due deadline); strangers never reach it.
do $$
declare
  v_host constant uuid := '00000000-0000-4000-8000-000000000001';
  v_stranger constant uuid := '00000000-0000-4000-8000-000000000099';
  v_room uuid;
  v_result jsonb;
begin
  insert into public.draft_duel_rooms(code, code_expires_at, fairness, presentation, versions, root_seed)
    values('3031', now() + interval '1 hour', 'fair', 'ratings', '{"lifecycle":1}'::jsonb, 'draft-seed-lifecycle') returning id into v_room;
  insert into public.draft_duel_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  insert into public.fixed_five_rooms(code, code_expires_at, mode, source_mode, variant, versions, root_seed)
    values('3032', now() + interval '1 hour', 'duel', 'classic', 'ratings', '{"lifecycle":1}'::jsonb, 'fixed-seed-lifecycle') returning id into v_room;
  insert into public.fixed_five_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  insert into public.havoc_multiplayer_rooms(code, code_expires_at, versions, root_seed)
    values('3033', now() + interval '1 hour', '{"lifecycle":1}'::jsonb, 'havoc-seed-lifecycle') returning id into v_room;
  insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');

  perform public.lc_claim(v_host::text);
  v_result := public.draft_duel_timeout_resolve((select id from public.draft_duel_rooms where code = '3031'));
  assert v_result->>'accepted' = 'false', 'draft-duel member resolve reaches timeout_apply';
  v_result := public.fixed_five_timeout_resolve((select id from public.fixed_five_rooms where code = '3032'));
  assert v_result->>'accepted' = 'false', 'fixed-five member resolve reaches timeout_apply';
  v_result := public.havoc_multiplayer_timeout_resolve((select id from public.havoc_multiplayer_rooms where code = '3033'));
  assert v_result->>'accepted' = 'false', 'havoc member resolve reaches timeout_apply';

  perform public.lc_claim(v_stranger::text);
  begin
    perform public.draft_duel_timeout_resolve((select id from public.draft_duel_rooms where code = '3031'));
    raise exception 'non-member resolve unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'draft-duel non-member resolve is membership'; end;
  begin
    perform public.fixed_five_timeout_resolve((select id from public.fixed_five_rooms where code = '3032'));
    raise exception 'non-member resolve unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'fixed-five non-member resolve is membership'; end;
  begin
    perform public.havoc_multiplayer_timeout_resolve((select id from public.havoc_multiplayer_rooms where code = '3033'));
    raise exception 'non-member resolve unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'havoc non-member resolve is membership'; end;

  perform public.lc_clear_claim();
  begin
    perform public.draft_duel_timeout_resolve((select id from public.draft_duel_rooms where code = '3031'));
    raise exception 'anonymous resolve unexpectedly passed';
  exception when others then assert sqlerrm = 'anonymous session required' and sqlstate = '28000', 'anonymous resolve is rejected'; end;
end $$;
select pass('timeout_resolve preserves auth/membership gating and per-mode apply delegation');

-- Verification challenge: digest equals an independently recomputed
-- sha256 over prefix || room || seed || versions || ordered command log.
do $$
declare
  v_host constant uuid := '00000000-0000-4000-8000-000000000001';
  v_guest constant uuid := '00000000-0000-4000-8000-000000000002';
  v_room uuid;
  v_seed text;
  v_versions jsonb;
  v_log text;
  v_got text;
  v_expected text;
begin
  insert into public.draft_duel_rooms(code, code_expires_at, fairness, presentation, versions, root_seed)
    values('3051', now() + interval '1 hour', 'fair', 'ratings', '{"lifecycle":1}'::jsonb, 'draft-seed-lifecycle') returning id into v_room;
  insert into public.draft_duel_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1'), (v_room, v_guest, 'p2');
  insert into public.draft_duel_room_commands(room_id, command_id, ordinal, actor_participant_id, payload)
    values(v_room, 'cmd-b', 1, 'p2', '{"b":2}'::jsonb), (v_room, 'cmd-a', 0, 'p1', '{"a":1}'::jsonb);
  select coalesce(string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal), '') into v_log
    from public.draft_duel_room_commands c where c.room_id = v_room;
  select root_seed, versions into v_seed, v_versions from public.draft_duel_rooms where id = v_room;
  v_expected := encode(extensions.digest('draft-duel-challenge-v1|' || v_room::text || '|' || v_seed || '|' || v_versions::text || '|' || v_log, 'sha256'), 'hex');
  perform public.lc_claim(v_host::text);
  v_got := public.draft_duel_verification_challenge(v_room);
  assert v_got = v_expected, 'draft-duel challenge digest is unchanged';

  insert into public.fixed_five_rooms(code, code_expires_at, mode, source_mode, variant, versions, root_seed)
    values('3052', now() + interval '1 hour', 'duel', 'classic', 'ratings', '{"lifecycle":1}'::jsonb, 'fixed-seed-lifecycle') returning id into v_room;
  insert into public.fixed_five_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1'), (v_room, v_guest, 'p2');
  insert into public.fixed_five_room_commands(room_id, command_id, ordinal, actor_participant_id, payload)
    values(v_room, 'cmd-b', 1, 'p2', '{"b":2}'::jsonb), (v_room, 'cmd-a', 0, 'p1', '{"a":1}'::jsonb);
  select coalesce(string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal), '') into v_log
    from public.fixed_five_room_commands c where c.room_id = v_room;
  select root_seed, versions into v_seed, v_versions from public.fixed_five_rooms where id = v_room;
  v_expected := encode(extensions.digest('fixed-five-challenge-v1|' || v_room::text || '|' || v_seed || '|' || v_versions::text || '|' || v_log, 'sha256'), 'hex');
  v_got := public.fixed_five_verification_challenge(v_room);
  assert v_got = v_expected, 'fixed-five challenge digest is unchanged';

  insert into public.havoc_multiplayer_rooms(code, code_expires_at, versions, root_seed)
    values('3053', now() + interval '1 hour', '{"lifecycle":1}'::jsonb, 'havoc-seed-lifecycle') returning id into v_room;
  insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1'), (v_room, v_guest, 'p2');
  insert into public.havoc_multiplayer_room_commands(room_id, command_id, ordinal, actor_participant_id, payload)
    values(v_room, 'cmd-b', 1, 'p2', '{"b":2}'::jsonb), (v_room, 'cmd-a', 0, 'p1', '{"a":1}'::jsonb);
  select coalesce(string_agg(c.ordinal::text || '|' || c.command_id || '|' || c.actor_participant_id || '|' || c.payload::text, E'\n' order by c.ordinal), '') into v_log
    from public.havoc_multiplayer_room_commands c where c.room_id = v_room;
  select root_seed, versions into v_seed, v_versions from public.havoc_multiplayer_rooms where id = v_room;
  v_expected := encode(extensions.digest('havoc-multiplayer-challenge-v1|' || v_room::text || '|' || v_seed || '|' || v_versions::text || '|' || v_log, 'sha256'), 'hex');
  v_got := public.havoc_multiplayer_verification_challenge(v_room);
  assert v_got = v_expected, 'havoc challenge digest is unchanged';
end $$;
select pass('verification challenges match the pre-consolidation digests in all three modes');

-- Challenge errors keep their order: authorization (missing room) before
-- membership; anonymous always 28000.
do $$
declare
  v_host constant uuid := '00000000-0000-4000-8000-000000000001';
  v_stranger constant uuid := '00000000-0000-4000-8000-000000000099';
  v_room uuid;
begin
  insert into public.draft_duel_rooms(code, code_expires_at, fairness, presentation, versions, root_seed)
    values('3061', now() + interval '1 hour', 'fair', 'ratings', '{"lifecycle":1}'::jsonb, 'draft-seed-lifecycle') returning id into v_room;
  insert into public.draft_duel_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  insert into public.fixed_five_rooms(code, code_expires_at, mode, source_mode, variant, versions, root_seed)
    values('3062', now() + interval '1 hour', 'duel', 'classic', 'ratings', '{"lifecycle":1}'::jsonb, 'fixed-seed-lifecycle') returning id into v_room;
  insert into public.fixed_five_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  insert into public.havoc_multiplayer_rooms(code, code_expires_at, versions, root_seed)
    values('3063', now() + interval '1 hour', '{"lifecycle":1}'::jsonb, 'havoc-seed-lifecycle') returning id into v_room;
  insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');

  perform public.lc_claim(v_host::text);
  begin
    perform public.draft_duel_verification_challenge(gen_random_uuid());
    raise exception 'missing-room challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'authorization' and sqlstate = 'P0001', 'draft-duel missing room is authorization'; end;
  begin
    perform public.fixed_five_verification_challenge(gen_random_uuid());
    raise exception 'missing-room challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'authorization' and sqlstate = 'P0001', 'fixed-five missing room is authorization'; end;
  begin
    perform public.havoc_multiplayer_verification_challenge(gen_random_uuid());
    raise exception 'missing-room challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'authorization' and sqlstate = 'P0001', 'havoc missing room is authorization'; end;

  perform public.lc_claim(v_stranger::text);
  begin
    perform public.draft_duel_verification_challenge((select id from public.draft_duel_rooms where code = '3061'));
    raise exception 'non-member challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'draft-duel non-member challenge is membership'; end;
  begin
    perform public.fixed_five_verification_challenge((select id from public.fixed_five_rooms where code = '3062'));
    raise exception 'non-member challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'fixed-five non-member challenge is membership'; end;
  begin
    perform public.havoc_multiplayer_verification_challenge((select id from public.havoc_multiplayer_rooms where code = '3063'));
    raise exception 'non-member challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'membership' and sqlstate = 'P0001', 'havoc non-member challenge is membership'; end;

  perform public.lc_clear_claim();
  begin
    perform public.havoc_multiplayer_verification_challenge((select id from public.havoc_multiplayer_rooms where code = '3063'));
    raise exception 'anonymous challenge unexpectedly passed';
  exception when others then assert sqlerrm = 'anonymous session required' and sqlstate = '28000', 'anonymous challenge is rejected'; end;
end $$;
select pass('verification challenge error order is preserved in all three modes');

-- room_join is intentionally unchanged: lock-based join, rejoin, and
-- room-full behavior still come from the per-mode functions.
do $$
declare
  v_host constant uuid := '00000000-0000-4000-8000-000000000001';
  v_guest constant uuid := '00000000-0000-4000-8000-000000000002';
  v_third constant uuid := '00000000-0000-4000-8000-000000000003';
  v_room uuid;
  v_result jsonb;
begin
  insert into public.draft_duel_rooms(code, code_expires_at, fairness, presentation, versions, root_seed)
    values('3071', now() + interval '1 hour', 'fair', 'ratings', '{"lifecycle":1}'::jsonb, 'draft-seed-lifecycle') returning id into v_room;
  insert into public.draft_duel_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  perform public.lc_claim(v_guest::text);
  v_result := public.draft_duel_room_join('3071');
  assert v_result->>'participant_id' = 'p2' and (v_result->>'room_id')::uuid = v_room, 'draft-duel guest still joins as p2';
  v_result := public.draft_duel_room_join('3071');
  assert v_result->>'participant_id' = 'p2', 'draft-duel rejoin keeps the seat';
  perform public.lc_claim(v_third::text);
  begin
    perform public.draft_duel_room_join('3071');
    raise exception 'third join unexpectedly passed';
  exception when others then assert sqlerrm = 'room-full' and sqlstate = 'P0001', 'draft-duel third join is room-full'; end;
  assert position('for update' in pg_get_functiondef('public.draft_duel_room_join(text)'::regprocedure)) > 0, 'draft-duel join keeps its room row lock';

  insert into public.fixed_five_rooms(code, code_expires_at, mode, source_mode, variant, versions, root_seed)
    values('3072', now() + interval '1 hour', 'duel', 'classic', 'ratings', '{"lifecycle":1}'::jsonb, 'fixed-seed-lifecycle') returning id into v_room;
  insert into public.fixed_five_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  perform public.lc_claim(v_guest::text);
  v_result := public.fixed_five_room_join('3072');
  assert v_result->>'participant_id' = 'p2' and (v_result->>'room_id')::uuid = v_room, 'fixed-five guest still joins as p2';
  perform public.lc_claim(v_third::text);
  begin
    perform public.fixed_five_room_join('3072');
    raise exception 'third join unexpectedly passed';
  exception when others then assert sqlerrm = 'room-full' and sqlstate = 'P0001', 'fixed-five third join is room-full'; end;
  assert position('for update' in pg_get_functiondef('public.fixed_five_room_join(text)'::regprocedure)) > 0, 'fixed-five join keeps its room row lock';

  insert into public.havoc_multiplayer_rooms(code, code_expires_at, versions, root_seed)
    values('3073', now() + interval '1 hour', '{"lifecycle":1}'::jsonb, 'havoc-seed-lifecycle') returning id into v_room;
  insert into public.havoc_multiplayer_room_members(room_id, uid, participant_id) values(v_room, v_host, 'p1');
  perform public.lc_claim(v_guest::text);
  v_result := public.havoc_multiplayer_room_join('3073');
  assert v_result->>'participant_id' = 'p2' and (v_result->>'room_id')::uuid = v_room, 'havoc guest still joins as p2';
  perform public.lc_claim(v_third::text);
  begin
    perform public.havoc_multiplayer_room_join('3073');
    raise exception 'third join unexpectedly passed';
  exception when others then assert sqlerrm = 'room-full' and sqlstate = 'P0001', 'havoc third join is room-full'; end;
  assert position('for update' in pg_get_functiondef('public.havoc_multiplayer_room_join(text)'::regprocedure)) > 0, 'havoc join keeps its room row lock';
end $$;
select pass('room_join behavior is unchanged in all three modes');

select * from finish();
rollback;
