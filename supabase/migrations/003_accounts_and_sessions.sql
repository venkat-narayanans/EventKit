-- People, sessions, staff roles, one-time codes, second steps, limits and logs.
--
-- The tables live in the schema "app", which the Supabase API does not serve. The server
-- reaches them only through the functions at the end, and only service_role may run those.
--
-- "space" keeps live, preview and local rows apart, because previews share the live database.
-- Codes, tokens and authenticator secrets arrive here already hashed or encrypted.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to service_role;

create table app.users (
  id uuid primary key default gen_random_uuid(),
  space text not null check (space in ('live', 'preview', 'local')),
  email text not null check (email = lower(btrim(email)) and length(email) between 5 and 160),
  email_verified_at timestamptz,
  google_id text,
  status text not null default 'active' check (status in ('active', 'suspended')),
  -- The accounts of this person in app_workspace_state.
  organizer_id text,
  participant_id text,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz,
  unique (space, email)
);

-- Organiser, judge and participant come from a person's own accounts. Only staff is stored here.
create table app.user_roles (
  id bigint generated always as identity primary key,
  user_id uuid not null references app.users (id),
  role text not null check (role in ('platform_admin', 'support')),
  granted_by uuid references app.users (id),
  granted_at timestamptz not null default now(),
  removed_by uuid references app.users (id),
  removed_at timestamptz
);
create unique index user_roles_one_active on app.user_roles (user_id) where removed_at is null;
create index user_roles_granted_by on app.user_roles (granted_by);
create index user_roles_removed_by on app.user_roles (removed_by);

create table app.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app.users (id),
  kind text not null check (kind in ('organizer', 'participant', 'staff')),
  account_id text,
  token_hash text not null unique,
  signed_in_at timestamptz not null,
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  second_step_at timestamptz,
  -- When the person last proved who they are: a Google sign-in, an email code or the second step.
  confirmed_at timestamptz,
  device text not null default '',
  ip text not null default '',
  ended_at timestamptz,
  ended_reason text
);
create index sessions_open_by_user on app.sessions (user_id, kind) where ended_at is null;

create table app.sign_in_codes (
  id bigint generated always as identity primary key,
  space text not null,
  email text not null,
  code_hash text not null,
  ip_hash text not null,
  tries smallint not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  replaced_at timestamptz
);
create index sign_in_codes_by_email on app.sign_in_codes (space, email, created_at desc);

create table app.second_steps (
  id bigint generated always as identity primary key,
  user_id uuid not null references app.users (id),
  secret_encrypted text not null,
  -- The last 30-second step that was accepted, so that a code works only once.
  last_step bigint not null default 0,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create unique index second_steps_one_confirmed on app.second_steps (user_id) where confirmed_at is not null;
create unique index second_steps_one_pending on app.second_steps (user_id) where confirmed_at is null;

create table app.recovery_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references app.users (id),
  code_hash text not null,
  used_at timestamptz,
  unique (user_id, code_hash)
);

create table app.rate_limits (
  space text not null,
  key_hash text not null,
  hits integer not null,
  resets_at timestamptz not null,
  primary key (space, key_hash)
);

create table app.audit_log (
  id bigint generated always as identity primary key,
  space text not null,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_email text not null default '',
  actor_role text not null default '',
  action text not null,
  record_type text not null default '',
  record_id text not null default '',
  before jsonb,
  after jsonb,
  ip text not null default '',
  device text not null default ''
);
create index audit_log_recent on app.audit_log (space, id desc);

create table app.security_events (
  id bigint generated always as identity primary key,
  space text not null,
  at timestamptz not null default now(),
  type text not null,
  email text not null default '',
  ip text not null default '',
  details jsonb not null default '{}'::jsonb
);
create index security_events_recent on app.security_events (space, id desc);

create function app.refuse_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'The audit log cannot be changed.';
end $$;
create trigger audit_log_is_permanent before update or delete on app.audit_log
  for each row execute function app.refuse_change();
