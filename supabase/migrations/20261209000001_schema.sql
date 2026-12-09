-- =====================================================================
-- Automated Timetable Scheduling System — core schema
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- enums ----------
do $$ begin
  create type public.app_role as enum ('admin', 'teacher', 'student');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.learning_type as enum ('theory', 'practice', 'activity');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.slot_kind as enum ('teach', 'break', 'blocked', 'special');
exception when duplicate_object then null; end $$;

-- ---------- generic updated_at trigger ----------
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- 2. departments
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. academic_terms
create table if not exists public.academic_terms (
  id uuid primary key default gen_random_uuid(),
  academic_year int not null check (academic_year between 2400 and 2700),
  semester int not null check (semester between 1 and 3),
  name text generated always as ('ภาคเรียนที่ ' || semester || '/' || academic_year) stored,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (academic_year, semester),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create unique index if not exists academic_terms_one_current on public.academic_terms (is_current) where is_current;

-- 11. buildings
create table if not exists public.buildings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null unique,
  pos_x numeric not null default 0, -- metres on campus map
  pos_y numeric not null default 0,
  floors int not null default 1 check (floors >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 10. classrooms
create table if not exists public.classrooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  building_id uuid references public.buildings(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  floor int,
  room_type text not null default 'ห้องทฤษฎี',
  seats int not null default 0 check (seats >= 0),
  capacity int not null check (capacity > 0),
  equipment text[] not null default '{}',
  is_lab boolean not null default false,
  allowed_subject_codes text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists classrooms_building_idx on public.classrooms(building_id);

-- 4. teachers
create table if not exists public.teachers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  full_name text not null,
  department_id uuid references public.departments(id) on delete set null,
  subject_area text,
  min_hours numeric not null default 0 check (min_hours >= 0),
  max_hours numeric not null default 30 check (max_hours >= 0),
  target_hours numeric not null default 0 check (target_hours >= 0),
  fte numeric not null default 1 check (fte > 0 and fte <= 1),
  status text not null default 'active' check (status in ('active', 'leave', 'inactive')),
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (max_hours >= min_hours)
);
create index if not exists teachers_department_idx on public.teachers(department_id);

-- 6. student_groups
create table if not exists public.student_groups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  department_id uuid references public.departments(id) on delete set null,
  level text not null default '',
  group_no int,
  size int not null default 0 check (size >= 0),
  plan_code text,
  activity_room_id uuid references public.classrooms(id) on delete set null,
  advisor_teacher_id uuid references public.teachers(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_groups_department_idx on public.student_groups(department_id);

-- 5. students
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  full_name text not null,
  department_id uuid references public.departments(id) on delete set null,
  level text,
  group_id uuid references public.student_groups(id) on delete set null,
  academic_year int,
  semester int,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists students_group_idx on public.students(group_id);

-- 1. profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'student',
  full_name text,
  teacher_id uuid unique references public.teachers(id) on delete set null,
  student_id uuid unique references public.students(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. subjects
create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  plan_code text,
  source_code text,
  name text not null,
  credits numeric not null default 0 check (credits >= 0),
  category text,
  learning_type public.learning_type not null default 'theory',
  theory_hours numeric not null default 0 check (theory_hours >= 0),
  practice_hours numeric not null default 0 check (practice_hours >= 0),
  hours_per_week numeric not null check (hours_per_week > 0 and hours_per_week <= 40),
  sessions_per_week int not null default 1 check (sessions_per_week >= 1),
  hours_per_session numeric not null default 1 check (hours_per_session > 0),
  requires_consecutive boolean not null default false,
  min_consecutive_hours numeric not null default 0 check (min_consecutive_hours >= 0),
  preferred_consecutive_hours numeric not null default 0 check (preferred_consecutive_hours >= 0),
  department_id uuid references public.departments(id) on delete set null,
  required_room_type text,
  required_equipment text[] not null default '{}',
  requires_room boolean not null default true,
  special_conditions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (preferred_consecutive_hours = 0 or preferred_consecutive_hours >= min_consecutive_hours)
);
create index if not exists subjects_department_idx on public.subjects(department_id);

-- subject ↔ allowed rooms (course_rooms.csv)
create table if not exists public.subject_rooms (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  classroom_id uuid not null references public.classrooms(id) on delete cascade,
  unique (subject_id, classroom_id)
);

-- study plans (study_plans.csv): which subjects a plan sheet takes in a term
create table if not exists public.study_plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_code text not null,
  term_id uuid not null references public.academic_terms(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  level text,
  created_at timestamptz not null default now(),
  unique (plan_code, term_id, subject_id)
);

-- 13. teacher_subjects (qualification)
create table if not exists public.teacher_subjects (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  plan_codes text[] not null default '{}', -- empty = any plan
  preference int not null default 3 check (preference between 1 and 5),
  unique (teacher_id, subject_id)
);
create index if not exists teacher_subjects_subject_idx on public.teacher_subjects(subject_id);

-- 8. course_sections (subject offered to a group in a term)
create table if not exists public.course_sections (
  id uuid primary key default gen_random_uuid(),
  term_id uuid not null references public.academic_terms(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  group_id uuid references public.student_groups(id) on delete cascade,
  section_code text not null default '1',
  teacher_id uuid references public.teachers(id) on delete set null, -- fixed teacher, null = engine chooses
  classroom_id uuid references public.classrooms(id) on delete set null, -- fixed room, null = engine chooses
  expected_size int check (expected_size is null or expected_size >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists course_sections_unique on public.course_sections (term_id, subject_id, coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid), section_code);
create index if not exists course_sections_term_idx on public.course_sections(term_id);
create index if not exists course_sections_group_idx on public.course_sections(group_id);
create index if not exists course_sections_teacher_idx on public.course_sections(teacher_id);

-- 9. enrollments (individual students; group members are implied by group sections)
create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  section_id uuid not null references public.course_sections(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (student_id, section_id)
);
create index if not exists enrollments_section_idx on public.enrollments(section_id);

-- 12. time_slots
create table if not exists public.time_slots (
  id uuid primary key default gen_random_uuid(),
  term_id uuid not null references public.academic_terms(id) on delete cascade,
  day_of_week int not null check (day_of_week between 1 and 7),
  period_no int not null,
  start_time time not null,
  end_time time not null,
  kind public.slot_kind not null default 'teach',
  label text,
  unique (term_id, day_of_week, period_no),
  check (end_time > start_time)
);
create index if not exists time_slots_term_idx on public.time_slots(term_id, day_of_week, start_time);

-- 14. teacher_availability
create table if not exists public.teacher_availability (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  term_id uuid references public.academic_terms(id) on delete cascade, -- null = every term
  day_of_week int not null check (day_of_week between 1 and 7),
  start_time time not null,
  end_time time not null,
  kind text not null default 'unavailable' check (kind in ('unavailable', 'preferred')),
  reason text,
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists teacher_availability_teacher_idx on public.teacher_availability(teacher_id);

-- 15. scheduling_constraints (extensible registry: add rows for new constraints)
create table if not exists public.scheduling_constraints (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  description text,
  is_hard boolean not null default false,
  enabled boolean not null default true,
  weight numeric not null default 0 check (weight >= 0),
  params jsonb not null default '{}'::jsonb,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

-- app settings (institution name etc.)
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 16. schedule_runs
create table if not exists public.schedule_runs (
  id uuid primary key default gen_random_uuid(),
  term_id uuid not null references public.academic_terms(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  status text not null default 'running' check (status in ('running', 'succeeded', 'infeasible', 'failed')),
  scope jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  seed int not null,
  summary jsonb,
  precheck jsonb,
  reason text,
  error text,
  duration_ms int,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists schedule_runs_term_idx on public.schedule_runs(term_id, started_at desc);

-- 17. schedules (candidate timetables)
create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.schedule_runs(id) on delete cascade,
  term_id uuid not null references public.academic_terms(id) on delete cascade,
  name text not null,
  candidate_no int not null default 1,
  seed int not null,
  status text not null default 'draft' check (status in ('draft', 'saved', 'published', 'archived')),
  is_best boolean not null default false,
  feasible boolean not null default false,
  hard_violations int not null default 0,
  unplaced_count int not null default 0,
  overall_score numeric not null default 0,
  scores jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  checks jsonb not null default '[]'::jsonb,
  violations jsonb not null default '[]'::jsonb,
  unplaced jsonb not null default '[]'::jsonb,
  workload_before jsonb not null default '[]'::jsonb,
  workload_after jsonb not null default '[]'::jsonb,
  reason text,
  published_at timestamptz,
  published_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists schedules_term_status_idx on public.schedules(term_id, status);

-- 18. schedule_items
create table if not exists public.schedule_items (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  section_id uuid not null references public.course_sections(id) on delete cascade,
  meeting_no int not null default 1,
  teacher_id uuid references public.teachers(id) on delete set null,
  classroom_id uuid references public.classrooms(id) on delete set null,
  day_of_week int not null check (day_of_week between 1 and 7),
  start_time time not null,
  end_time time not null,
  slot_ids uuid[] not null default '{}',
  is_locked boolean not null default false,
  check (end_time > start_time),
  unique (schedule_id, section_id, meeting_no)
);
create index if not exists schedule_items_schedule_idx on public.schedule_items(schedule_id);
create index if not exists schedule_items_teacher_idx on public.schedule_items(teacher_id);
create index if not exists schedule_items_room_idx on public.schedule_items(classroom_id);
create index if not exists schedule_items_section_idx on public.schedule_items(section_id);

-- 19. import_jobs
create table if not exists public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  entity text not null,
  file_name text,
  storage_path text,
  status text not null default 'validated' check (status in ('validated', 'committed', 'failed')),
  total_rows int not null default 0,
  inserted_rows int not null default 0,
  updated_rows int not null default 0,
  skipped_rows int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 20. audit_logs
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity text,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['departments','academic_terms','buildings','classrooms','teachers','student_groups','students','profiles','subjects','course_sections'] loop
    execute format('drop trigger if exists trg_%1$s_updated on public.%1$s; create trigger trg_%1$s_updated before update on public.%1$s for each row execute function public.set_updated_at();', t);
  end loop;
end $$;
