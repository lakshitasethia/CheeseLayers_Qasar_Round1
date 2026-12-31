import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";

const Id = z.uuid();
const Body = z.object({
  contact_name: z.string().trim().max(100).nullable().transform((s) => s || null),
  contact_email: z.email().max(200),
}).strict();

/** Set who to write to at a company (name + email). Audited without the address. */
export const PATCH = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/companies/[id]">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const id = Id.parse((await params).id);
  const body = await parseBody(req, Body);
  const { data, error } = await ctx.db.from("companies").update(body).eq("id", id).eq("college_id", ctx.collegeId)
    .select("id, name, contact_name, contact_email").maybeSingle();
  if (error) throw new AppError(500, "Could not save the contact", error.message);
  if (!data) throw new AppError(404, "Company not found");
  await auditUser(ctx, "company_contact_updated", "companies", id, { fields: Object.keys(body) });
  return ok(data);
});
