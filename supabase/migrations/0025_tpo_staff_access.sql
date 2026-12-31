-- What T&P staff may do. They read the whole college and prepare work (draft drives, rules, JDs, companies, invites);
-- the officer or college admin makes every decision that affects a student's candidacy.
create or replace function public.is_staff(p_college uuid, p_student uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_college = public.auth_college() and case public.auth_role()
    when 'officer' then true
    when 'college_admin' then true
    when 'tpo_staff' then true
    when 'dept_coord' then p_student is null or exists (
      select 1 from public.students s
      join public.profiles p on p.id = auth.uid()
      where s.id = p_student and s.branch = p.dept)
    else false end, false)
$$;

-- The staff_insert/staff_update policies let every is_staff() role write these tables through the Data API, which the
-- route handlers' role checks don't cover. RESTRICTIVE policies are ANDed with them (and with the students' own policies,
-- which is why they name the two roles that may not write instead of the ones that may).
do $$
declare t text;
begin
  foreach t in array array['approvals','appeals','applications','offers','recruiter_access','eligibility_decisions','questions'] loop
    execute format('create policy deciders_only_insert on public.%I as restrictive for insert to authenticated
      with check ((select public.auth_role()) not in (''tpo_staff'', ''dept_coord''))', t);
    execute format('create policy deciders_only_update on public.%I as restrictive for update to authenticated
      using ((select public.auth_role()) not in (''tpo_staff'', ''dept_coord''))', t);
  end loop;
end $$;

-- Drives: staff work on drafts only. Opening one, or changing it once students can see it, is the officer's call.
create policy drafts_only_insert on public.drives as restrictive for insert to authenticated
  with check (case (select public.auth_role()) when 'dept_coord' then false
    when 'tpo_staff' then coalesce(status, 'draft') in ('draft', 'scheduled') else true end);
create policy drafts_only_update on public.drives as restrictive for update to authenticated
  using (case (select public.auth_role()) when 'dept_coord' then false
    when 'tpo_staff' then coalesce(status, 'draft') in ('draft', 'scheduled') else true end)
  with check (case (select public.auth_role()) when 'dept_coord' then false
    when 'tpo_staff' then coalesce(status, 'draft') in ('draft', 'scheduled') else true end);

create policy drafts_only_insert on public.eligibility_rules as restrictive for insert to authenticated
  with check (case (select public.auth_role()) when 'dept_coord' then false
    when 'tpo_staff' then exists (select 1 from public.drives d where d.id = drive_id
      and coalesce(d.status, 'draft') in ('draft', 'scheduled')) else true end);
create policy drafts_only_update on public.eligibility_rules as restrictive for update to authenticated
  using (case (select public.auth_role()) when 'dept_coord' then false
    when 'tpo_staff' then exists (select 1 from public.drives d where d.id = drive_id
      and coalesce(d.status, 'draft') in ('draft', 'scheduled')) else true end);
