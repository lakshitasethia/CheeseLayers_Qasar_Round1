import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { forgetCollege } from "@/lib/cache";
import { RoundSchema } from "@/lib/drives";
import { listDrives } from "@/lib/officer-views";

const Body = z.object({ company_id: z.uuid(), jd_id: z.uuid().optional(), title: z.string().trim().min(3).max(200),
  drive_date: z.iso.datetime({ offset: true }), rounds: z.array(RoundSchema).min(1).max(10) });

/** My college's drives, newest first, each with counts: eligible (latest decision), applied, shortlisted, offers. */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  return ok(await listDrives(ctx));
});

/** Create a drive as a draft. Add an eligibility rule (POST /:id/rules), then publish. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const body = await parseBody(req, Body);
  const { data: company } = await ctx.db.from("companies").select("id").eq("id", body.company_id).maybeSingle();
  if (!company) throw new AppError(404, "Company not found");
  if (body.jd_id) {
    const { data: jd } = await ctx.db.from("jds").select("company_id").eq("id", body.jd_id).maybeSingle();
    if (!jd || jd.company_id !== body.company_id) throw new AppError(404, "JD not found for this company");
  }
  const { data, error } = await ctx.db.from("drives").insert({ ...body, college_id: ctx.collegeId, status: "draft" })
    .select("id, title, status, drive_date, rounds, company_id, jd_id").single();
  if (error) throw new AppError(500, "Could not create drive", error.message);
  await auditUser(ctx, "drive_created", "drives", data.id, { title: data.title });
  forgetCollege(ctx.collegeId);
  return ok(data, 201);
});
