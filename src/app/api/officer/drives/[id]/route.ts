import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { forgetCollege } from "@/lib/cache";
import { loadDrive, requireDraftForStaff, RoundSchema } from "@/lib/drives";
import { driveDetail } from "@/lib/officer-views";

const Body = z.object({ jd_id: z.uuid().nullable(), title: z.string().trim().min(3).max(200), drive_date: z.iso.datetime({ offset: true }),
  rounds: z.array(RoundSchema).min(1).max(10) }).partial().refine((b) => Object.keys(b).length > 0, { message: "nothing to update" });

/** Drive detail: company, JD, rule versions (active flagged), counts, applicants (stage, match score, eligibility reasons, offer), best match first. */
export const GET = withHandler(async (_req: Request, { params }: RouteContext<"/api/officer/drives/[id]">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  return ok(await driveDetail(ctx, (await params).id));
});

/** Edit a drive that isn't completed. Status changes go through /publish and /complete. */
export const PATCH = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/drives/[id]">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const body = await parseBody(req, Body);
  const drive = await loadDrive(ctx, (await params).id);
  if (drive.status === "completed") throw new AppError(409, "Completed drives can't be edited");
  requireDraftForStaff(ctx, drive.status);
  if (body.jd_id) {
    const { data: jd } = await ctx.db.from("jds").select("company_id").eq("id", body.jd_id).maybeSingle();
    if (!jd || jd.company_id !== drive.company_id) throw new AppError(404, "JD not found for this company");
  }
  const { data, error } = await ctx.db.from("drives").update(body).eq("id", drive.id).select("id, title, status, drive_date, rounds, jd_id").single();
  if (error) throw new AppError(500, "Could not update drive", error.message);
  await auditUser(ctx, "drive_updated", "drives", drive.id, { fields: Object.keys(body) });
  forgetCollege(ctx.collegeId);
  return ok(data);
});