create trigger audit_log_is_never_emptied before truncate on app.audit_log
  for each statement execute function app.refuse_change();

alter table app.users enable row level security;
alter table app.user_roles enable row level security;
alter table app.sessions enable row level security;
alter table app.sign_in_codes enable row level security;
alter table app.second_steps enable row level security;
alter table app.recovery_codes enable row level security;
alter table app.rate_limits enable row level security;
alter table app.audit_log enable row level security;
alter table app.security_events enable row level security;

revoke all on all tables in schema app from public;
grant select, insert, update on app.users, app.user_roles, app.sessions to service_role;
grant select, insert, update, delete
  on app.sign_in_codes, app.second_steps, app.recovery_codes, app.rate_limits to service_role;
grant select, insert on app.audit_log, app.security_events to service_role;

-- ---------------------------------------------------------------------------
-- Functions for the server
-- ---------------------------------------------------------------------------

create function app.role_of(p_user uuid) returns text
language sql stable set search_path = '' as $$
  select r.role from app.user_roles r
  join app.users u on u.id = r.user_id and u.status = 'active'
  where r.user_id = p_user and r.removed_at is null
$$;

-- Starts a login. Staff logins need an active staff role and are useless before the second step.
create function public.app_session_start(
  p_space text, p_email text, p_kind text, p_account_id text, p_token_hash text,
  p_signed_in_at timestamptz, p_lifetime_seconds integer, p_proved_email boolean,
  p_google_id text, p_device text, p_ip text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_user app.users;
  v_id uuid;
begin
  if p_kind = 'staff' then
    -- Never creates a person: staff are invited by email first.
    select * into v_user from app.users where space = p_space and email = p_email for update;
    if v_user.id is null or not p_proved_email or app.role_of(v_user.id) is null then
      return jsonb_build_object('ok', false, 'reason', 'not_staff');
    end if;
  else
    insert into app.users (space, email) values (p_space, p_email)
    on conflict (space, email) do update set email = excluded.email
    returning * into v_user;
  end if;
  if v_user.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'suspended');
  end if;

  update app.users set
    last_sign_in_at = now(),
    email_verified_at = case when p_proved_email then coalesce(email_verified_at, now()) else email_verified_at end,
    google_id = coalesce(p_google_id, google_id),
    organizer_id = case when p_kind = 'organizer' then p_account_id else organizer_id end,
    participant_id = case when p_kind = 'participant' then p_account_id else participant_id end
  where id = v_user.id;

  insert into app.sessions
    (user_id, kind, account_id, token_hash, signed_in_at, expires_at, confirmed_at, device, ip)
  values (v_user.id, p_kind, p_account_id, p_token_hash, p_signed_in_at,
    now() + make_interval(secs => p_lifetime_seconds),
    case when p_proved_email and p_kind <> 'staff' then now() end, p_device, p_ip)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'sessionId', v_id, 'userId', v_user.id);
end $$;

-- The open logins behind these tokens. A staff login also ends after 30 minutes without use.
create function public.app_session_find(p_space text, p_hashes text[]) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_result jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'userId', u.id, 'email', u.email, 'kind', s.kind, 'accountId', s.account_id,
    'signedInAt', s.signed_in_at, 'expiresAt', s.expires_at,
    'secondStepAt', s.second_step_at, 'confirmedAt', s.confirmed_at,
    'role', case when s.kind = 'staff' then app.role_of(u.id) end
  )), '[]'::jsonb) into v_result
  from app.sessions s join app.users u on u.id = s.user_id
  where s.token_hash = any (p_hashes) and u.space = p_space and u.status = 'active'
    and s.ended_at is null and s.expires_at > now()
    and (s.kind <> 'staff'
      or (s.last_used_at > now() - interval '30 minutes' and app.role_of(u.id) is not null));

  -- Written at most once a minute for staff and every five minutes for others.
  update app.sessions s set last_used_at = now()
  where s.id in (select (e ->> 'id')::uuid from jsonb_array_elements(v_result) e)
    and s.last_used_at < now() - case when s.kind = 'staff' then interval '1 minute' else interval '5 minutes' end;
  return v_result;
