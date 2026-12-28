import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { completeTask } from "@/lib/learning-path";

const Body = z.object({ repo_url: z.url().max(300).optional() });

/** Complete a path task. Project tasks need repo_url (your own GitHub repo matching the brief) → new evidence behind the claim; the quiz task verifies. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/students/me/path/tasks/[id]/complete">) => {
  const ctx = await getCollegeContext("student");
  const text = await req.text();
  const body = Body.parse(text ? JSON.parse(text) : {});
  return ok(await completeTask(ctx.userId, (await params).id, body.repo_url));
});
