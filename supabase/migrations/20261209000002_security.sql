-- =====================================================================
-- Auth helpers, RBAC, Row Level Security, publish guard, storage
-- =====================================================================

-- ---------- role helpers (security definer, no recursion through RLS) ----------
create or replace function public.auth_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.current_teacher_id() returns uuid
language sql stable security definer set search_path = public as $$
  select teacher_id from public.profiles where id = auth.uid()
$$;

create or replace function public.current_student_id() returns uuid
language sql stable security definer set search_path = public as $$
  select student_id from public.profiles where id = auth.uid()
$$;

create or replace function public.current_student_group() returns uuid
language sql stable security definer set search_path = public as $$
  select s.group_id from public.students s join public.profiles p on p.student_id = s.id where p.id = auth.uid()
$$;

-- groups a teacher teaches (fixed assignment or any published item)
create or replace function public.teacher_group_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct cs.group_id from public.course_sections cs
  where cs.group_id is not null and (
    cs.teacher_id = public.current_teacher_id()
    or exists (select 1 from public.schedule_items si join public.schedules sc on sc.id = si.schedule_id
               where si.section_id = cs.id and sc.status = 'published' and si.teacher_id = public.current_teacher_id()))
$$;

-- ---------- new auth user -> profile (role only from app_metadata, which users cannot edit) ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r public.app_role := coalesce(nullif(new.raw_app_meta_data->>'role', '')::public.app_role, 'student');
begin
  insert into public.profiles (id, role, full_name, teacher_id, student_id)
  values (
    new.id, r,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    nullif(new.raw_app_meta_data->>'teacher_id', '')::uuid,
    nullif(new.raw_app_meta_data->>'student_id', '')::uuid
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- publish guard: a schedule with hard violations can never be published ----------
create or replace function public.guard_schedule_publish() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if not new.feasible or new.hard_violations > 0 or new.unplaced_count > 0 then
      raise exception 'ไม่สามารถเผยแพร่ตารางที่ยังละเมิดข้อบังคับ (hard constraints) ได้'
        using errcode = 'check_violation';
    end if;
    -- only one published timetable per term
    update public.schedules set status = 'archived'
      where term_id = new.term_id and status = 'published' and id <> new.id;
    new.published_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_schedule_publish on public.schedules;
create trigger trg_guard_schedule_publish before insert or update on public.schedules
  for each row execute function public.guard_schedule_publish();

-- ---------- grants ----------
grant usage on schema public to anon, authenticated, service_role;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

-- ---------- RLS ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','departments','academic_terms','teachers','students','student_groups','subjects',
    'subject_rooms','study_plan_items','course_sections','enrollments','classrooms','buildings','time_slots','teacher_subjects',
    'teacher_availability','scheduling_constraints','app_settings','schedule_runs','schedules','schedule_items','import_jobs','audit_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
  -- reference data: every signed-in user may read (needed to render timetables)
  foreach t in array array['departments','academic_terms','teachers','student_groups','subjects','subject_rooms','study_plan_items',
    'course_sections','classrooms','buildings','time_slots','teacher_subjects','scheduling_constraints','app_settings'] loop
    execute format('drop policy if exists read_authenticated on public.%I', t);
    execute format('create policy read_authenticated on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

-- profiles: own row
drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid());

-- students: own record; teachers see students of groups they teach
drop policy if exists students_self on public.students;
create policy students_self on public.students for select to authenticated using (id = public.current_student_id());
drop policy if exists students_teacher on public.students;
create policy students_teacher on public.students for select to authenticated
  using (public.auth_role() = 'teacher' and group_id in (select public.teacher_group_ids()));

-- enrollments
drop policy if exists enrollments_self on public.enrollments;
create policy enrollments_self on public.enrollments for select to authenticated using (student_id = public.current_student_id());
drop policy if exists enrollments_teacher on public.enrollments;
create policy enrollments_teacher on public.enrollments for select to authenticated
  using (public.auth_role() = 'teacher' and exists (select 1 from public.course_sections cs where cs.id = section_id and cs.group_id in (select public.teacher_group_ids())));

-- teacher availability: teachers manage their own pending requests
drop policy if exists availability_teacher_read on public.teacher_availability;
create policy availability_teacher_read on public.teacher_availability for select to authenticated using (teacher_id = public.current_teacher_id());
drop policy if exists availability_teacher_insert on public.teacher_availability;
create policy availability_teacher_insert on public.teacher_availability for insert to authenticated
  with check (teacher_id = public.current_teacher_id() and status = 'pending');
drop policy if exists availability_teacher_delete on public.teacher_availability;
create policy availability_teacher_delete on public.teacher_availability for delete to authenticated
  using (teacher_id = public.current_teacher_id() and status = 'pending');

-- published timetables are visible to all signed-in users; drafts admin only
drop policy if exists schedules_published on public.schedules;
create policy schedules_published on public.schedules for select to authenticated using (status = 'published');
drop policy if exists items_published on public.schedule_items;
create policy items_published on public.schedule_items for select to authenticated
  using (exists (select 1 from public.schedules s where s.id = schedule_id and s.status = 'published'));

-- ---------- storage bucket for uploaded import files (private, admin only) ----------
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('imports', 'imports', false) on conflict (id) do nothing;
    drop policy if exists imports_admin on storage.objects;
    create policy imports_admin on storage.objects for all to authenticated
      using (bucket_id = 'imports' and public.is_admin()) with check (bucket_id = 'imports' and public.is_admin());
  end if;
end $$;