end $$;

-- Ends logins of one person: one login, all of a kind, or all except one.
create function public.app_session_end(
  p_space text, p_user uuid, p_kind text, p_session uuid, p_except uuid, p_reason text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_count integer;
begin
  update app.sessions s set ended_at = now(), ended_reason = p_reason
  from app.users u
  where u.id = s.user_id and u.space = p_space and s.user_id = p_user and s.ended_at is null
    and (p_kind is null or s.kind = p_kind)
    and (p_session is null or s.id = p_session)
    and (p_except is null or s.id <> p_except);
  get diagnostics v_count = row_count;
  return jsonb_build_object('ended', v_count);
end $$;

create function public.app_session_list(p_space text, p_user uuid, p_kind text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'device', s.device, 'signedInAt', s.signed_in_at, 'lastUsedAt', s.last_used_at
  ) order by s.last_used_at desc), '[]'::jsonb)
  from app.sessions s join app.users u on u.id = s.user_id
  where u.space = p_space and s.user_id = p_user and s.kind = p_kind
    and s.ended_at is null and s.expires_at > now()
$$;

-- Counts one attempt. Two servers counting at once cannot both take the last one.
create function public.app_rate_hit(
  p_space text, p_key_hash text, p_limit integer, p_window_seconds integer
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_hits integer;
  v_resets timestamptz;
begin
  insert into app.rate_limits as r (space, key_hash, hits, resets_at)
  values (p_space, p_key_hash, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (space, key_hash) do update set
    hits = case when r.resets_at <= now() then 1 else least(r.hits + 1, p_limit + 1) end,
    resets_at = case when r.resets_at <= now() then excluded.resets_at else r.resets_at end
  returning hits, resets_at into v_hits, v_resets;
  if random() < 0.02 then
    delete from app.rate_limits where resets_at < now() - interval '1 day';
  end if;
  return jsonb_build_object('allowed', v_hits <= p_limit, 'retryAfterSeconds',
    case when v_hits <= p_limit then 0 else greatest(1, ceil(extract(epoch from v_resets - now())))::integer end);
end $$;

-- Saves a new code and cancels the earlier ones for that address.
create function public.app_code_create(p_space text, p_email text, p_code_hash text, p_ip_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_last timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_space || ':code:' || p_email, 0));
  select max(created_at) into v_last from app.sign_in_codes where space = p_space and email = p_email;
  if v_last > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'wait', 'retryAfterSeconds',
      greatest(1, ceil(extract(epoch from v_last + interval '60 seconds' - now())))::integer);
  end if;
  if (select count(*) from app.sign_in_codes
      where space = p_space and email = p_email and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'limit', 'retryAfterSeconds', 3600);
  end if;
  update app.sign_in_codes set replaced_at = now()
  where space = p_space and email = p_email and used_at is null and replaced_at is null;
  insert into app.sign_in_codes (space, email, code_hash, ip_hash, expires_at)
  values (p_space, p_email, p_code_hash, p_ip_hash, now() + interval '10 minutes');
  if random() < 0.02 then
    delete from app.sign_in_codes where created_at < now() - interval '7 days';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Checks a code. It works once, for 10 minutes, and dies after 5 wrong tries.
