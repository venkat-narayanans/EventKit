-- What the admin panel needs on top of 003: reading people and logs in pages, private staff
-- notes, alerts, settings, webhook receipts and daily copies of the data.
--
-- As in 003, the tables are out of reach of the Supabase API, and only service_role may run
-- the functions. Everything here is new. No existing table is changed.

create table app.staff_notes (
  id bigint generated always as identity primary key,
  space text not null,
  record_type text not null check (record_type in ('user', 'organizer', 'event')),
  record_id text not null,
  body text not null check (length(body) between 1 and 2000),
  author_id uuid not null references app.users (id),
  created_at timestamptz not null default now()
);
create index staff_notes_by_record on app.staff_notes (space, record_type, record_id, id desc);
create index staff_notes_by_author on app.staff_notes (author_id);

-- The same problem again raises the count of its open alert instead of adding a row.
create table app.alerts (
  id bigint generated always as identity primary key,
  space text not null,
  alert_key text not null,
  severity text not null check (severity in ('info', 'warning', 'serious')),
  title text not null,
  details jsonb not null default '{}'::jsonb,
  count integer not null default 1,
  status text not null default 'open' check (status in ('open', 'checked', 'fixed')),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  handled_by uuid references app.users (id),
  handled_at timestamptz,
  emailed_at timestamptz
);
create unique index alerts_one_unfixed on app.alerts (space, alert_key) where status <> 'fixed';
create index alerts_recent on app.alerts (space, last_at desc);
create index alerts_by_handler on app.alerts (handled_by);

create table app.settings (
  space text not null,
  name text not null,
  value jsonb not null,
  updated_by uuid references app.users (id),
  updated_at timestamptz not null default now(),
  primary key (space, name)
);
create index settings_by_author on app.settings (updated_by);

-- Every webhook once. A repeated one finds its row here and changes nothing.
create table app.webhook_events (
  space text not null,
  provider text not null,
  event_id text not null,
  type text not null default '',
  status text not null default 'received' check (status in ('received', 'done', 'failed')),
  tries integer not null default 1,
  error text not null default '',
  received_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (space, provider, event_id)
);
create index webhook_events_recent on app.webhook_events (space, received_at desc);

create table app.backups (
  id bigint generated always as identity primary key,
  space text not null,
  reason text not null,
  rows jsonb not null,
  row_count integer not null,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  check_ok boolean
);
create index backups_recent on app.backups (space, id desc);

create index audit_log_by_record on app.audit_log (space, record_type, record_id, id desc);
create index security_events_by_type on app.security_events (space, type, id desc);

alter table app.staff_notes enable row level security;
alter table app.alerts enable row level security;
alter table app.settings enable row level security;
alter table app.webhook_events enable row level security;
alter table app.backups enable row level security;

revoke all on app.staff_notes, app.alerts, app.settings, app.webhook_events, app.backups from public;
grant select, insert on app.staff_notes to service_role;
grant select, insert, update on app.alerts, app.settings to service_role;
grant select, insert, update, delete on app.webhook_events, app.backups to service_role;
-- Old security events are cleared after 180 days. The audit log stays for good.
grant delete on app.security_events, app.sessions to service_role;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

