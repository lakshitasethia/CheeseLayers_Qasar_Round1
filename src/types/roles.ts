export const ROLES = [
  "univ_admin",
  "college_admin",
  "dept_coord",
  "officer",
  "student",
  "recruiter",
] as const;

export type Role = (typeof ROLES)[number];

/** Roles that use the /officer workspace. dept_coord = Department HOD: sees and decides only their own department's students (RLS). */
export const STAFF_ROLES: readonly string[] = ["officer", "college_admin", "dept_coord"];

export const isRole = (v: unknown): v is Role =>
  typeof v === "string" && (ROLES as readonly string[]).includes(v);

/** Branch codes accepted on student profiles (and in eligibility rules). */
export const BRANCHES = ["CSE", "IT", "DS", "AIML", "EXTC", "EEE", "MECH", "CIVIL", "CHEM"] as const;
export type Branch = (typeof BRANCHES)[number];
