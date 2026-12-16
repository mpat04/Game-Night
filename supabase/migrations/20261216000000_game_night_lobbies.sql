-- Game Night: guest lobbies.
--
-- Who is *in* a lobby right now (nicknames, colors, sprites, ready state) lives
-- in Supabase Realtime Presence. The database only keeps what must be
-- authoritative: which codes exist, who the host is, whether the lobby is
-- locked, and who was kicked. All access goes through the gn_* functions
-- below; the tables themselves are not readable or writable by clients.

create table if not exists public.gn_lobbies (
  code            text primary key check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  host_id         uuid,
  locked          boolean not null default false,
  created_at      timestamptz not null default now(),
  last_active_at  timestamptz not null default now()
);

create table if not exists public.gn_lobby_members (
  code         text not null references public.gn_lobbies(code) on delete cascade,
  player_id    uuid not null,
  secret_hash  text not null,
  kicked       boolean not null default false,
  joined_at    timestamptz not null default now(),
  primary key (code, player_id)
);

create index if not exists gn_lobbies_last_active_idx on public.gn_lobbies (last_active_at);

alter table public.gn_lobbies enable row level security;
alter table public.gn_lobby_members enable row level security;
revoke all on public.gn_lobbies from anon, authenticated;
revoke all on public.gn_lobby_members from anon, authenticated;

-- A lobby with nobody sending heartbeats for this long is gone.
create or replace function public.gn_lobby_ttl() returns interval
language sql immutable set search_path = '' as $$ select interval '10 minutes' $$;

create or replace function public.gn_hash(p_secret text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')
$$;

-- Removes expired lobbies (members cascade).
create or replace function public.gn_purge_expired() returns void
language sql security definer set search_path = '' as $$
  delete from public.gn_lobbies where last_active_at < now() - public.gn_lobby_ttl();
$$;

-- True when the caller is a non-kicked member of the lobby holding the right secret.
create or replace function public.gn_is_member(p_code text, p_player_id uuid, p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gn_lobby_members m
    where m.code = p_code and m.player_id = p_player_id
      and m.secret_hash = public.gn_hash(p_secret) and not m.kicked
  )
$$;

create or replace function public.gn_lobby_json(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('status', 'ok', 'code', l.code, 'host_id', l.host_id, 'locked', l.locked)
       from public.gn_lobbies l
      where l.code = p_code and l.last_active_at >= now() - public.gn_lobby_ttl()),
    jsonb_build_object('status', 'not_found')
  )
$$;

