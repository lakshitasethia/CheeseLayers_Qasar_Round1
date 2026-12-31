import { z } from "zod";
import { AppError, getCollegeContext, withHandler } from "@/lib/api";
import { atRiskXlsx, heatmapXlsx, mockXlsx, reportPdf } from "@/lib/exports";
import { finalBatch, naacWorkbook, studentsWorkbook } from "@/lib/reports";
import { limitBucket } from "@/lib/accounts";

const FILES = ["heatmap.xlsx", "students.xlsx", "at-risk.xlsx", "mock-report.xlsx", "report.pdf", "naac.xlsx"] as const;
const Query = z.object({
  batch: z.coerce.number().int().min(2000).max(2100).optional(),
  branch: z.string().trim().min(1).max(20).transform((s) => s.toUpperCase()).optional(),
});
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Downloads (attachments, audited): heatmap.xlsx, students.xlsx (no gender/category), at-risk.xlsx (approved flags only),
 * mock-report.xlsx, report.pdf (2-page summary), naac.xlsx (NAAC 5.2.1–5.2.3 + NIRF GO + evidence). ?batch (default final year), ?branch (heatmap).
 * naac.xlsx, students.xlsx and at-risk.xlsx: officer/college_admin only; the rest also dept_coord (own department via RLS).
 */
export const GET = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/export/[file]">) => {
  const file = (await params).file;
  if (!(FILES as readonly string[]).includes(file)) throw new AppError(404, `Unknown export; one of ${FILES.join(", ")}`);
  const staffOnly = ["naac.xlsx", "students.xlsx", "at-risk.xlsx"].includes(file);
  const ctx = staffOnly ? await getCollegeContext("officer", "college_admin") : await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  await limitBucket("export", ctx.userId);
  const q = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const batch = q.batch ?? finalBatch();
  const [buf, name] =
    file === "heatmap.xlsx" ? [await heatmapXlsx(ctx, batch, q.branch), `heatmap-${batch}${q.branch ? `-${q.branch}` : ""}.xlsx`]
    : file === "students.xlsx" ? [await studentsWorkbook(ctx, batch), `students-${batch}.xlsx`]
    : file === "at-risk.xlsx" ? [await atRiskXlsx(ctx, q.batch), `at-risk${q.batch ? `-${q.batch}` : ""}.xlsx`]
    : file === "mock-report.xlsx" ? [await mockXlsx(ctx, q.batch), `mock-report${q.batch ? `-${q.batch}` : ""}.xlsx`]
    : file === "report.pdf" ? [await reportPdf(ctx, batch), `placement-summary-${batch}.pdf`]
    : [await naacWorkbook(ctx), `naac-nirf-${new Date().toISOString().slice(0, 10)}.xlsx`];
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": file.endsWith(".pdf") ? "application/pdf" : XLSX_TYPE, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
});
