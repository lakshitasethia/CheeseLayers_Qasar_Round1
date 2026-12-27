import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { recordSwitch } from "@/lib/mock";

/** The student left the exam (tab, app or full screen). The 5th time ends the attempt and blocks mock drives for 24 hours. */
export const POST = withHandler(async (_req: Request, { params }: RouteContext<"/api/students/me/mock/[id]/switch">) => {
  const ctx = await getCollegeContext("student");
  return ok(await recordSwitch(ctx, (await params).id));
});