-- Text to look for, with the signs that LIKE treats specially made harmless.
create function app.like_text(p_search text) returns text
language sql immutable set search_path = '' as $$
  select '%' || replace(replace(replace(lower(btrim(coalesce(p_search, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;

create function public.app_users_page(
  p_space text, p_search text, p_status text, p_role text, p_sort text, p_down boolean,
  p_offset integer, p_limit integer
) returns jsonb language sql stable set search_path = '' as $$
  with found as (
    select u.id, u.email, u.status, u.organizer_id, u.participant_id, u.created_at, u.last_sign_in_at,
      u.email_verified_at, app.role_of(u.id) as staff_role
    from app.users u
    where u.space = p_space
      and (coalesce(p_search, '') = '' or u.email like app.like_text(p_search))
      and (coalesce(p_status, '') = '' or u.status = p_status)
      and case coalesce(p_role, '')
        when '' then true
        when 'organizer' then u.organizer_id is not null
        when 'participant' then u.participant_id is not null
        when 'staff' then app.role_of(u.id) is not null
        else false end
  ), page as (
    select *, row_number() over (order by
      case when p_sort = 'email' and not p_down then email end asc,
      case when p_sort = 'email' and p_down then email end desc,
      case when p_sort = 'created' and not p_down then created_at end asc,
      case when p_sort = 'created' and p_down then created_at end desc,
      case when p_sort = 'seen' and not p_down then last_sign_in_at end asc nulls first,
      case when p_sort = 'seen' and p_down then last_sign_in_at end desc nulls last,
      email) as place
    from found
    order by place
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 5000)
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'email', email, 'status', status, 'organizerId', organizer_id, 'participantId', participant_id,
      'staffRole', staff_role, 'createdAt', created_at, 'lastSignInAt', last_sign_in_at,
      'emailProven', email_verified_at is not null) order by place) from page), '[]'::jsonb))
$$;

create function public.app_user_get(p_space text, p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', u.id, 'email', u.email, 'status', u.status, 'organizerId', u.organizer_id,
    'participantId', u.participant_id, 'staffRole', app.role_of(u.id), 'createdAt', u.created_at,
    'lastSignInAt', u.last_sign_in_at, 'emailProven', u.email_verified_at is not null,
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'kind', s.kind, 'device', s.device, 'ip', s.ip,
        'signedInAt', s.signed_in_at, 'lastUsedAt', s.last_used_at) order by s.last_used_at desc)
      from app.sessions s where s.user_id = u.id and s.ended_at is null and s.expires_at > now()), '[]'::jsonb))
  from app.users u where u.id = p_user and u.space = p_space
$$;

create function public.app_user_find(p_space text, p_email text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', (select id from app.users where space = p_space and email = lower(btrim(p_email))))
$$;

-- Support may do this too: it only makes the person sign in again. Staff logins are left alone.
create function public.app_user_sign_out(
  p_space text, p_actor uuid, p_user uuid, p_ip text, p_device text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_email text;
  v_ended integer;
begin
  if app.role_of(p_actor) is null or not exists (select 1 from app.users where id = p_actor and space = p_space) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select email into v_email from app.users where id = p_user and space = p_space;
  if v_email is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  update app.sessions set ended_at = now(), ended_reason = 'signed_out_by_staff'
  where user_id = p_user and ended_at is null and kind <> 'staff';
  get diagnostics v_ended = row_count;
  perform public.app_audit_add(p_space, p_actor, 'user.sign_out', 'user', p_user::text, null,
    jsonb_build_object('email', v_email, 'signedOut', v_ended), p_ip, p_device);
  return jsonb_build_object('ok', true, 'ended', v_ended);
end $$;

-- Removes what names a person, after they asked for it. The row stays, so that logs still fit.
create function public.app_user_erase(p_space text, p_email text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_user app.users;
begin
  select * into v_user from app.users where space = p_space and email = lower(btrim(p_email)) for update;
  if v_user.id is null then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;
  if app.role_of(v_user.id) is not null then
    return jsonb_build_object('ok', false, 'reason', 'is_staff');
  end if;
  perform public.app_session_end(p_space, v_user.id, null, null, null, 'erased');
  update app.sessions set ip = '', device = '' where user_id = v_user.id;
  delete from app.sign_in_codes where space = p_space and email = v_user.email;
  update app.users set email = 'erased-' || id::text || '@erased.invalid', google_id = null, email_verified_at = null,
    organizer_id = null, participant_id = null
  where id = v_user.id;
  perform public.app_audit_add(p_space, null, 'user.erased', 'user', v_user.id::text, null,
    jsonb_build_object('askedBy', 'the person'), '', '');
  return jsonb_build_object('ok', true, 'changed', true);
end $$;

create function public.app_note_add(
  p_space text, p_actor uuid, p_record_type text, p_record_id text, p_body text
) returns jsonb language plpgsql set search_path = '' as $$
begin
  if app.role_of(p_actor) is null or not exists (select 1 from app.users where id = p_actor and space = p_space) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  insert into app.staff_notes (space, record_type, record_id, body, author_id)
  values (p_space, p_record_type, p_record_id, p_body, p_actor);
  return jsonb_build_object('ok', true);
end $$;

create function public.app_notes(p_space text, p_record_type text, p_record_id text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'body', n.body, 'by', u.email, 'at', n.created_at) order by n.id desc), '[]'::jsonb)
  from app.staff_notes n join app.users u on u.id = n.author_id
  where n.space = p_space and n.record_type = p_record_type and n.record_id = p_record_id
$$;

-- ---------------------------------------------------------------------------
-- Logs
-- ---------------------------------------------------------------------------

create function public.app_audit_page(
  p_space text, p_search text, p_action text, p_record_type text, p_record_id text,
  p_from timestamptz, p_to timestamptz, p_down boolean, p_offset integer, p_limit integer
) returns jsonb language sql stable set search_path = '' as $$
  with found as (
    select a.* from app.audit_log a
    where a.space = p_space
      and (coalesce(p_search, '') = '' or lower(a.actor_email || ' ' || a.action || ' ' || a.record_id || ' '
        || coalesce(a.before::text, '') || ' ' || coalesce(a.after::text, '')) like app.like_text(p_search))
      and (coalesce(p_action, '') = '' or split_part(a.action, '.', 1) = p_action)
      and (coalesce(p_record_type, '') = '' or a.record_type = p_record_type)
      and (coalesce(p_record_id, '') = '' or a.record_id = p_record_id)
      and (p_from is null or a.at >= p_from) and (p_to is null or a.at < p_to)
  ), page as (
    select * from found
    order by case when p_down then id end desc, case when not p_down then id end asc
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 5000)
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'at', at, 'actor', actor_email, 'role', actor_role, 'action', action,
      'recordType', record_type, 'recordId', record_id, 'before', before, 'after', after,
      'ip', ip, 'device', device)
      order by case when p_down then id end desc, case when not p_down then id end asc) from page), '[]'::jsonb))