-- Create a lobby with the caller as host. Returns the lobby.
create or replace function public.gn_create_lobby(p_player_id uuid, p_secret text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  i int;
begin
  if p_player_id is null or coalesce(length(p_secret), 0) < 16 then
    raise exception 'invalid identity';
  end if;
  perform public.gn_purge_expired();
  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    begin
      insert into public.gn_lobbies (code, host_id) values (v_code, p_player_id);
      exit;
    exception when unique_violation then
      -- try another code
    end;
  end loop;
  insert into public.gn_lobby_members (code, player_id, secret_hash)
  values (v_code, p_player_id, public.gn_hash(p_secret));
  return public.gn_lobby_json(v_code);
end $$;

-- Look up a lobby before joining (to show not found / locked screens).
create or replace function public.gn_get_lobby(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.gn_lobby_json(upper(p_code))
$$;

-- Join (or rejoin) a lobby. Statuses: ok, not_found, locked, kicked, bad_secret.
create or replace function public.gn_join_lobby(p_code text, p_player_id uuid, p_secret text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lobby public.gn_lobbies;
  v_member public.gn_lobby_members;
begin
  if p_player_id is null or coalesce(length(p_secret), 0) < 16 then
    raise exception 'invalid identity';
  end if;
  select * into v_lobby from public.gn_lobbies
   where code = upper(p_code) and last_active_at >= now() - public.gn_lobby_ttl()
   for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  select * into v_member from public.gn_lobby_members
   where code = v_lobby.code and player_id = p_player_id;
  if found then
    if v_member.secret_hash <> public.gn_hash(p_secret) then
      return jsonb_build_object('status', 'bad_secret');
    end if;
    if v_member.kicked then
      return jsonb_build_object('status', 'kicked');
    end if;
  else
    if v_lobby.locked then
      return jsonb_build_object('status', 'locked');
    end if;
    insert into public.gn_lobby_members (code, player_id, secret_hash)
    values (v_lobby.code, p_player_id, public.gn_hash(p_secret));
  end if;

  update public.gn_lobbies set last_active_at = now() where code = v_lobby.code;
  return public.gn_lobby_json(v_lobby.code);
end $$;

-- Keeps a lobby alive while anyone is in it. Members call this every minute.
create or replace function public.gn_heartbeat(p_code text, p_player_id uuid, p_secret text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.gn_is_member(p_code, p_player_id, p_secret) then
    return jsonb_build_object('status', 'not_member');
  end if;
  update public.gn_lobbies set last_active_at = now()
   where code = p_code and last_active_at >= now() - public.gn_lobby_ttl();
  return public.gn_lobby_json(p_code);
end $$;

create or replace function public.gn_set_locked(p_code text, p_player_id uuid, p_secret text, p_locked boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.gn_is_member(p_code, p_player_id, p_secret) then
    return jsonb_build_object('status', 'not_member');
  end if;
  update public.gn_lobbies set locked = p_locked, last_active_at = now()
   where code = p_code and host_id = p_player_id;
  if not found then
    return jsonb_build_object('status', 'not_host');
  end if;
  return public.gn_lobby_json(p_code);
end $$;

create or replace function public.gn_kick(p_code text, p_player_id uuid, p_secret text, p_target uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.gn_is_member(p_code, p_player_id, p_secret) then
    return jsonb_build_object('status', 'not_member');
  end if;
  if not exists (select 1 from public.gn_lobbies where code = p_code and host_id = p_player_id) then
    return jsonb_build_object('status', 'not_host');
  end if;
  if p_target = p_player_id then
    return jsonb_build_object('status', 'cannot_kick_self');
  end if;
  update public.gn_lobby_members set kicked = true where code = p_code and player_id = p_target;
  return public.gn_lobby_json(p_code);
end $$;

-- Take over as host when the current host is gone. Only succeeds if the host is
-- still the one the caller saw leave (p_expected_host, null = no host), so two
-- players claiming at once can't both win.
create or replace function public.gn_claim_host(p_code text, p_player_id uuid, p_secret text, p_expected_host uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.gn_is_member(p_code, p_player_id, p_secret) then
    return jsonb_build_object('status', 'not_member');
  end if;
  update public.gn_lobbies set host_id = p_player_id, last_active_at = now()
   where code = p_code and host_id is not distinct from p_expected_host;
  return public.gn_lobby_json(p_code);
end $$;

-- Leave on purpose. If the host leaves, the host seat opens immediately.
create or replace function public.gn_leave(p_code text, p_player_id uuid, p_secret text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.gn_is_member(p_code, p_player_id, p_secret) then
    return jsonb_build_object('status', 'not_member');
  end if;
  update public.gn_lobbies set host_id = null where code = p_code and host_id = p_player_id;
  return public.gn_lobby_json(p_code);
end $$;

-- Only the RPC entry points are callable by clients. (Scoped to gn_* functions
-- so nothing else in this database is affected.)
do $$
declare f text;
begin
  foreach f in array array[
    'gn_lobby_ttl()', 'gn_hash(text)', 'gn_purge_expired()',
    'gn_is_member(text, uuid, text)', 'gn_lobby_json(text)',
    'gn_create_lobby(uuid, text)', 'gn_get_lobby(text)',
    'gn_join_lobby(text, uuid, text)', 'gn_heartbeat(text, uuid, text)',
    'gn_set_locked(text, uuid, text, boolean)', 'gn_kick(text, uuid, text, uuid)',
    'gn_claim_host(text, uuid, text, uuid)', 'gn_leave(text, uuid, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'gn_create_lobby(uuid, text)', 'gn_get_lobby(text)',
    'gn_join_lobby(text, uuid, text)', 'gn_heartbeat(text, uuid, text)',
    'gn_set_locked(text, uuid, text, boolean)', 'gn_kick(text, uuid, text, uuid)',
    'gn_claim_host(text, uuid, text, uuid)', 'gn_leave(text, uuid, text)'
  ] loop
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
