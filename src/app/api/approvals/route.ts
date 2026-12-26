import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";

const Query = z.object({ status: z.enum(["pending", "approved", "rejected", "overridden"]).default("pending") });

/** Approval queue for the caller's college (RLS-scoped). */
export const GET = withHandler(async (req: Request) => {
  const { status } = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const ctx = await getCollegeContext("officer", "college_admin");
  const { data, error } = await ctx.db.from("approvals")
    .select("id, type, payload, proposed_by, status, decided_by, decided_at, note, created_at")
    .eq("status", status).neq("type", "profile_edit") // student requests: decided under Students
    .order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return ok(data);
});