$$;

create function public.app_security_page(
  p_space text, p_search text, p_types text[], p_from timestamptz, p_down boolean, p_offset integer, p_limit integer
) returns jsonb language sql stable set search_path = '' as $$
  with found as (
    select e.* from app.security_events e
    where e.space = p_space
      and (coalesce(p_search, '') = ''
        or lower(e.type || ' ' || e.email || ' ' || e.ip || ' ' || e.details::text) like app.like_text(p_search))
      and (p_types is null or e.type = any (p_types))
      and (p_from is null or e.at >= p_from)
  ), page as (
    select * from found
    order by case when p_down then id end desc, case when not p_down then id end asc
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 5000)
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'at', at, 'type', type, 'email', email, 'ip', ip, 'details', details)
      order by case when p_down then id end desc, case when not p_down then id end asc) from page), '[]'::jsonb))
$$;

create function public.app_security_counts(p_space text, p_since timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.type, t.n), '{}'::jsonb)
  from (select type, count(*) as n from app.security_events
        where space = p_space and at >= p_since group by type) t
$$;

-- ---------------------------------------------------------------------------
-- Alerts
-- ---------------------------------------------------------------------------

-- "email" is true at most once an hour per problem, so a storm of errors is one message.
create function public.app_alert_raise(
  p_space text, p_key text, p_severity text, p_title text, p_details jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_alert app.alerts;
  v_email boolean;
begin
  insert into app.alerts as a (space, alert_key, severity, title, details)
  values (p_space, p_key, p_severity, p_title, p_details)
  on conflict (space, alert_key) where status <> 'fixed' do update set
    count = a.count + 1, last_at = now(), details = excluded.details, title = excluded.title,
    severity = excluded.severity,
    -- Something that was looked at and happens again an hour later needs a new look.
    status = case when a.status = 'checked' and a.last_at < now() - interval '1 hour' then 'open' else a.status end
  returning * into v_alert;
  v_email := p_severity = 'serious' and v_alert.status = 'open'
    and (v_alert.emailed_at is null or v_alert.emailed_at < now() - interval '1 hour');
  if v_email then
    update app.alerts set emailed_at = now() where id = v_alert.id;
  end if;
  return jsonb_build_object('id', v_alert.id, 'count', v_alert.count, 'email', v_email);
end $$;

create function public.app_alerts_page(p_space text, p_status text, p_offset integer, p_limit integer) returns jsonb
language sql stable set search_path = '' as $$
  with found as (
    select a.*, u.email as handler from app.alerts a left join app.users u on u.id = a.handled_by
    where a.space = p_space and (coalesce(p_status, '') = '' or a.status = p_status)
  ), page as (
    select * from found order by last_at desc offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 500)
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'open', (select count(*) from app.alerts where space = p_space and status = 'open'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'severity', severity, 'title', title, 'details', details, 'count', count, 'status', status,
      'firstAt', first_at, 'lastAt', last_at, 'handledBy', handler, 'handledAt', handled_at)
      order by last_at desc) from page), '[]'::jsonb))
