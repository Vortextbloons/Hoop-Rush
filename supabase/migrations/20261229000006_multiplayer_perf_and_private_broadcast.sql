-- Multiplayer performance slice:
-- 1. Authorize private realtime broadcast topics for fixed-five and
--    cap-rush-multiplayer rooms (havoc-multiplayer already has policies),
--    using the same strict anchored UUID topic pattern as the existing
--    profile-presence policies so malformed topics are rejected.
-- 2. Remove the six active room/command tables from the supabase_realtime
--    publication and switch them from REPLICA IDENTITY FULL to DEFAULT,
--    eliminating full-row WAL/tooling serialization that nothing consumes
--    (clients poll sync RPCs; realtime Messages policies carry presence).
-- 3. Mark fixed_five_is_member / havoc_multiplayer_is_member STABLE to
--    match cap_rush_multiplayer_is_member (00003 bodies preserved).
-- 4. Wrap auth.uid() in (select ...) in the two fixed-five read policies
--    so Postgres evaluates it once per statement (InitPlan) not per row.
-- 5/6. Collapse cap_rush room JSON / sync member reads from repeated
--    scalar subqueries to one members fetch each, preserving JSON shape,
--    the v2 legacy-version gate, error messages, and grants.
-- 7. fixed_five_command_submit is intentionally unchanged (see note at end).

-- 1. Private broadcast topic policies -------------------------------------
drop policy if exists "ff members read room transient channel" on realtime.messages;
drop policy if exists "ff members send room transient channel" on realtime.messages;
drop policy if exists "cap rush members read room transient channel" on realtime.messages;
drop policy if exists "cap rush members send room transient channel" on realtime.messages;