create function public.app_code_try(p_space text, p_email text, p_code_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_code app.sign_in_codes;
begin
  select * into v_code from app.sign_in_codes
  where space = p_space and email = p_email and used_at is null and replaced_at is null
  order by id desc limit 1 for update;
  if v_code.id is null or v_code.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if v_code.tries >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  if v_code.code_hash <> p_code_hash then
    update app.sign_in_codes set tries = tries + 1 where id = v_code.id;
    return jsonb_build_object('ok', false,
      'reason', case when v_code.tries + 1 >= 5 then 'too_many' else 'wrong' end);
  end if;
  update app.sign_in_codes set used_at = now() where id = v_code.id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Staff: second step, roles and logs
-- ---------------------------------------------------------------------------

create function public.app_staff_state(p_space text, p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'confirmed', (select jsonb_build_object('secret', s.secret_encrypted, 'since', s.confirmed_at)
      from app.second_steps s where s.user_id = u.id and s.confirmed_at is not null),
    'pending', (select jsonb_build_object('secret', s.secret_encrypted)
      from app.second_steps s where s.user_id = u.id and s.confirmed_at is null),
    'recoveryCodesLeft', (select count(*) from app.recovery_codes c where c.user_id = u.id and c.used_at is null))
  from app.users u where u.id = p_user and u.space = p_space
$$;

-- Prepares a new authenticator. The old one keeps working until the new one is confirmed.
create function public.app_authenticator_begin(p_space text, p_session uuid, p_secret text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_session app.sessions;
begin
  select s.* into v_session from app.sessions s join app.users u on u.id = s.user_id
  where s.id = p_session and u.space = p_space and s.kind = 'staff' and s.ended_at is null;
  if v_session.id is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if exists (select 1 from app.second_steps where user_id = v_session.user_id and confirmed_at is not null)
     and (v_session.second_step_at is null
       or coalesce(v_session.confirmed_at, '-infinity') < now() - interval '10 minutes') then
    return jsonb_build_object('ok', false, 'reason', 'confirm');
  end if;
  delete from app.second_steps where user_id = v_session.user_id and confirmed_at is null;
  insert into app.second_steps (user_id, secret_encrypted) values (v_session.user_id, p_secret);
  return jsonb_build_object('ok', true);
end $$;

-- Replaces a staff login by a new one that has passed the second step.
create function app.staff_session_renew(p_session app.sessions, p_token_hash text) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  update app.sessions set ended_at = now(), ended_reason = 'renewed' where id = p_session.id;
  insert into app.sessions
    (user_id, kind, token_hash, signed_in_at, expires_at, second_step_at, confirmed_at, device, ip)
  values (p_session.user_id, 'staff', p_token_hash, p_session.signed_in_at, p_session.expires_at,
    coalesce(p_session.second_step_at, now()), now(), p_session.device, p_session.ip)
  returning id into v_id;
  return v_id;
end $$;

-- Accepts an authenticator code that the server has checked. Each code works once.
-- With p_recovery_hashes, it confirms the new authenticator and replaces the recovery codes.
create function public.app_authenticator_accept(
  p_space text, p_session uuid, p_step bigint, p_token_hash text, p_recovery_hashes text[]
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_session app.sessions;
  v_step app.second_steps;
begin
  select s.* into v_session from app.sessions s join app.users u on u.id = s.user_id
  where s.id = p_session and u.space = p_space and s.kind = 'staff' and s.ended_at is null
  for update of s;
  if v_session.id is null or app.role_of(v_session.user_id) is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  select * into v_step from app.second_steps
  where user_id = v_session.user_id and (confirmed_at is null) = (p_recovery_hashes is not null)
  for update;
  if v_step.id is null or p_step <= v_step.last_step then
    return jsonb_build_object('ok', false, 'reason', 'wrong');
  end if;
  if p_recovery_hashes is not null then
    if exists (select 1 from app.second_steps where user_id = v_session.user_id and confirmed_at is not null)
       and v_session.second_step_at is null then
      return jsonb_build_object('ok', false, 'reason', 'confirm');
    end if;
    delete from app.second_steps where user_id = v_session.user_id and confirmed_at is not null;
    delete from app.recovery_codes where user_id = v_session.user_id;
    insert into app.recovery_codes (user_id, code_hash) select v_session.user_id, unnest(p_recovery_hashes);
  end if;
  update app.second_steps set last_step = p_step, confirmed_at = coalesce(confirmed_at, now())
  where id = v_step.id;
  return jsonb_build_object('ok', true, 'sessionId', app.staff_session_renew(v_session, p_token_hash));
end $$;

create function public.app_recovery_use(p_space text, p_session uuid, p_code_hash text, p_token_hash text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_session app.sessions;
begin
  select s.* into v_session from app.sessions s join app.users u on u.id = s.user_id
  where s.id = p_session and u.space = p_space and s.kind = 'staff' and s.ended_at is null
  for update of s;
  if v_session.id is null or app.role_of(v_session.user_id) is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  update app.recovery_codes set used_at = now()
  where user_id = v_session.user_id and code_hash = p_code_hash and used_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'wrong');
  end if;
  return jsonb_build_object('ok', true, 'sessionId', app.staff_session_renew(v_session, p_token_hash));
end $$;

create function public.app_audit_add(
  p_space text, p_actor uuid, p_action text, p_record_type text, p_record_id text,
  p_before jsonb, p_after jsonb, p_ip text, p_device text
) returns jsonb language plpgsql set search_path = '' as $$
begin
  insert into app.audit_log
    (space, actor_id, actor_email, actor_role, action, record_type, record_id, before, after, ip, device)
  values (p_space, p_actor,
    coalesce((select email from app.users where id = p_actor), ''), coalesce(app.role_of(p_actor), ''),
    p_action, p_record_type, p_record_id, p_before, p_after, p_ip, p_device);
  return '{}'::jsonb;
end $$;

create function public.app_security_event_add(p_space text, p_type text, p_email text, p_ip text, p_details jsonb)
returns jsonb language plpgsql set search_path = '' as $$
begin
  insert into app.security_events (space, type, email, ip, details)
  values (p_space, p_type, p_email, p_ip, p_details);
  return '{}'::jsonb;
end $$;

create function public.app_staff_list(p_space text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'email', u.email, 'role', r.role, 'since', r.granted_at, 'lastSignInAt', u.last_sign_in_at,
    'hasSecondStep', exists (select 1 from app.second_steps s where s.user_id = u.id and s.confirmed_at is not null)
  ) order by r.role, u.email), '[]'::jsonb)
  from app.user_roles r join app.users u on u.id = r.user_id
  where u.space = p_space and r.removed_at is null
$$;

-- Gives, changes or (with a null role) removes a staff role, ends that person's staff logins
-- and writes the audit log, all at once.
create function public.app_staff_role_set(
  p_space text, p_actor uuid, p_email text, p_role text, p_ip text, p_device text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_user app.users;
  v_before text;
begin
  -- One change at a time, so that two admins cannot remove each other.
  perform pg_advisory_xact_lock(hashtextextended(p_space || ':staff', 0));
  if app.role_of(p_actor) is distinct from 'platform_admin'
     or not exists (select 1 from app.users where id = p_actor and space = p_space) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  insert into app.users (space, email) values (p_space, p_email)
  on conflict (space, email) do update set email = excluded.email
  returning * into v_user;
  select role into v_before from app.user_roles where user_id = v_user.id and removed_at is null;
  if v_before is not distinct from p_role then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;
  if v_before = 'platform_admin' and (
    select count(*) from app.user_roles r join app.users u on u.id = r.user_id
    where u.space = p_space and u.status = 'active' and r.role = 'platform_admin' and r.removed_at is null
  ) <= 1 then
    return jsonb_build_object('ok', false, 'reason', 'last_admin');
  end if;
  update app.user_roles set removed_at = now(), removed_by = p_actor
  where user_id = v_user.id and removed_at is null;
  if p_role is not null then
    insert into app.user_roles (user_id, role, granted_by) values (v_user.id, p_role, p_actor);
  else
    -- Someone who is made staff again later sets up a new authenticator.
    delete from app.second_steps where user_id = v_user.id;
    delete from app.recovery_codes where user_id = v_user.id;
  end if;
  perform public.app_session_end(p_space, v_user.id, 'staff', null, null, 'role_changed');
  perform public.app_audit_add(p_space, p_actor, 'staff.role', 'user', v_user.id::text,
    jsonb_build_object('email', p_email, 'role', v_before),
    jsonb_build_object('email', p_email, 'role', p_role), p_ip, p_device);
  return jsonb_build_object('ok', true, 'changed', true);
end $$;

create function public.app_user_status_set(
  p_space text, p_actor uuid, p_email text, p_status text, p_reason text, p_ip text, p_device text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_user app.users;
begin
  if app.role_of(p_actor) is distinct from 'platform_admin'
     or not exists (select 1 from app.users where id = p_actor and space = p_space) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into v_user from app.users where space = p_space and email = p_email for update;
  if v_user.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p_status = 'suspended' and app.role_of(v_user.id) is not null then
    return jsonb_build_object('ok', false, 'reason', 'is_staff');
  end if;
  update app.users set status = p_status where id = v_user.id;
  if p_status = 'suspended' then
    perform public.app_session_end(p_space, v_user.id, null, null, null, 'suspended');
  end if;
  perform public.app_audit_add(p_space, p_actor, 'user.status', 'user', v_user.id::text,
    jsonb_build_object('email', p_email, 'status', v_user.status),
    jsonb_build_object('email', p_email, 'status', p_status, 'reason', p_reason), p_ip, p_device);
  return jsonb_build_object('ok', true);
end $$;

-- Works once per space: it refuses as soon as anyone has ever been a platform admin.
create function public.app_first_admin(p_space text, p_email text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_user uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_space || ':staff', 0));
  if exists (select 1 from app.user_roles r join app.users u on u.id = r.user_id
             where u.space = p_space and r.role = 'platform_admin') then
    return jsonb_build_object('ok', false, 'reason', 'exists');
  end if;
  insert into app.users (space, email) values (p_space, lower(btrim(p_email)))
  on conflict (space, email) do update set email = excluded.email
  returning id into v_user;
  update app.user_roles set removed_at = now() where user_id = v_user and removed_at is null;
  insert into app.user_roles (user_id, role) values (v_user, 'platform_admin');
  perform public.app_audit_add(p_space, null, 'staff.first_admin', 'user', v_user::text, null,
    jsonb_build_object('email', lower(btrim(p_email)), 'role', 'platform_admin'), '', 'server command');
  return jsonb_build_object('ok', true);
end $$;

-- Copies people who already have an account, so that admins can find them before they sign in again.
insert into app.users (space, email, email_verified_at, organizer_id, participant_id, created_at)
select a.space, a.email,
  case when bool_or(a.google) then now() end,
  max(a.account_id) filter (where a.kind = 'organizers'),
  max(a.account_id) filter (where a.kind = 'participants'),
  coalesce(min(a.created_at), now())
from (
  select case when id like 'rec:%' then 'live' else 'preview' end as space,
    payload ->> 'c' as kind,
    lower(btrim(payload -> 'd' ->> 'email')) as email,
    payload -> 'd' ->> 'id' as account_id,
    payload -> 'd' ->> 'authProvider' = 'google' as google,
    (payload -> 'd' ->> 'createdAt')::timestamptz as created_at
  from public.app_workspace_state
  where (id like 'rec:%' or id like 'preview-rec:%')
    and payload ->> 'c' in ('organizers', 'participants') and payload ? 'd'
) a
where length(a.email) between 5 and 160
group by a.space, a.email
on conflict (space, email) do nothing;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' or (n.nspname = 'public' and p.proname like 'app\_%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
