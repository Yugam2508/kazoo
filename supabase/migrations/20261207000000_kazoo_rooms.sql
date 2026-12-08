-- Kazoo game rooms. Each row holds one room's full state (lobby + match) as JSON.
-- Only the game server (Edge Function, service role) can read or write rooms;
-- players receive their own private view via Realtime broadcasts.

create table if not exists public.kazoo_rooms (
  code text primary key,
  data jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.kazoo_rooms enable row level security; -- no policies: no public access
revoke all on table public.kazoo_rooms from anon, authenticated;

create or replace function public.kazoo_load(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('data', r.data, 'version', r.version)
  from public.kazoo_rooms r
  where r.code = p_code
$$;

-- Deliver messages ([{topic, event, payload}]) on public Realtime topics.
-- Topics are unguessable per-player secrets, so only that player receives them.
create or replace function public.kazoo_send(p_messages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb;
begin
  for m in select value from jsonb_array_elements(coalesce(p_messages, '[]'::jsonb)) loop
    perform realtime.send(m -> 'payload', m ->> 'event', m ->> 'topic', false);
  end loop;
end
$$;

create or replace function public.kazoo_create(p_code text, p_data jsonb, p_messages jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.kazoo_rooms (code, data) values (p_code, p_data)
  on conflict (code) do nothing;
  if not found then
    return false;
  end if;
  perform public.kazoo_send(p_messages);
  return true;
end
$$;

-- Optimistic concurrency: only applies if the room is still at p_version.
-- p_data = null deletes the room.
create or replace function public.kazoo_commit(p_code text, p_version integer, p_data jsonb, p_messages jsonb)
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
  if not found then
    return false;
  end if;
  perform public.kazoo_send(p_messages);
  return true;
end
$$;

revoke execute on function public.kazoo_load(text) from public, anon, authenticated;
revoke execute on function public.kazoo_send(jsonb) from public, anon, authenticated;
revoke execute on function public.kazoo_create(text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.kazoo_commit(text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.kazoo_load(text) to service_role;
grant execute on function public.kazoo_create(text, jsonb, jsonb) to service_role;
grant execute on function public.kazoo_commit(text, integer, jsonb, jsonb) to service_role;

-- Tidy up rooms nobody has touched for a week.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'kazoo-cleanup',
  '17 4 * * *',
  $$delete from public.kazoo_rooms where updated_at < now() - interval '7 days'$$
);
