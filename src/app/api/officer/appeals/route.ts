import { z } from "zod";
import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { reasonTexts } from "@/lib/eligibility";

const Status = z.enum(["pending", "approved", "rejected"]).optional();

/** Appeals of my college (RLS; dept_coord sees own department), oldest first, with the decision's reasons. */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const status = Status.parse(new URL(req.url).searchParams.get("status") ?? undefined);
  const cols = "id, status, reason, comment, created_at, resolved_at, resolved_by, students(id, full_name, roll_no, branch, batch, cgpa), eligibility_decisions(id, drive_id, rule_version, eligible, failed_clauses, drives(title))";
  let q = ctx.db.from("appeals").select(cols).order("created_at");
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw new AppError(500, "Could not load appeals", error.message);
  return ok(data.map(({ eligibility_decisions: d, ...a }) => {
    const dec = d as unknown as { id: string; drive_id: string; rule_version: number; failed_clauses: unknown; drives: { title: string } | null };
    return { ...a, decision: { id: dec.id, driveId: dec.drive_id, drive: dec.drives?.title ?? null, ruleVersion: dec.rule_version, reasons: reasonTexts(dec.failed_clauses) } };
  }));
});
