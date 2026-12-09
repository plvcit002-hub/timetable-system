-- RLS + publish-guard check. Run on a LOCAL database after 00_local_auth_stub.sql, migrations and seed.sql.
\set ON_ERROR_STOP 0
-- users via the real trigger
insert into auth.users (id, email, raw_app_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1','admin@demo','{"role":"admin"}'),
 ('00000000-0000-0000-0000-0000000000b1','t@demo', jsonb_build_object('role','teacher','teacher_id',(select id from teachers where code='GEN-01'))),
 ('00000000-0000-0000-0000-0000000000c1','s@demo', jsonb_build_object('role','student','student_id',(select id from students order by code limit 1))),
 ('00000000-0000-0000-0000-0000000000d1','x@demo', '{"role":"admin"}'::jsonb || '{}'::jsonb);
update auth.users set raw_user_meta_data='{"role":"admin"}' where false;
select 'profiles', role, (teacher_id is not null) t, (student_id is not null) s from profiles order by role;
-- a user self-claiming admin via user_metadata must not become admin
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000e1','evil@demo','{"role":"admin"}');
select 'self-claim role', role from profiles where id='00000000-0000-0000-0000-0000000000e1';

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', uid, false); perform set_config('role','authenticated',false); end $$;

-- STUDENT
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select 'student sees students', count(*) from students;
select 'student sees teachers(ref)', count(*) from teachers;
select 'student sees import_jobs', count(*) from import_jobs;
select 'student sees audit', count(*) from audit_logs;
select 'student sees profiles', count(*) from profiles;
update profiles set role='admin' where id='00000000-0000-0000-0000-0000000000c1';
select 'student role after update attempt', role from profiles where id='00000000-0000-0000-0000-0000000000c1';
insert into subjects (code,name,hours_per_week) values ('HACK','x',1);
delete from teachers;
select 'teachers after student delete', count(*) from teachers;
reset role;

-- TEACHER
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select 'teacher sees students', count(*) from students;
insert into teacher_availability (teacher_id, day_of_week, start_time, end_time, status) values ((select id from teachers where code='GEN-01'),5,'13:00','15:00','pending');
insert into teacher_availability (teacher_id, day_of_week, start_time, end_time, status) values ((select id from teachers where code='GEN-01'),5,'15:00','16:00','approved');
insert into teacher_availability (teacher_id, day_of_week, start_time, end_time, status) values ((select id from teachers where code='GEN-02'),5,'13:00','15:00','pending');
select 'teacher own availability rows', count(*) from teacher_availability;
update teachers set max_hours = 1 where code='GEN-01';
select 'teacher max_hours', max_hours from teachers where code='GEN-01';
reset role;

-- ADMIN + publish guard
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
insert into schedule_runs (id, seed, term_id, status) values ('11111111-1111-1111-1111-111111111111',1,(select id from academic_terms where is_current),'succeeded');
insert into schedules (seed, name, id, run_id, term_id, status, feasible, hard_violations, unplaced_count) values (1,'bad','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111',(select id from academic_terms where is_current),'draft',false,3,0);
update schedules set status='published' where id='22222222-2222-2222-2222-222222222222';
select 'bad schedule status', status from schedules where id='22222222-2222-2222-2222-222222222222';
insert into schedules (seed, name, id, run_id, term_id, status, feasible, hard_violations, unplaced_count) values (1,'good','33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111',(select id from academic_terms where is_current),'draft',true,0,0);
update schedules set status='published' where id='33333333-3333-3333-3333-333333333333';
select 'good schedule status', status, published_at is not null from schedules where id='33333333-3333-3333-3333-333333333333';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select 'student sees schedules (published only)', count(*), string_agg(status::text, ',') from schedules;
reset role;
set role anon;
select 'anon teachers', count(*) from teachers;
