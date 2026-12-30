-- Fix two pre-existing security/overload defects surfaced by pgTAP:
-- 1. Revoke default PUBLIC/client execute privileges on the two
--    multiplayer_private protocol helpers that lacked explicit revokes.
-- 2. Remove parameter defaults from the 4-argument multiplayer_room_sync so
--    3-argument legacy calls unambiguously resolve to the refusing stub.

revoke all on function multiplayer_private.assert_room_protocol(text, uuid, smallint)
  from public, anon, authenticated;
revoke all on function multiplayer_private.required_room_protocol_version()
  from public, anon, authenticated;

drop function public.multiplayer_room_sync(text, uuid, integer, smallint);

create function public.multiplayer_room_sync(
  p_mode text,
  p_room_id uuid,
  p_after_ordinal integer,
  p_protocol_version smallint
) returns jsonb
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

revoke all on function public.multiplayer_room_sync(text, uuid, integer, smallint) from public, anon;
grant all on function public.multiplayer_room_sync(text, uuid, integer, smallint) to authenticated;
grant all on function public.multiplayer_room_sync(text, uuid, integer, smallint) to service_role;