$$;

create function public.app_alert_set(
  p_space text, p_actor uuid, p_alert bigint, p_status text, p_ip text, p_device text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_alert app.alerts;
begin
  if app.role_of(p_actor) is distinct from 'platform_admin'
     or not exists (select 1 from app.users where id = p_actor and space = p_space) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into v_alert from app.alerts where id = p_alert and space = p_space for update;
  if v_alert.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_alert.status = 'fixed' and p_status <> 'fixed' and exists (
    select 1 from app.alerts where space = p_space and alert_key = v_alert.alert_key and status <> 'fixed'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'newer');
  end if;
  update app.alerts set status = p_status, handled_by = p_actor, handled_at = now() where id = p_alert;
  perform public.app_audit_add(p_space, p_actor, 'alert.status', 'alert', p_alert::text,
    jsonb_build_object('title', v_alert.title, 'status', v_alert.status),
    jsonb_build_object('title', v_alert.title, 'status', p_status), p_ip, p_device);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Settings and webhooks
-- ---------------------------------------------------------------------------

create function public.app_settings_read(p_space text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(name, value), '{}'::jsonb) from app.settings where space = p_space
$$;

create function public.app_setting_set(
  p_space text, p_actor uuid, p_name text, p_value jsonb, p_ip text, p_device text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_before jsonb;
begin
  if app.role_of(p_actor) is distinct from 'platform_admin'
     or not exists (select 1 from app.users where id = p_actor and space = p_space) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select value into v_before from app.settings where space = p_space and name = p_name for update;
  insert into app.settings (space, name, value, updated_by) values (p_space, p_name, p_value, p_actor)
  on conflict (space, name) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform public.app_audit_add(p_space, p_actor, 'settings.change', 'setting', p_name,
    v_before, p_value, p_ip, p_device);
  return jsonb_build_object('ok', true);
end $$;

-- True only for the first arrival, or when the earlier one failed.
create function public.app_webhook_take(p_space text, p_provider text, p_event_id text, p_type text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_new boolean;
begin
  insert into app.webhook_events as w (space, provider, event_id, type)
  values (p_space, p_provider, p_event_id, p_type)
  on conflict (space, provider, event_id) do update set tries = w.tries + 1, status = 'received', error = ''
    where w.status = 'failed'
  returning true into v_new;
  return jsonb_build_object('isNew', coalesce(v_new, false));
end $$;

create function public.app_webhook_done(p_space text, p_provider text, p_event_id text, p_error text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  update app.webhook_events set status = case when p_error = '' then 'done' else 'failed' end,
    error = p_error, done_at = now()
  where space = p_space and provider = p_provider and event_id = p_event_id;
  return '{}'::jsonb;
end $$;

create function public.app_webhooks_recent(p_space text, p_limit integer) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', provider, 'eventId', event_id, 'type', type, 'status', status, 'tries', tries,
    'error', error, 'receivedAt', received_at) order by received_at desc), '[]'::jsonb)
  from (select * from app.webhook_events where space = p_space
        order by received_at desc limit least(greatest(p_limit, 1), 200)) w
$$;

-- ---------------------------------------------------------------------------
-- Daily copies of the app's records
-- ---------------------------------------------------------------------------

create function app.row_prefix(p_space text) returns text
language sql immutable set search_path = '' as $$
  select case p_space when 'live' then 'rec:' when 'preview' then 'preview-rec:' else 'rec:' end
$$;

create function app.fingerprint_of(p_rows jsonb) returns text
language sql immutable set search_path = '' as $$
  select md5(coalesce(string_agg((r ->> 'id') || '=' || md5((r -> 'payload')::text), ',' order by r ->> 'id'), ''))
  from jsonb_array_elements(p_rows) r
$$;

create function public.app_backup_take(p_space text, p_reason text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_rows jsonb;
  v_id bigint;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'payload', payload) order by id), '[]'::jsonb) into v_rows
  from public.app_workspace_state where starts_with(id, app.row_prefix(p_space));
  insert into app.backups (space, reason, rows, row_count, fingerprint)
  values (p_space, p_reason, v_rows, jsonb_array_length(v_rows), app.fingerprint_of(v_rows))
  returning id into v_id;
  -- The newest 14 stay.
  delete from app.backups b where b.space = p_space and b.id not in (
    select id from app.backups where space = p_space order by id desc limit 14);
  return jsonb_build_object('ok', true, 'id', v_id, 'rows', jsonb_array_length(v_rows));
