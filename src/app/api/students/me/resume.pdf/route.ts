import { getCollegeContext, withHandler } from "@/lib/api";
import { resumePdf } from "@/lib/resume";
import { resumeOpts } from "@/lib/resume-query";
import { limitBucket } from "@/lib/accounts";

/** My resume as a PDF: what we hold combined with the resume I uploaded, all my skills (verified first), my latest achievements; no email unless ?include_contact=true, ordered for ?jd_id. */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("student");
  await limitBucket("resume", ctx.userId);
  const pdf = await resumePdf(ctx, resumeOpts(req));
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="resume.pdf"', "Cache-Control": "no-store" } });
});
