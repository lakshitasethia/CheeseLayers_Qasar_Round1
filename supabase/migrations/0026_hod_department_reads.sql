-- A Department HOD (dept_coord) reads only their own department's students. Most tables already do this through
-- is_staff(college_id, student_id); these three carry student data without a student_id column of their own, so their
-- staff_select policy let an HOD read the whole college. RESTRICTIVE: ANDed with the existing policies, other roles unaffected.

-- Proposals span departments (whole-drive shortlists); an HOD only needs their own students' requests to edit on-file details.
create policy hod_department_only on public.approvals as restrictive for select to authenticated
  using (case when (select public.auth_role()) = 'dept_coord'
    then case when type = 'profile_edit' and payload->>'student_id' is not null
      then public.is_staff(college_id, (payload->>'student_id')::uuid) else false end
    else true end);

create policy hod_department_only on public.offers as restrictive for select to authenticated
  using (case when (select public.auth_role()) = 'dept_coord'
    then exists (select 1 from public.applications a where a.id = application_id and public.is_staff(a.college_id, a.student_id))
    else true end);

-- Colleagues stay visible (names on mentors, decisions); students only from the HOD's department.
create policy hod_department_only on public.profiles as restrictive for select to authenticated
  using (case when (select public.auth_role()) = 'dept_coord'
    then role <> 'student' or public.is_staff(college_id, id)
    else true end);
