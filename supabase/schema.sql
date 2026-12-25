-- Run once in the SQL editor of a NEW Supabase project.
create extension if not exists pgcrypto with schema extensions;
create table faculty (user_id uuid primary key references auth.users on delete cascade);
create table courses (id bigint generated always as identity primary key, code text unique not null, name text not null);
create table students (usn text primary key check (usn ~ '^[A-Z0-9]{6,15}$'), name text not null);
create table sessions (id uuid primary key default gen_random_uuid(), title text not null,
  course_id bigint references courses on delete set null, is_open boolean not null default true,
  created_at timestamptz not null default now());
create table session_secrets (session_id uuid primary key references sessions on delete cascade,
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex'));
create table attendance (session_id uuid references sessions on delete cascade,
  usn text references students on delete cascade, device_id text,
  marked_at timestamptz not null default now(),
  primary key (session_id, usn), unique (session_id, device_id));

create function is_faculty() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from faculty where user_id = auth.uid()) $$;

do $$ declare t text; begin
  foreach t in array array['faculty','courses','students','sessions','session_secrets','attendance'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  foreach t in array array['courses','students','sessions','attendance'] loop
    execute format('create policy staff on %I for all to authenticated using (is_faculty()) with check (is_faculty())', t);
  end loop;
end $$;

create function make_secret() returns trigger language plpgsql security definer set search_path = public as
$$ begin insert into session_secrets(session_id) values (new.id); return new; end $$;
create trigger sessions_secret after insert on sessions for each row execute function make_secret();

-- A token is valid for one 30-second window
create function token_for(p_session uuid, p_window bigint) returns text
language sql stable security definer set search_path = public as
$$ select left(encode(extensions.hmac(p_window::text, secret, 'sha256'), 'hex'), 16)
   from session_secrets where session_id = p_session $$;
revoke execute on function token_for from public, anon, authenticated;

create function qr_token(p_session uuid) returns text language plpgsql security definer set search_path = public as
$$ begin
  if not is_faculty() then raise exception 'Not allowed'; end if;
  return token_for(p_session, floor(extract(epoch from now()) / 30)::bigint);
end $$;

-- The only thing an anonymous student can do
create function mark_attendance(p_session uuid, p_token text, p_usn text, p_device text) returns text
language plpgsql security definer set search_path = public as
$$ declare w bigint := floor(extract(epoch from now()) / 30); v_name text;
begin
  if not exists (select 1 from sessions where id = p_session and is_open) then
    raise exception 'This session is closed'; end if;
  -- accept the last 4 windows (about 2 minutes) so students have time to type
  if not exists (select 1 from generate_series(w - 3, w) g where token_for(p_session, g) = p_token) then
    raise exception 'QR code expired. Scan it again'; end if;
  if coalesce(length(p_device), 0) < 16 then raise exception 'Invalid device'; end if;
  select name into v_name from students where usn = upper(trim(p_usn));
  if v_name is null then raise exception 'USN not found'; end if;
  insert into attendance(session_id, usn, device_id) values (p_session, upper(trim(p_usn)), p_device);
  return v_name;
exception when unique_violation then
  raise exception 'Attendance already marked for this USN or device';
end $$;

alter publication supabase_realtime add table attendance;

-- After creating a teacher under Authentication > Users:
-- insert into faculty select id from auth.users where email = 'teacher@example.com';