create policy "ff members read room transient channel" on realtime.messages
  for select to authenticated
  using (public.fixed_five_is_member((substring(realtime.topic(), '^fixed-five:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));

create policy "ff members send room transient channel" on realtime.messages
  for insert to authenticated
  with check (public.fixed_five_is_member((substring(realtime.topic(), '^fixed-five:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));

create policy "cap rush members read room transient channel" on realtime.messages
  for select to authenticated
  using (public.cap_rush_multiplayer_is_member((substring(realtime.topic(), '^cap-rush-multiplayer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));

create policy "cap rush members send room transient channel" on realtime.messages
  for insert to authenticated
  with check (public.cap_rush_multiplayer_is_member((substring(realtime.topic(), '^cap-rush-multiplayer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'::text))::uuid));

-- 2. Publication membership + replica identity ----------------------------
alter publication supabase_realtime drop table
  public.cap_rush_multiplayer_room_commands,
  public.cap_rush_multiplayer_rooms,
  public.fixed_five_room_commands,
  public.fixed_five_rooms,
  public.havoc_multiplayer_room_commands,
  public.havoc_multiplayer_rooms;

alter table public.cap_rush_multiplayer_room_commands replica identity default;
alter table public.cap_rush_multiplayer_rooms replica identity default;
alter table public.fixed_five_room_commands replica identity default;
alter table public.fixed_five_rooms replica identity default;
alter table public.havoc_multiplayer_room_commands replica identity default;
alter table public.havoc_multiplayer_rooms replica identity default;

-- 3. STABLE membership helpers (bodies/grants as in 00003 + baseline) -----
create or replace function public.fixed_five_is_member(p_room_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select multiplayer_private.is_member('fixed-five', p_room_id);
$$;
revoke all on function public.fixed_five_is_member(p_room_id uuid) from public;
grant all on function public.fixed_five_is_member(p_room_id uuid) to anon;
grant all on function public.fixed_five_is_member(p_room_id uuid) to authenticated;
grant all on function public.fixed_five_is_member(p_room_id uuid) to service_role;

create or replace function public.havoc_multiplayer_is_member(p_room_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select multiplayer_private.is_member('havoc', p_room_id);
$$;
revoke all on function public.havoc_multiplayer_is_member(p_room_id uuid) from public;
grant all on function public.havoc_multiplayer_is_member(p_room_id uuid) to anon;
grant all on function public.havoc_multiplayer_is_member(p_room_id uuid) to authenticated;
grant all on function public.havoc_multiplayer_is_member(p_room_id uuid) to service_role;

-- 4. InitPlan-cached auth.uid() in fixed-five read policies ---------------
drop policy "ff members read their room" on public.fixed_five_rooms;
create policy "ff members read their room" on public.fixed_five_rooms
  for select to authenticated
  using (exists (
    select 1
    from public.fixed_five_room_members m
    where m.room_id = fixed_five_rooms.id and m.uid = (select auth.uid())
  ));

drop policy "ff members read their commands" on public.fixed_five_room_commands;
create policy "ff members read their commands" on public.fixed_five_room_commands
  for select to authenticated
  using (exists (
    select 1
    from public.fixed_five_room_members m
    where m.room_id = fixed_five_room_commands.room_id and m.uid = (select auth.uid())
  ));

-- 5. cap_rush_multiplayer_room_json: one room fetch, one members fetch ----
create or replace function public.cap_rush_multiplayer_room_json(p_room_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare
  r public.cap_rush_multiplayer_rooms%rowtype;
  v_state jsonb;
  v_p1_display_name text;
  v_p1_online boolean;
  v_p1_last_seen_at timestamptz;
  v_p2_display_name text;
  v_p2_online boolean;
  v_p2_last_seen_at timestamptz;
begin
  select * into r from public.cap_rush_multiplayer_rooms where id = p_room_id;
  if not found then return null; end if;
  select
    max(m.display_name) filter (where m.participant_id = 'p1'),
    bool_or(m.online) filter (where m.participant_id = 'p1'),
    max(m.last_seen_at) filter (where m.participant_id = 'p1'),
    max(m.display_name) filter (where m.participant_id = 'p2'),
    bool_or(m.online) filter (where m.participant_id = 'p2'),
    max(m.last_seen_at) filter (where m.participant_id = 'p2')
  into v_p1_display_name, v_p1_online, v_p1_last_seen_at,
       v_p2_display_name, v_p2_online, v_p2_last_seen_at
  from public.cap_rush_multiplayer_room_members m
  where m.room_id = r.id;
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
        'displayName', coalesce(v_p1_display_name, 'Host'),
        'online', coalesce(v_p1_online, false),
        'ready', coalesce((v_state->'ready'->>'p1')::boolean, false),
        'lastSeenAt', to_char(v_p1_last_seen_at at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ),
      jsonb_build_object(
        'participantId', 'p2',
        'displayName', coalesce(v_p2_display_name, 'Guest'),
        'online', coalesce(v_p2_online, false),
        'ready', coalesce((v_state->'ready'->>'p2')::boolean, false),
        'lastSeenAt', to_char(v_p2_last_seen_at at time zone 'utc',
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
grant all on function public.cap_rush_multiplayer_room_json(p_room_id uuid) to anon;
grant all on function public.cap_rush_multiplayer_room_json(p_room_id uuid) to authenticated;
grant all on function public.cap_rush_multiplayer_room_json(p_room_id uuid) to service_role;

-- 6. cap_rush_multiplayer_room_sync: single room/members/commands fetch --
create or replace function public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer default '-1'::integer) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare
  r public.cap_rush_multiplayer_rooms%rowtype;
  v_state jsonb;
  v_is_legacy boolean;
  v_is_member boolean;
  v_p1_display_name text;
  v_p1_online boolean;
  v_p1_last_seen_at timestamptz;
  v_p2_display_name text;
  v_p2_online boolean;
  v_p2_last_seen_at timestamptz;
  v_members jsonb;
  v_commands jsonb;
  v_room jsonb;
begin
  select
    coalesce(bool_or(m.uid = auth.uid()), false),
    max(m.display_name) filter (where m.participant_id = 'p1'),
    bool_or(m.online) filter (where m.participant_id = 'p1'),
    max(m.last_seen_at) filter (where m.participant_id = 'p1'),
    max(m.display_name) filter (where m.participant_id = 'p2'),
    bool_or(m.online) filter (where m.participant_id = 'p2'),
    max(m.last_seen_at) filter (where m.participant_id = 'p2'),
    coalesce(jsonb_agg(jsonb_build_object(
      'participant_id', m.participant_id,
      'display_name', m.display_name,
      'online', m.online,
      'ready', false,
      'last_seen_at', to_char(m.last_seen_at at time zone 'utc',
        'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ) order by m.participant_id), '[]'::jsonb)
  into v_is_member,
       v_p1_display_name, v_p1_online, v_p1_last_seen_at,
       v_p2_display_name, v_p2_online, v_p2_last_seen_at,
       v_members
  from public.cap_rush_multiplayer_room_members m
  where m.room_id = p_room_id;
  if not v_is_member then raise exception 'membership'; end if;
  select * into r from public.cap_rush_multiplayer_rooms where id = p_room_id;
  if not found then raise exception 'invalid-room'; end if;
  v_is_legacy := r.settings->'versionLocks'->>'multiplayerVersion' is not null
    and r.settings->'versionLocks'->>'multiplayerVersion' <> 'cap-rush-multiplayer-v2';
  v_state := case when v_is_legacy then null else r.state end;
  v_room := jsonb_build_object(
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
        'displayName', coalesce(v_p1_display_name, 'Host'),
        'online', coalesce(v_p1_online, false),
        'ready', coalesce((v_state->'ready'->>'p1')::boolean, false),
        'lastSeenAt', to_char(v_p1_last_seen_at at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ),
      jsonb_build_object(
        'participantId', 'p2',
        'displayName', coalesce(v_p2_display_name, 'Guest'),
        'online', coalesce(v_p2_online, false),
        'ready', coalesce((v_state->'ready'->>'p2')::boolean, false),
        'lastSeenAt', to_char(v_p2_last_seen_at at time zone 'utc',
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
  if v_is_legacy then
    return jsonb_build_object('room', v_room, 'members', '[]'::jsonb, 'commands', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'command_id', c.command_id,
    'ordinal', c.ordinal,
    'actor_participant_id', c.actor_participant_id,
    'accepted_at', to_char(c.accepted_at at time zone 'utc',
      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'payload', c.payload
  ) order by c.ordinal), '[]'::jsonb)
  into v_commands
  from public.cap_rush_multiplayer_room_commands c
  where c.room_id = p_room_id and c.ordinal > p_after_ordinal;
  return jsonb_build_object(
    'room', v_room,
    'members', v_members,
    'commands', v_commands
  );
end $$;
grant all on function public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer) to anon;
grant all on function public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer) to authenticated;
grant all on function public.cap_rush_multiplayer_room_sync(p_room_id uuid, p_after_ordinal integer) to service_role;

-- 7. fixed_five_command_submit: intentionally unchanged. Its speculative
--    promote-to-simulating update (rolled back to drafting when the shared
--    core rejects) cannot be removed without duplicating or altering
--    multiplayer_private.fixed_five_command_submit_shared82_core: the core
--    requires phase='simulating' for broadcast-start and performs its own
--    membership/stale-revision/eligibility validation, so the wrapper
--    cannot predict acceptance without re-implementing those game rules.
--    The wrapper and core run in the same transaction, so the core's
--    FOR UPDATE re-select does not block on the wrapper's lock. The only
--    avoided cost would be one speculative row update on a rare rejected
--    broadcast-start — not worth protocol risk.
