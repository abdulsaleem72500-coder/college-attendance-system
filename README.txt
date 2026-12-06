SMART COLLEGE ATTENDANCE SYSTEM - SETUP GUIDE
================================================

REQUIREMENTS
- Windows 10/11
- Visual Studio Code
- Google Chrome
- Internet connection
- Supabase account

PART A: OPEN PROJECT
1. Extract smart-college-attendance.zip.
2. Open VS Code.
3. Select File > Open Folder.
4. Select the extracted smart-college-attendance folder.
5. Install the "Live Server" extension by Ritwick Dey.
6. Keep the folder structure unchanged.

PART B: CREATE SUPABASE DATABASE
1. Visit https://supabase.com and create a project.
2. Open SQL Editor > New query.
3. Open database-setup.sql from this project.
4. Copy all SQL and paste into the SQL Editor.
5. Run it.
6. Open Project Settings > API.
7. Copy Project URL and Publishable key (or legacy anon key).
8. Open js/supabase.js and replace:
   YOUR_SUPABASE_PROJECT_URL
   YOUR_SUPABASE_PUBLISHABLE_KEY
   Never use a service_role or secret key in browser JavaScript.

PART C: CREATE AUTH USERS
Create users through Supabase Dashboard > Authentication > Users > Add user.
Create one admin, one faculty, and student accounts. For the first test,
create at least 2 students.

For every created user, copy its UUID and add a matching profile in
Supabase SQL Editor. Replace UUID/name/email values:

insert into public.profiles(id,full_name,email,role)
values ('ADMIN-AUTH-UUID','College Admin','admin@college.edu','admin');

insert into public.profiles(id,full_name,email,role)
values ('FACULTY-AUTH-UUID','Faculty One','faculty@college.edu','faculty');

insert into public.profiles(id,full_name,email,role,roll_no,class_name)
values ('STUDENT-AUTH-UUID','Student One','student1@college.edu','student','CSE001','CSE-A');

Repeat the student profile insert for your test students.
Use the exact UUID and email belonging to each Auth user.
Do not create profile records with invented UUIDs.

PART D: ASSIGN SUBJECT
1. Sign in as admin.
2. On the Admin dashboard, use Add subject.
3. Enter subject name, code, class CSE-A and faculty profile UUID.
4. Save the subject.

PART E: RUN WEBSITE
1. In VS Code, right-click index.html.
2. Select "Open with Live Server".
3. Browser opens at a localhost URL, usually http://127.0.0.1:5500.
4. Sign in using the account email/password created in Supabase.
5. Admin opens admin.html, faculty opens faculty.html, student opens student.html.

PART F: TEST
1. Admin: check student list and add a subject.
2. Faculty: choose assigned subject, date and period; load students; mark attendance; save.
3. Student: sign in and view subject-wise attendance.
4. Test logout and invalid passwords.

IMPORTANT LIMITATIONS / NOTES
- This is a learning mini-project starter, not a production college ERP.
- The admin page lists student profiles and creates subjects. Create Auth users
  from Supabase Dashboard before adding their profiles. Client-side code must
  not create privileged accounts.
- The first admin profile must be provisioned in SQL Editor as described above.
- RLS policies are included in database-setup.sql. Test each role separately.
- If your Supabase project has a different API key label, use the publishable
  key or legacy anon key, never service_role.
- Attendance threshold is currently 75% in student.js; change it if your
  institution has a different official requirement.
- Add an institutional approval workflow before using this with real students.
