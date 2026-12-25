-- Run once, after schema.sql
alter table students add column email text unique;
alter table sessions add column lat double precision, add column lng double precision,
  add column require_google boolean not null default false;

create function session_rules(p_session uuid) returns json language sql stable security definer set search_path = public as
$$ select json_build_object('location', lat is not null, 'google', require_google) from sessions where id = p_session $$;

drop function mark_attendance(uuid, text, text, text);
create function mark_attendance(p_session uuid, p_token text, p_usn text, p_device text,
  p_lat double precision default null, p_lng double precision default null) returns text
language plpgsql security definer set search_path = public as
$$ declare w bigint := floor(extract(epoch from now()) / 30); s sessions; st students; metres double precision;
begin
  select * into s from sessions where id = p_session and is_open;
  if not found then raise exception 'This session is closed'; end if;
  if not exists (select 1 from generate_series(w - 3, w) g where token_for(p_session, g) = p_token) then
    raise exception 'QR code expired. Scan it again'; end if;
  if coalesce(length(p_device), 0) < 16 then raise exception 'Invalid device'; end if;
  if s.lat is not null then
    if p_lat is null or p_lng is null then raise exception 'Allow location access to mark attendance'; end if;
    metres := 12742000 * asin(least(1, sqrt(power(sin(radians(p_lat - s.lat) / 2), 2)
      + cos(radians(s.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - s.lng) / 2), 2))));
    if metres > 150 then raise exception 'You are too far from the classroom'; end if;
  end if;
  if s.require_google then
    select x.* into st from students x join auth.identities i on lower(i.identity_data->>'email') = lower(x.email)
      where i.user_id = auth.uid() and i.provider = 'google';
    if not found then raise exception 'Sign in with your registered college Google account'; end if;
  else
    select * into st from students where usn = upper(trim(p_usn));
    if not found then raise exception 'USN not found'; end if;
  end if;
  insert into attendance(session_id, usn, device_id) values (p_session, st.usn, p_device);
  return st.name;
exception when unique_violation then
  raise exception 'Attendance already marked for this student or device';
end $$;

-- Runs with the caller's rights, so Row Level Security applies
create function attendance_report(p_course bigint default null)
returns table (usn text, name text, attended bigint, total bigint, percent numeric) language sql stable as
$$ with s as (select id from sessions where p_course is null or course_id = p_course)
   select st.usn, st.name, count(a.session_id), (select count(*) from s),
     coalesce(round(100.0 * count(a.session_id) / nullif((select count(*) from s), 0), 1), 0)
   from students st left join attendance a on a.usn = st.usn and a.session_id in (select id from s)
   group by st.usn, st.name order by st.usn $$;
