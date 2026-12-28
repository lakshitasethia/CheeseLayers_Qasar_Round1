import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { recordQuizSwitch } from "@/lib/mock";

/** The student left the quiz (tab, app or full screen). The 5th time ends it with no marks, so this skill's quiz is closed for 24 hours. */
export const POST = withHandler(async (_req: Request, { params }: RouteContext<"/api/students/me/quiz/[id]/switch">) => {
  const ctx = await getCollegeContext("student");
  return ok(await recordQuizSwitch(ctx, (await params).id));
});
