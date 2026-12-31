import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { riskModel } from "@/lib/risk";

/** The risk model card: features, coefficients, metrics (AUC, Brier, calibration) and the synthetic-data note. */
export const GET = withHandler(async () => {
  await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  return ok(riskModel);
});
