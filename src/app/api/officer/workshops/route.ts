import { z } from "zod";
import { getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { createWorkshop, listWorkshops } from "@/lib/market";

const Body = z.object({ skill: z.string().min(1).max(60), title: z.string().trim().min(3).max(120), date: z.iso.date(),
  batch: z.number().int().min(2000).max(2100), branch: z.string().max(20).nullish() });

/** Workshops with before → after (% of the cohort NOT verified) and delta. */
export const GET = withHandler(async () => ok(await listWorkshops(await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord"))));

/** Create a workshop; stores before_pct = current % of the cohort not verified in the skill. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  return ok(await createWorkshop(ctx, await parseBody(req, Body)), 201);
});
