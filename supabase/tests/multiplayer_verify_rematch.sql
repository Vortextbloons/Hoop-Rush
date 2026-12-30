-- pgTAP tests for public.multiplayer_verify_rematch.
-- Run with: supabase test db
--
-- The predicate is read-only and returns only a boolean. Fixtures are inserted
-- directly as the test session role so each fail-closed branch can be exercised
-- independently; the final havoc cases use the real create, join,
-- command-submit, rematch, and join RPCs.

begin;
select plan(29);

-- 1. Contract and grants.
select has_function(
  'public',
  'multiplayer_verify_rematch',
  array['text', 'uuid', 'uuid', 'integer'],
  'verify-rematch RPC exists with the client contract'
);
select is(
  pg_get_function_arguments(
    'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure
  ),
  'p_kind text, p_previous_room_id uuid, p_room_id uuid, p_protocol_version integer',
  'argument names and types match the client call'
);
select is(
  pg_get_function_result(
    'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure
  ),
  'boolean',
  'the verifier returns only a boolean'
);
select is(
  (select p.provolatile
     from pg_proc p
    where p.oid = 'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure),
  's',
  'the verifier is stable and read-only'
);
select is(
  (select p.prosecdef
     from pg_proc p
    where p.oid = 'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure),
  true,
  'the verifier is security definer so it can read protected membership rows'
);
select ok(
  (select p.proconfig is not null
          and array_to_string(p.proconfig, ',') like 'search_path=%'
     from pg_proc p
    where p.oid = 'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure),
  'the verifier pins an explicit empty search path'
);
select ok(
  not pg_get_functiondef(
    'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure
  ) ~* '(insert\s+into|update\s+public\.|delete\s+from|for\s+update)',
  'the verifier contains no write statements'
);
select is(
  has_function_privilege(
    'authenticated',
    'public.multiplayer_verify_rematch(text, uuid, uuid, integer)',
    'EXECUTE'
  ),
  true,
  'authenticated callers can execute the verifier'
);
select is(
  has_function_privilege(
    'anon',
    'public.multiplayer_verify_rematch(text, uuid, uuid, integer)',
    'EXECUTE'
  ),
  false,
  'anonymous callers cannot execute the verifier'
);
select is(
  (select count(*)::int
     from pg_proc p
     cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    where p.oid = 'public.multiplayer_verify_rematch(text, uuid, uuid, integer)'::regprocedure
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'),
  0,
  'PUBLIC cannot execute the verifier'
);

-- 2. Fixtures.
create table public.mvr_pgtap_ctx (name text primary key, value text);
grant select, insert, update, delete on public.mvr_pgtap_ctx to authenticated;

create function public.mvr_pgtap_claim(p_uid text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid)::text, true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
end $$;

create function public.mvr_pgtap_verify(
  p_kind text,
  p_previous_room_id uuid,
  p_room_id uuid,
  p_protocol_version integer,
  p_uid uuid
) returns boolean
language plpgsql as $$
declare v_result boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid)::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  set local role authenticated;
  v_result := public.multiplayer_verify_rematch(
    p_kind, p_previous_room_id, p_room_id, p_protocol_version
  );
  reset role;
  return v_result;
end $$;

insert into public.mvr_pgtap_ctx (name, value) values
  ('uid_a', '00000000-0000-4000-8000-0000000000a1'),
  ('uid_b', '00000000-0000-4000-8000-0000000000a2'),
  ('uid_c', '00000000-0000-4000-8000-0000000000a3'),
  ('hv_versions', '{"schemaVersion":1,"engineVersion":"engine-v1","rulesVersion":"havoc-rules-v9","mutationCatalogVersion":"havoc-mutations-v8","profileVersion":"profile-v1","dataVersion":"data-v1","catalogVersion":"catalog-v1","catalogHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","profileHash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","multiplayerVersion":"havoc-multiplayer-v2"}');

-- Havoc fixtures.
insert into public.havoc_multiplayer_rooms
  (id, versions, root_seed, phase, successor_room_id, room_protocol_version)
values
  ('22222222-2222-4222-8222-222222222201', '{}'::jsonb, repeat('a', 32), 'championship', '22222222-2222-4222-8222-222222222202', 2),
  ('22222222-2222-4222-8222-222222222202', '{}'::jsonb, repeat('b', 32), 'lobby', null, 2),
  ('22222222-2222-4222-8222-222222222203', '{}'::jsonb, repeat('a', 32), 'championship', '22222222-2222-4222-8222-222222222204', 2),
  ('22222222-2222-4222-8222-222222222204', '{}'::jsonb, repeat('b', 32), 'lobby', null, 2),
  ('22222222-2222-4222-8222-222222222205', '{}'::jsonb, repeat('a', 32), 'championship', '22222222-2222-4222-8222-222222222206', 2),
  ('22222222-2222-4222-8222-222222222206', '{}'::jsonb, repeat('b', 32), 'lobby', null, 2),
  ('22222222-2222-4222-8222-222222222207', '{}'::jsonb, repeat('a', 32), 'championship', '22222222-2222-4222-8222-222222222208', 1),
  ('22222222-2222-4222-8222-222222222208', '{}'::jsonb, repeat('b', 32), 'lobby', null, 2);

insert into public.havoc_multiplayer_room_members (room_id, uid, participant_id)
select id, (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a'), 'p1'
  from public.havoc_multiplayer_rooms
 where id::text like '22222222-2222-4222-8222-2222222222%'
union all
select id, (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_b'), 'p2'
  from public.havoc_multiplayer_rooms
 where id::text like '22222222-2222-4222-8222-2222222222%';

insert into public.havoc_multiplayer_room_commands (room_id, command_id, ordinal, actor_participant_id, payload) values
  ('22222222-2222-4222-8222-222222222201', 'hv-good-request', 0, 'p2', '{"kind":"rematch-request"}'),
  ('22222222-2222-4222-8222-222222222201', 'hv-good-confirm', 1, 'p1', '{"kind":"rematch-confirm"}'),
  ('22222222-2222-4222-8222-222222222204', 'hv-succ-only-request', 0, 'p1', '{"kind":"rematch-request"}'),
  ('22222222-2222-4222-8222-222222222204', 'hv-succ-only-confirm', 1, 'p2', '{"kind":"rematch-confirm"}'),
  ('22222222-2222-4222-8222-222222222207', 'hv-protocol-request', 0, 'p1', '{"kind":"rematch-request"}'),
  ('22222222-2222-4222-8222-222222222207', 'hv-protocol-confirm', 1, 'p2', '{"kind":"rematch-confirm"}');

-- Keep fabricated rooms outside the one-minute rematch rate-limit window; the
-- real flows below create their own fresh rooms.
update public.havoc_multiplayer_rooms
   set created_at = now() - interval '10 minutes'
 where id::text like '22222222-2222-4222-8222-2222222222%';

-- 3. Retired Draft Duel and argument validation.
select is(
  public.mvr_pgtap_verify(
    'fixed-five',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'does not allowlist Fixed Five because its completed phase rejects rematches'
);
select is(
  public.mvr_pgtap_verify(
    'cap-rush',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects non-allowlisted mode kinds'
);
select is(
  public.mvr_pgtap_verify(
    'draft-duel',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects the retired Draft Duel mode'
);
select is(
  public.mvr_pgtap_verify(
    'unknown-mode',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects unknown mode kinds'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    1,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a caller that declares an unsupported protocol version'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    null,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a missing protocol version'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    null,
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a missing predecessor room id'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    null,
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a missing successor room id'
);
select is(
  public.mvr_pgtap_verify(
    null,
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a missing mode kind'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222201',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a room claimed as its own predecessor'
);

-- 4. Havoc behavior.
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  true,
  'accepts a confirmed Havoc rematch where the guest requested and the host confirmed'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_b')
  ),
  true,
  'accepts the same Havoc rematch for the other seat'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222203',
    '22222222-2222-4222-8222-222222222204',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects Havoc commands stored only in the successor'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222205',
    '22222222-2222-4222-8222-222222222206',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects a Havoc rematch without accepted commands'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222207',
    '22222222-2222-4222-8222-222222222208',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  false,
  'rejects an older Havoc predecessor protocol version'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_c')
  ),
  false,
  'rejects a Havoc caller who is not a room member'
);

-- 6. Real RPC flow: Havoc.
set local role authenticated;
do $flow$
begin
  perform public.mvr_pgtap_claim((select value from public.mvr_pgtap_ctx where name = 'uid_a'));
end
$flow$;
with created as (
  select public.havoc_multiplayer_room_create(
    (select value::jsonb from public.mvr_pgtap_ctx where name = 'hv_versions')
  ) as r
)
insert into public.mvr_pgtap_ctx (name, value)
select 'hv_real_prev', r->>'room_id' from created
union all
select 'hv_real_code', r->>'code' from created;
reset role;

set local role authenticated;
do $flow$
begin
  perform public.mvr_pgtap_claim((select value from public.mvr_pgtap_ctx where name = 'uid_b'));
  perform public.havoc_multiplayer_room_join((select value from public.mvr_pgtap_ctx where name = 'hv_real_code'));
end
$flow$;
reset role;

update public.havoc_multiplayer_rooms
   set phase = 'championship'
 where id = (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev');

set local role authenticated;
do $flow$
begin
  perform public.mvr_pgtap_claim((select value from public.mvr_pgtap_ctx where name = 'uid_a'));
  perform public.havoc_multiplayer_command_submit(
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev'),
    'hv-real-request',
    null,
    '{"kind":"rematch-request"}'
  );
end
$flow$;
reset role;

set local role authenticated;
do $flow$
begin
  perform public.mvr_pgtap_claim((select value from public.mvr_pgtap_ctx where name = 'uid_b'));
  perform public.havoc_multiplayer_command_submit(
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev'),
    'hv-real-confirm',
    null,
    '{"kind":"rematch-confirm"}'
  );
end
$flow$;
reset role;

set local role authenticated;
do $flow$
begin
  perform public.mvr_pgtap_claim((select value from public.mvr_pgtap_ctx where name = 'uid_a'));
end
$flow$;
with created as (
  select public.havoc_multiplayer_rematch(
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev')
  ) as r
)
insert into public.mvr_pgtap_ctx (name, value)
select 'hv_real_succ', r->>'room_id' from created
union all
select 'hv_real_succ_code', r->>'code' from created;
reset role;

set local role authenticated;
do $flow$
begin
  perform public.mvr_pgtap_claim((select value from public.mvr_pgtap_ctx where name = 'uid_b'));
  perform public.havoc_multiplayer_room_join((select value from public.mvr_pgtap_ctx where name = 'hv_real_succ_code'));
end
$flow$;
reset role;

select is(
  public.mvr_pgtap_verify(
    'havoc',
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev'),
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_succ'),
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_a')
  ),
  true,
  'verifies a rematch created by the real Havoc RPCs for the host'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev'),
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_succ'),
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_b')
  ),
  true,
  'verifies a rematch created by the real Havoc RPCs for the guest'
);
select is(
  public.mvr_pgtap_verify(
    'havoc',
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_prev'),
    (select value::uuid from public.mvr_pgtap_ctx where name = 'hv_real_succ'),
    2,
    (select value::uuid from public.mvr_pgtap_ctx where name = 'uid_c')
  ),
  false,
  'rejects a nonmember against a real Havoc rematch'
);

select * from finish();
rollback;
