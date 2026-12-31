import { z } from "zod";
import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";

const Query = z.object({
  batch: z.coerce.number().int().min(2000).max(2100).optional(), branch: z.string().trim().min(2).max(12).transform((s) => s.toUpperCase()).optional(),
  q: z.string().trim().max(60).transform((s) => s.replace(/[^\p{L}\p{N} .@_-]/gu, "")).optional(),
  page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(100).default(25),
  requests: z.literal("1").optional(), // only students waiting for edit access
});

/**
 * Students of my college (dept_coord: own department), filtered by batch / branch / name-or-roll search, paginated.
 * edit_request = the student is waiting for one-time access to their on-file details (whoever sees the student may decide it).
 */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "dept_coord");
  const p = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const { data: asks, error: aErr } = await ctx.db.from("approvals")
    .select("payload, created_at").eq("type", "profile_edit").eq("status", "pending");
  if (aErr) throw new AppError(500, "Could not load edit requests", aErr.message);
  const waiting = new Map(asks.map((a) => {
    const { student_id, reason } = a.payload as { student_id: string; reason: string };
    return [student_id, { reason, requested_at: a.created_at as string }];
  }));
  if (waiting.size) { // count only students the caller may see (HOD: own department)
    const { data: mine, error: mErr } = await ctx.db.from("students").select("id").in("id", [...waiting.keys()]);
    if (mErr) throw new AppError(500, "Could not load edit requests", mErr.message);
    const ok = new Set(mine.map((m) => m.id as string));
    for (const id of waiting.keys()) if (!ok.has(id)) waiting.delete(id);
  }
  let query = ctx.db.from("students").select("id, full_name, roll_no, branch, batch, cgpa, active_backlogs, outcome, ctc_lpa, target_role, academics_verified, mentor_id",
    { count: "exact" });
  if (p.batch) query = query.eq("batch", p.batch);
  if (p.branch) query = query.eq("branch", p.branch);
  if (p.q) query = query.or(`full_name.ilike.%${p.q}%,roll_no.ilike.%${p.q}%`);
  if (p.requests) query = query.in("id", [...waiting.keys()]);
  const from = (p.page - 1) * p.page_size;
  const { data, count, error } = await query.order("roll_no").order("id").range(from, from + p.page_size - 1);
  if (error) throw new AppError(500, "Could not load students", error.message);
  return ok({ items: data.map((s) => ({ ...s, edit_request: waiting.get(s.id) ?? null })), edit_requests: waiting.size, page: p.page, page_size: p.page_size, total: count ?? 0, pages: Math.ceil((count ?? 0) / p.page_size) });
});
