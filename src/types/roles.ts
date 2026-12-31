export const ROLES = [
  "univ_admin",
  "college_admin",
  "dept_coord",
  "officer",
  "tpo_staff",
  "student",
  "recruiter",
] as const;

export type Role = (typeof ROLES)[number];

/** Roles that work in the placement office (/officer). tpo_staff prepares work; officer and college_admin decide. */
export const STAFF_ROLES: readonly string[] = ["officer", "college_admin", "tpo_staff", "dept_coord"];

export const isRole = (v: unknown): v is Role =>
  typeof v === "string" && (ROLES as readonly string[]).includes(v);

/** Branch codes accepted on student profiles (and in eligibility rules). */
export const BRANCHES = ["CSE", "IT", "DS", "AIML", "EXTC", "EEE", "MECH", "CIVIL", "CHEM"] as const;
export type Branch = (typeof BRANCHES)[number];
