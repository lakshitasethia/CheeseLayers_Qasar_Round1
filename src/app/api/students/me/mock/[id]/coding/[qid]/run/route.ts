import { z } from "zod";
import { getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { runSample } from "@/lib/mock";

const Body = z.object({ language: z.enum(["python3", "c", "cpp", "java", "javascript"]), source: z.string().min(1).max(64_000) });

/** Run against the sample tests (outputs shown). */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/students/me/mock/[id]/coding/[qid]/run">) => {
  const ctx = await getCollegeContext("student");
  const { language, source } = await parseBody(req, Body);
  const { id, qid } = await params;
  return ok(await runSample(ctx, id, qid, language, source));
});
