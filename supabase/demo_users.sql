-- OPTIONAL alternative to `npm run seed:users` when you can only use the Supabase SQL Editor.
-- Creates 3 demo logins (password: Demo@2569). Run AFTER migrations + seed.sql.
-- Change the password right after (Authentication > Users > ... > Send password recovery / or set a new one).
do $$
declare
  pw text := 'Demo@2569';
  u record;
  uid uuid;
begin
  for u in
    select * from (values
      ('admin@demo.timetable.local',   'admin',   null::uuid, null::uuid, 'ผู้ดูแลระบบ (Demo)'),
      ('teacher@demo.timetable.local', 'teacher', (select id from public.teachers where code = 'AUT-01'), null::uuid, (select full_name from public.teachers where code = 'AUT-01')),
      ('student@demo.timetable.local', 'student', null::uuid, (select id from public.students where code = '69201010101'), (select full_name from public.students where code = '69201010101'))
    ) v(email, role, teacher_id, student_id, full_name)
  loop
    select id into uid from auth.users where email = u.email;
    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                              confirmation_token, email_change, email_change_token_new, recovery_token)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', u.email,
              extensions.crypt(pw, extensions.gen_salt('bf')), now(),
              jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role,
                                 'teacher_id', coalesce(u.teacher_id::text, ''), 'student_id', coalesce(u.student_id::text, '')),
              jsonb_build_object('full_name', u.full_name), now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now());
    end if;
    insert into public.profiles (id, role, full_name, teacher_id, student_id)
    values (uid, u.role::public.app_role, u.full_name, u.teacher_id, u.student_id)
    on conflict (id) do update set role = excluded.role, full_name = excluded.full_name, teacher_id = excluded.teacher_id, student_id = excluded.student_id;
  end loop;
end $$;
