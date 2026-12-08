-- Deliver player updates from the Edge Function via the Realtime REST API instead
-- of realtime.send(): database broadcast needs realtime.messages partitions that a
-- fresh/idle project may not have yet, and silently drops messages without them.
--
-- These replace kazoo_create/kazoo_commit/kazoo_send from the previous migration,
-- which are no longer called (still service-role only).

create or replace function public.kazoo_room_create(p_code text, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.kazoo_rooms (code, data) values (p_code, p_data)
  on conflict (code) do nothing;
  return found;
end
$$;

-- Optimistic concurrency: only applies if the room is still at p_version.
-- p_data = null deletes the room.
create or replace function public.kazoo_room_commit(p_code text, p_version integer, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_data is null then
    delete from public.kazoo_rooms where code = p_code and version = p_version;
  else
    update public.kazoo_rooms
    set data = p_data, version = version + 1, updated_at = now()
    where code = p_code and version = p_version;
  end if;
  return found;
end
$$;

revoke execute on function public.kazoo_room_create(text, jsonb) from public, anon, authenticated;
revoke execute on function public.kazoo_room_commit(text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.kazoo_room_create(text, jsonb) to service_role;
grant execute on function public.kazoo_room_commit(text, integer, jsonb) to service_role;
