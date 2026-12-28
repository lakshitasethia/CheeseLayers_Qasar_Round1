import { z } from "zod";
import { getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { submitCode } from "@/lib/mock";

const Body = z.object({ language: z.enum(["python3", "c", "cpp", "java", "javascript"]), source: z.string().min(1).max(64_000) });

/** Submit against the hidden tests: marks + pass/fail labels only; the best submission counts. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/students/me/mock/[id]/coding/[qid]/submit">) => {
  const ctx = await getCollegeContext("student");
  const { language, source } = await parseBody(req, Body);
  const { id, qid } = await params;
  return ok(await submitCode(ctx, id, qid, language, source));
});
