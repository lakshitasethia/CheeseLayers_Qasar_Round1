import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { STAFF_ROLES } from "@/types/roles";

/** Officer, admin and HOD logins of my college. `joined` = they have signed in at least once (otherwise the invite is still waiting). */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("officer", "college_admin");
  const { data, error } = await ctx.db.from("profiles").select("id, full_name, email, role, dept").eq("college_id", ctx.collegeId).in("role", STAFF_ROLES).order("full_name");
  if (error) throw new AppError(500, "Could not load staff logins", error.message);
  const auth = createAdminClient().auth.admin;
  // ponytail: one Auth lookup per person; fine for an office of tens, store a joined_at on profiles if it grows.
  return ok(await Promise.all(data.map(async (p) => ({ ...p, joined: !!(await auth.getUserById(p.id as string)).data.user?.last_sign_in_at }))));
});
