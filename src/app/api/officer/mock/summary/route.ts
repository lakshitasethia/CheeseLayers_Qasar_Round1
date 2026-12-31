import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { mockSummaryFor } from "@/lib/analytics";

const Query = z.object({ batch: z.coerce.number().int().min(2000).max(2100).optional() });

/** Mock drives: average % per round, top weak topics, students whose latest attempt is under 50%, and first-vs-latest for retakers. */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const { batch } = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await mockSummaryFor(ctx, batch));
});
