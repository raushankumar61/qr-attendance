-- Run once, after upgrade.sql
alter table students add column device_id text unique;
alter table sessions add column require_network boolean not null default false, add column net inet;

-- Caller's network: the IPv4 address, or the /64 prefix for IPv6
create function client_net() returns inet language sql stable as
$$ select network(set_masklen(ip, case family(ip) when 4 then 32 else 64 end))::inet
   from (select (nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip')::inet as ip) h $$;

create function set_session_net() returns trigger language plpgsql as
$$ begin
  new.net := case when new.require_network then client_net() end;
  if new.require_network and new.net is null then raise exception 'Could not detect your network'; end if;
  return new;
end $$;
create trigger sessions_net before insert on sessions for each row execute function set_session_net();

-- Extra checks run on every student submission (teachers' manual entries have no device_id)
create function guard_attendance() returns trigger language plpgsql security definer set search_path = public as
$$ declare s sessions; bound text;
begin
  if new.device_id is null then return new; end if;
  select * into s from sessions where id = new.session_id;
  if s.require_network and client_net() is distinct from s.net then
    raise exception 'Connect to the same Wi-Fi as your teacher'; end if;
  if exists (select 1 from students where device_id = new.device_id and usn <> new.usn) then
    raise exception 'This device belongs to another student'; end if;
  select device_id into bound from students where usn = new.usn for update;
  if bound is null then update students set device_id = new.device_id where usn = new.usn;
  elsif bound <> new.device_id then
    raise exception 'Use your registered device, or ask your teacher to reset it'; end if;
  return new;
end $$;
create trigger attendance_guard before insert on attendance for each row execute function guard_attendance();
