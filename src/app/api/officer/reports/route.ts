import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { finalBatch, reportSummary } from "@/lib/reports";

const Query = z.object({ batch: z.coerce.number().int().min(2000).max(2100).optional() });

/** Placement KPIs for a batch, outcomes for every graduated batch, and the skill × branch heatmap. dept_coord: own department (RLS). */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const { batch } = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await reportSummary(ctx, batch ?? finalBatch()));
});
