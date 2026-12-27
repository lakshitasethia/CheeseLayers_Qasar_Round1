import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { listAttempts } from "@/lib/mock";

/** My mock attempts, newest first (scores + weak topics; full report via /:id). Unfinished ones drop off after 24 hours. */
export const GET = withHandler(async () => ok(await listAttempts(await getCollegeContext("student"))));
