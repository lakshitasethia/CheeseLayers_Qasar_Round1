import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { listCompanies } from "@/lib/officer-views";

const Body = z.object({ name: z.string().trim().min(2).max(120).transform((s) => s.replace(/\s+/g, " ")) }).strict();

/** My college's companies with a history summary: drives (completed / upcoming), last drive, hires, average and max CTC. */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  return ok(await listCompanies(ctx));
});

/** Add a company by name. A name my college already has (ignoring case) returns that company instead of a duplicate. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const { name } = await parseBody(req, Body);
  const { data: all, error: lErr } = await ctx.db.from("companies").select("id, name, sector").eq("college_id", ctx.collegeId);
  if (lErr) throw new AppError(500, "Could not load companies", lErr.message);
  const known = all.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (known) return ok(known);
  const { data, error } = await ctx.db.from("companies").insert({ college_id: ctx.collegeId, name }).select("id, name, sector").single();
  if (error) throw new AppError(500, "Could not add the company", error.message);
  await auditUser(ctx, "company_added", "companies", data.id, { name });
  return ok(data, 201);
});
