import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { pathSummary } from "@/lib/learning-path";

const Query = z.object({ batch: z.coerce.number().int().optional() });

/** Learning-path completion distribution + most common stuck skills (dept_coord: own department). */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const q = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await pathSummary(ctx.collegeId, { batch: q.batch, dept: ctx.role === "dept_coord" ? ctx.profile.dept : null }));
});