end $$;

create function public.app_backups(p_space text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'reason', reason, 'rows', row_count, 'at', created_at, 'checkedAt', checked_at, 'checkOk', check_ok
  ) order by id desc), '[]'::jsonb)
  from app.backups where space = p_space
$$;

-- Rebuilds the copy in a table of its own and compares it with what was saved. Real data is not touched.
create function public.app_backup_check(p_space text, p_backup bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_backup app.backups;
  v_again jsonb;
  v_ok boolean;
begin
  select * into v_backup from app.backups where id = p_backup and space = p_space;
  if v_backup.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  create temporary table backup_trial (id text primary key, payload jsonb not null) on commit drop;
  insert into pg_temp.backup_trial select r ->> 'id', r -> 'payload' from jsonb_array_elements(v_backup.rows) r;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'payload', payload)), '[]'::jsonb) into v_again
  from pg_temp.backup_trial;
  drop table pg_temp.backup_trial;
  v_ok := app.fingerprint_of(v_again) = v_backup.fingerprint and jsonb_array_length(v_again) = v_backup.row_count;
  update app.backups set checked_at = now(), check_ok = v_ok where id = p_backup;
  return jsonb_build_object('ok', v_ok, 'rows', jsonb_array_length(v_again));
end $$;

-- Puts a copy back. It takes a copy of the present state first, so this can be undone too.
-- Not offered in the panel: it is run by hand with scripts/restore-backup.mjs.
create function public.app_backup_restore(p_space text, p_backup bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_backup app.backups;
  v_prefix text := app.row_prefix(p_space);
  v_before jsonb;
begin
  select * into v_backup from app.backups where id = p_backup and space = p_space;
  if v_backup.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if app.fingerprint_of(v_backup.rows) <> v_backup.fingerprint then
    return jsonb_build_object('ok', false, 'reason', 'damaged');
  end if;
  v_before := public.app_backup_take(p_space, 'before a restore');
  -- Servers keep a copy in memory and only look for changed rows. A record made after the
  -- backup is therefore marked as deleted, which is how the app itself deletes.
  update public.app_workspace_state s
  set payload = (s.payload - 'd') || '{"del": true}'::jsonb, updated_at = clock_timestamp()
  where starts_with(s.id, v_prefix) and coalesce(s.payload ->> 'del', '') <> 'true'
    and not exists (select 1 from jsonb_array_elements(v_backup.rows) r where r ->> 'id' = s.id);
  insert into public.app_workspace_state as s (id, payload, updated_at)
  select r ->> 'id', r -> 'payload', clock_timestamp() from jsonb_array_elements(v_backup.rows) r
  on conflict (id) do update set payload = excluded.payload, updated_at = excluded.updated_at
    where s.payload is distinct from excluded.payload;
  return jsonb_build_object('ok', true, 'rows', v_backup.row_count, 'undo', v_before -> 'id');
end $$;

-- Clears what is no longer needed. The audit log is never cleared.
create function public.app_cleanup(p_space text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  delete from app.sign_in_codes where space = p_space and created_at < now() - interval '7 days';
  delete from app.rate_limits where space = p_space and resets_at < now() - interval '1 day';
  delete from app.security_events where space = p_space and at < now() - interval '180 days';
  delete from app.webhook_events where space = p_space and received_at < now() - interval '180 days';
  delete from app.sessions s using app.users u
  where u.id = s.user_id and u.space = p_space
    and coalesce(s.ended_at, s.expires_at) < now() - interval '90 days';
  return '{}'::jsonb;
end $$;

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
