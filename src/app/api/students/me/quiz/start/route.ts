import { z } from "zod";
import { getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { startQuiz } from "@/lib/mock";

const Body = z.object({ skill: z.string().min(1).max(60) });

/** 15-question, 10-minute skill quiz (≥ 70% verifies the skill). Returns the running attempt if there is one, so a refresh can't swap the questions. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("student");
  const { skill } = await parseBody(req, Body);
  return ok(await startQuiz(ctx, skill), 201);
});
