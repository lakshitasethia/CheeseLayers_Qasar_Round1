import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { forgetCollege } from "@/lib/cache";
import { requireDraftForStaff } from "@/lib/drives";
import { RuleSchema } from "@/lib/engines/eligibility";

const Body = z.object({ rule: RuleSchema });

async function loadDrive(ctx: Awaited<ReturnType<typeof getCollegeContext>>, id: string) {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Drive not found");
  const { data } = await ctx.db.from("drives").select("id, title, status, active_rule_id").eq("id", id).maybeSingle(); // RLS: own college
  if (!data) throw new AppError(404, "Drive not found");
  return data;
}

/** All rule versions of a drive, newest first; `active` marks the one decisions use. */
export const GET = withHandler(async (_req: Request, { params }: RouteContext<"/api/officer/drives/[id]/rules">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const drive = await loadDrive(ctx, (await params).id);
  const { data, error } = await ctx.db.from("eligibility_rules").select("id, version, rule, created_by, created_at")
    .eq("drive_id", drive.id).order("version", { ascending: false });
  if (error) throw new AppError(500, "Could not load rules", error.message);
  return ok({ drive, versions: data.map((r) => ({ ...r, active: r.id === drive.active_rule_id })) });
});

/** New immutable rule version; becomes the drive's active rule. Existing decisions keep pointing at their version. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/drives/[id]/rules">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const { rule } = await parseBody(req, Body);
  const drive = await loadDrive(ctx, (await params).id);
  requireDraftForStaff(ctx, drive.status);
  const { data: last } = await ctx.db.from("eligibility_rules").select("version").eq("drive_id", drive.id)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  const version = (last?.version ?? 0) + 1;
  const { data: created, error } = await ctx.db.from("eligibility_rules")
    .insert({ college_id: ctx.collegeId, drive_id: drive.id, version, rule, created_by: ctx.userId }).select("id, version, rule, created_at").single();
  if (error) throw new AppError(error.code === "23505" ? 409 : 500, error.code === "23505" ? "Rule version created concurrently; retry" : "Could not save rule", error.message);
  const { error: dErr } = await ctx.db.from("drives").update({ active_rule_id: created.id }).eq("id", drive.id);
  if (dErr) throw new AppError(500, "Could not activate rule", dErr.message);
  await auditUser(ctx, "eligibility_rule_created", "drives", drive.id, { rule_id: created.id, version, previous_rule_id: drive.active_rule_id });
  forgetCollege(ctx.collegeId);
  return ok({ rule: created, active: true }, 201);
});
