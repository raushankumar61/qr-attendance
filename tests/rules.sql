insert into auth.users values ('00000000-0000-0000-0000-000000000001','t@x');
insert into faculty select id from auth.users;
insert into students(usn,name) values ('1DS22CS001','A'),('1DS22CS002','B');
insert into sessions(id,title) values ('11111111-1111-1111-1111-111111111111','s');
create function public.must_fail(q text, expected text) returns void language plpgsql as
$$ begin
  begin execute q; exception when others then
    if sqlerrm like '%' || expected || '%' then return; end if; raise; end;
  raise 'Should have failed: %', q;
end $$;
set test.uid='00000000-0000-0000-0000-000000000001'; set role authenticated;
select qr_token('11111111-1111-1111-1111-111111111111') as tok \gset
reset role; set test.uid=''; set role anon;
do $$ begin assert (select count(*) from students) = 0, 'anon can read students'; end $$;
select mark_attendance('11111111-1111-1111-1111-111111111111', :'tok', '1ds22cs001', 'device-aaaaaaaaaaaa');
select must_fail(format('select mark_attendance(%L,%L,%L,%L)', '11111111-1111-1111-1111-111111111111', :'tok', '1DS22CS002', 'device-aaaaaaaaaaaa'), 'another student');
select must_fail($$select mark_attendance('11111111-1111-1111-1111-111111111111','bad','1DS22CS002','device-bbbbbbbbbbbb')$$, 'expired');
select must_fail($$select qr_token('11111111-1111-1111-1111-111111111111')$$, 'Not allowed');
reset role; update sessions set lat = 12.9, lng = 77.5; set role anon;
select must_fail(format('select mark_attendance(%L,%L,%L,%L,13.5,77.5)', '11111111-1111-1111-1111-111111111111', :'tok', '1DS22CS002', 'device-bbbbbbbbbbbb'), 'too far');
reset role; update sessions set lat = null, require_google = true; set role anon;
select must_fail(format('select mark_attendance(%L,%L,%L,%L)', '11111111-1111-1111-1111-111111111111', :'tok', '1DS22CS002', 'device-bbbbbbbbbbbb'), 'Google');
reset role; set test.uid='00000000-0000-0000-0000-000000000001'; set role authenticated;
do $$ begin assert (select percent from attendance_report() where usn = '1DS22CS001') = 100, 'wrong percent'; end $$;
-- device binding and network check
reset role; set test.uid=''; update sessions set require_google = false;
insert into sessions(id,title) values ('22222222-2222-2222-2222-222222222222','s2');
select token_for('22222222-2222-2222-2222-222222222222', floor(extract(epoch from now()) / 30)::bigint) as tok2 \gset
set role anon;
select must_fail(format('select mark_attendance(%L,%L,%L,%L)', '22222222-2222-2222-2222-222222222222', :'tok2', '1DS22CS001', 'device-cccccccccccc'), 'registered device');
reset role; set request.headers = '{"cf-connecting-ip":"203.0.113.5"}';
insert into sessions(id,title,require_network) values ('33333333-3333-3333-3333-333333333333','s3',true);
select token_for('33333333-3333-3333-3333-333333333333', floor(extract(epoch from now()) / 30)::bigint) as tok3 \gset
set role anon; set request.headers = '{"cf-connecting-ip":"198.51.100.9"}';
select must_fail(format('select mark_attendance(%L,%L,%L,%L)', '33333333-3333-3333-3333-333333333333', :'tok3', '1DS22CS001', 'device-aaaaaaaaaaaa'), 'same Wi-Fi');
set request.headers = '{"cf-connecting-ip":"203.0.113.5"}';
select mark_attendance('33333333-3333-3333-3333-333333333333', :'tok3', '1DS22CS001', 'device-aaaaaaaaaaaa');
-- automatic expiry
reset role; update sessions set ends_at = now() - interval '1 minute' where title = 's3'; set role anon;
select must_fail(format('select mark_attendance(%L,%L,%L,%L)', '33333333-3333-3333-3333-333333333333', :'tok3', '1DS22CS002', 'device-dddddddddddd'), 'time is over');
reset role; update sessions set is_open = true where title = 's3';
do $$ begin assert (select ends_at from sessions where title = 's3') > now(), 'reopen did not restart'; end $$;
select student_report('1DS22CS001'), subject_report();
\echo ALL TESTS PASSED
