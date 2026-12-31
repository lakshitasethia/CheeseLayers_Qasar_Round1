import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { riskOverview } from "@/lib/risk";

const Query = z.object({ batch: z.coerce.number().int().optional() });

/** Batch forecast (mean prob + 90% bootstrap interval) + latest score per student with reasons + model version. */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const q = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await riskOverview(ctx, q.batch));
});
