-- Run once, after security.sql
alter table courses add column start_time time, add column duration_min int not null default 60 check (duration_min between 5 and 300);
alter table sessions add column ends_at timestamptz;
update sessions set ends_at = created_at + interval '60 minutes';

-- A session ends after the course duration; reopening an ended or closed one restarts the clock
create function set_session_end() returns trigger language plpgsql as
$$ begin
  if tg_op = 'UPDATE' then
    if not new.is_open or (old.is_open and old.ends_at > now()) then return new; end if;
  end if;
  new.ends_at := now() + make_interval(mins => coalesce((select duration_min from courses where id = new.course_id), 60));
  return new;
end $$;
create trigger sessions_end before insert or update of is_open on sessions for each row execute function set_session_end();

create function check_not_ended() returns trigger language plpgsql security definer set search_path = public as
$$ begin
  if new.device_id is not null and (select ends_at from sessions where id = new.session_id) < now() then
    raise exception 'Class time is over'; end if;
  return new;
end $$;
create trigger attendance_time before insert on attendance for each row execute function check_not_ended();

-- JSON results avoid the API's row limit; Row Level Security applies to the caller
create function student_report(p_usn text) returns json language sql stable as
$$ select json_build_object('usn', st.usn, 'name', st.name, 'email', st.email, 'device', st.device_id is not null,
  'classes', coalesce((select json_agg(json_build_object('title', s.title, 'course', coalesce(c.code, 'General'),
      'date', s.created_at, 'present', a.usn is not null) order by s.created_at desc)
    from sessions s left join courses c on c.id = s.course_id
    left join attendance a on a.session_id = s.id and a.usn = st.usn), '[]'))
  from students st where st.usn = p_usn $$;

create function subject_report() returns json language sql stable as
$$ select coalesce(json_agg(r order by r.usn, r.course), '[]') from (
  select st.usn, st.name, c.code as course, count(a.usn) as attended, count(s.id) as total
  from students st cross join courses c
  left join sessions s on s.course_id = c.id
  left join attendance a on a.session_id = s.id and a.usn = st.usn
  group by st.usn, st.name, c.code) r $$;
