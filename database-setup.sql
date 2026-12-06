-- Run this in Supabase SQL Editor.
-- Create accounts in Authentication > Users first, then add matching profiles.
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null,
 email text unique not null,
 role text not null check (role in ('admin','faculty','student')),
 roll_no text unique,
 class_name text
);
create table public.subjects (
 id bigint generated always as identity primary key,
 subject_name text not null,
 subject_code text unique not null,
 class_name text not null,
 faculty_id uuid references public.profiles(id)
);
create table public.attendance_sessions (
 id bigint generated always as identity primary key,
 subject_id bigint not null references public.subjects(id),
 attendance_date date not null,
 period_no integer not null check(period_no between 1 and 12),
 marked_by uuid not null references public.profiles(id),
 unique(subject_id,attendance_date,period_no)
);
create table public.attendance_records (
 id bigint generated always as identity primary key,
 session_id bigint not null references public.attendance_sessions(id) on delete cascade,
 student_id uuid not null references public.profiles(id),
 status text not null check(status in ('Present','Absent')),
 unique(session_id,student_id)
);
create index idx_profiles_class on public.profiles(class_name);
create index idx_sessions_subject on public.attendance_sessions(subject_id);
create index idx_records_student on public.attendance_records(student_id);

alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

-- Helper: current user's role. Security definer avoids recursive profile policies.
create or replace function public.current_role()
returns text language sql stable security definer set search_path=public
as $$ select role from public.profiles where id=auth.uid() $$;

-- Profiles: user can read self; admins can read/manage all.
create policy "profile self read" on public.profiles for select to authenticated
using (id=auth.uid() or public.current_role()='admin');
-- Faculty can read the student roster only for classes assigned through their subjects.
create policy "faculty reads assigned class roster" on public.profiles for select to authenticated
using (
 public.current_role()='faculty'
 and role='student'
 and exists (
   select 1 from public.subjects s
   where s.faculty_id=auth.uid() and s.class_name=profiles.class_name
 )
);
create policy "admin profile insert" on public.profiles for insert to authenticated
with check (public.current_role()='admin');
create policy "admin profile update" on public.profiles for update to authenticated
using (public.current_role()='admin') with check (public.current_role()='admin');
create policy "admin profile delete" on public.profiles for delete to authenticated
using (public.current_role()='admin');

-- Subjects: admin manages; assigned faculty and students of matching class can read.
create policy "subject read" on public.subjects for select to authenticated
using (
 public.current_role()='admin'
 or faculty_id=auth.uid()
 or class_name=(select p.class_name from public.profiles p where p.id=auth.uid())
);
create policy "admin subject insert" on public.subjects for insert to authenticated
with check (public.current_role()='admin');
create policy "admin subject update" on public.subjects for update to authenticated
using (public.current_role()='admin') with check (public.current_role()='admin');
create policy "admin subject delete" on public.subjects for delete to authenticated
using (public.current_role()='admin');

-- Sessions: assigned faculty can create/read their own subject sessions; students can read sessions for their class.
create policy "session read" on public.attendance_sessions for select to authenticated
using (
 public.current_role()='admin'
 or marked_by=auth.uid()
 or exists (
   select 1 from public.subjects s join public.profiles p on p.id=auth.uid()
   where s.id=subject_id and s.class_name=p.class_name
 )
);
create policy "faculty session insert" on public.attendance_sessions for insert to authenticated
with check (
 public.current_role()='faculty' and marked_by=auth.uid()
 and exists(select 1 from public.subjects s where s.id=subject_id and s.faculty_id=auth.uid())
);
create policy "faculty session update" on public.attendance_sessions for update to authenticated
using (public.current_role()='faculty' and marked_by=auth.uid())
with check (public.current_role()='faculty' and marked_by=auth.uid());

-- Attendance: students can read only their own records; assigned faculty can read/write class records.
create policy "attendance record read" on public.attendance_records for select to authenticated
using (
 student_id=auth.uid()
 or public.current_role()='admin'
 or exists (
  select 1 from public.attendance_sessions a
  join public.subjects s on s.id=a.subject_id
  where a.id=session_id and s.faculty_id=auth.uid()
 )
);
create policy "faculty attendance insert" on public.attendance_records for insert to authenticated
with check (
 public.current_role()='faculty'
 and exists (
  select 1 from public.attendance_sessions a
  join public.subjects s on s.id=a.subject_id
  where a.id=session_id and s.faculty_id=auth.uid()
 )
);
create policy "faculty attendance update" on public.attendance_records for update to authenticated
using (
 exists(select 1 from public.attendance_sessions a join public.subjects s on s.id=a.subject_id
 where a.id=session_id and s.faculty_id=auth.uid())
)
with check (
 exists(select 1 from public.attendance_sessions a join public.subjects s on s.id=a.subject_id
 where a.id=session_id and s.faculty_id=auth.uid())
);
create policy "faculty attendance delete" on public.attendance_records for delete to authenticated
using (
 exists(select 1 from public.attendance_sessions a join public.subjects s on s.id=a.subject_id
 where a.id=session_id and s.faculty_id=auth.uid())
);

-- IMPORTANT: Create the first admin profile using the Supabase SQL Editor after creating
-- the admin Auth user. Example:
-- insert into public.profiles(id,full_name,email,role)
-- values ('AUTH_USER_UUID','College Admin','admin@college.edu','admin');
