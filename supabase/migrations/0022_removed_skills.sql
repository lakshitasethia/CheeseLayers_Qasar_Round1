-- Skills a student took off their profile. Verified skills are recomputed from evidence on every sync, so deleting
-- the student_skills row alone would bring them straight back; recompute and imports skip the skills listed here.
create table public.removed_skills (
  college_id uuid not null references public.colleges(id),
  student_id uuid not null references public.students(id) on delete cascade,
  skill_id uuid not null references public.skills(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, skill_id)
);
-- RLS on with no policies, plus no grants: service role only. Recruiters must not be able to list what a student took off.
alter table public.removed_skills enable row level security;
revoke all on public.removed_skills from anon, authenticated;
