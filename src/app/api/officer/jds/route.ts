import { z } from "zod";
import { AppError, getCollegeContext, ok, parseUpload, withHandler } from "@/lib/api";
import { extractJd, suggestRule } from "@/lib/agents/jd-extractor";
import { auditUser } from "@/lib/audit";
import { pdfText } from "@/lib/connectors/documents";

const Body = z.object({ company_id: z.uuid(), role: z.string().trim().min(2).max(120), text: z.string().trim().min(50).max(50_000) });

/**
 * JD → structured requirements (one LLM call), stored on a new jds row. JSON {company_id, role, text} or
 * multipart {company_id, role, file: PDF}. Returns a suggested eligibility rule; it is NOT applied.
 */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  let input: z.infer<typeof Body>;
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/")) {
    const up = await parseUpload(req, ["pdf"]);
    input = Body.parse({ company_id: up.form.get("company_id"), role: up.form.get("role"), text: await pdfText(up.bytes) });
  } else {
    let json: unknown;
    try {
      json = await req.json();
    } catch {
      throw new AppError(400, "Request body must be valid JSON");
    }
    input = Body.parse(json);
  }
  // RLS: only the caller's college's companies are visible.
  const { data: company } = await ctx.db.from("companies").select("id, name").eq("id", input.company_id).maybeSingle();
  if (!company) throw new AppError(404, "Company not found");

  const extracted = await extractJd(input.text, input.role, ctx.userId);
  const { data: jd, error } = await ctx.db.from("jds").insert({ college_id: ctx.collegeId, company_id: company.id, role: extracted.role,
    text: input.text, extracted, ctc_lpa: extracted.ctc_lpa }).select("id, role, extracted, ctc_lpa, created_at").single();
  if (error) throw new AppError(500, "Could not save JD", error.message);
  await auditUser(ctx, "jd_extracted", "jds", jd.id, { company: company.name, role: extracted.role, skills: extracted.skills.length, unmapped: extracted.unmapped.length });
  return ok({ jd, suggestedRule: suggestRule(extracted) }, 201);
});
