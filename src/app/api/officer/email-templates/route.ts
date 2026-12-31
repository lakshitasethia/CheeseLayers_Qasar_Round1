import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";

/** Mail templates: the built-in defaults (college_id null) and the college's own (same name = overrides the default). */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const { data, error } = await ctx.db.from("email_templates").select("id, college_id, name, subject, html, created_at").order("name");
  if (error) throw new AppError(500, "Could not load templates", error.message);
  return ok({ placeholders: ["company", "college", "invite_link", "contact", "student", "drive", "detail", "link"],
    templates: data.map((t) => ({ ...t, builtIn: !t.college_id, overridden: !t.college_id && data.some((o) => o.college_id && o.name === t.name) })) });
});

const Body = z.object({
  name: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/, "lowercase letters, digits and _"),
  subject: z.string().trim().min(3).max(200),
  html: z.string().trim().min(10).max(20_000),
}).strict();

/** Create or replace the college's own template by name ({{placeholders}} are HTML-escaped when sent). Audited. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const body = await parseBody(req, Body);
  const { data: existing } = await ctx.db.from("email_templates").select("id").eq("college_id", ctx.collegeId).eq("name", body.name).maybeSingle();
  const { data, error } = existing
    ? await ctx.db.from("email_templates").update({ subject: body.subject, html: body.html }).eq("id", existing.id).select("id, name, subject, html").single()
    : await ctx.db.from("email_templates").insert({ ...body, college_id: ctx.collegeId }).select("id, name, subject, html").single();
  if (error) throw new AppError(500, "Could not save the template", error.message);
  await auditUser(ctx, existing ? "email_template_updated" : "email_template_created", "email_templates", data.id, { name: body.name });
  return ok(data, existing ? 200 : 201);
});
