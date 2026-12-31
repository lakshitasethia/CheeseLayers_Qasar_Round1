import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { heatmap } from "@/lib/analytics";

const Query = z.object({
  batch: z.coerce.number().int().min(2000).max(2100).optional(),
  branch: z.string().trim().min(1).max(20).transform((s) => s.toUpperCase()).optional(),
});

/** Skill × branch % verified for the 25 skills the college's JDs ask for most, the biggest gaps, and an AI summary (3 insights + 2 interventions). */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const { batch, branch } = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await heatmap(ctx, batch, branch));
});
