import { z } from "zod";
import { getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { marketScan } from "@/lib/market";

const Body = z.object({ batch: z.number().int().min(2000).max(2100) });

/** Industry skill-gap agent: demand vs verified supply per skill, alerts (gap ≥ 25, deduped weekly), workshop suggestions. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const { batch } = await parseBody(req, Body);
  return ok(await marketScan(ctx, batch));
});
