// LinkedIn (data-export ZIP or "Save to PDF") and resume PDF imports. Everything here is CLAIMED only.
// PDFs: pdf-parse → ONE generateJSON call, cached by file hash. When pdf-parse can't read one, the model gets the PDF itself.
import { createHash } from "node:crypto";
import JSZip from "jszip";
import Papa from "papaparse";
import { PDFParse } from "pdf-parse";
import { CanvasFactory, getPath } from "pdf-parse/worker";
import { z } from "zod";
import { generateJSON } from "@/lib/llm";
import { ConnectorError } from "./http";

const MAX_TEXT = 15_000;
// pdf-parse's Next.js/Vercel setup: an explicit worker file (traced into the function via next.config
// outputFileTracingIncludes) and its Node canvas factory, instead of pdf.js guessing at runtime.
PDFParse.setWorker(getPath());
export const fileHash = (buf: Uint8Array) => createHash("sha256").update(buf).digest("hex");

export async function pdfText(buf: Uint8Array): Promise<string> {
  // A copy: pdf.js transfers (detaches) the buffer it is given, which would leave the caller's bytes empty
  // and make every later fileHash() the hash of an empty file (one shared cache key for every PDF).
  let parser: PDFParse | undefined;
  let text: string;
  try {
    parser = new PDFParse({ data: buf.slice(), CanvasFactory });
    text = (await parser.getText()).text.replaceAll("\u0000", ""); // Postgres can't store NUL
  } catch (e) {
    console.error("[pdf] could not read", e);
    if (e instanceof Error && /password/i.test(`${e.name} ${e.message}`)) throw new ConnectorError(400, "This PDF is password-protected. Save a copy without the password and upload that.");
    throw new ConnectorError(422, "This PDF couldn't be read. Export it again as a PDF and retry.");
  } finally {
    await parser?.destroy().catch(() => {});
  }
  // Only page markers ("-- 1 of 2 --") left means there is no text.
  if (!text.replace(/^-- \d+ of \d+ --$/gm, "").trim()) throw new ConnectorError(422, "This PDF has no text in it (a scanned image?).");
  return text.slice(0, MAX_TEXT);
}

/** One model call on the PDF's text or, if that can't be extracted, on the PDF itself. */
async function readPdf<S extends z.ZodType>(buf: Uint8Array, what: string, opts: { system: string; ask: string; schema: S; cacheKey: string; who?: string }): Promise<z.infer<S>> {
  const { system, ask, schema, cacheKey, who } = opts;
  const call = { system, schema, cacheKey, ...(who ? { rateLimit: { bucket: "llm:document-import" as const, who } } : {}) };
  let text: string;
  try {
    text = await pdfText(buf);
  } catch (e) {
    if (!(e instanceof ConnectorError) || e.status !== 422) throw e;
    try {
      return await generateJSON({ ...call, pdf: buf, prompt: `The ${what} is the attached PDF.\n${ask}` });
    } catch (e2) {
      if (e2 instanceof Error && e2.name === "ApiError" && (e2 as Error & { status?: number }).status === 400) throw e; // the model can't open it either
      throw e2;
    }
  }
  return generateJSON({ ...call, prompt: `${what} text:\n"""\n${text}\n"""\n${ask}` });
}

const str = z.string();
const LinkedinSchema = z.object({
  skills: z.array(str),
  positions: z.array(z.object({ company: str, title: str, startedOn: str.optional(), finishedOn: str.optional(), description: str.optional() })),
  education: z.array(z.object({ school: str, degree: str.optional(), startDate: str.optional(), endDate: str.optional() })),
  certifications: z.array(z.object({ name: str, authority: str.optional(), url: str.optional() })),
  projects: z.array(z.object({ title: str, description: str.optional(), url: str.optional() })).optional(),
});
export type LinkedinImport = z.infer<typeof LinkedinSchema>;

/** LinkedIn data-export ZIP: Skills/Positions/Education/Certifications/Projects CSVs (missing files are fine). */
export async function parseLinkedinZip(buf: Uint8Array): Promise<LinkedinImport> {
  const zip = await JSZip.loadAsync(buf).catch(() => {
    throw new ConnectorError(400, "Not a valid ZIP file");
  });
  const csv = async (name: string): Promise<Record<string, string>[]> => {
    const file = Object.values(zip.files).find((f) => !f.dir && f.name.split("/").pop()?.toLowerCase() === name.toLowerCase());
    if (!file) return [];
    return Papa.parse<Record<string, string>>(await file.async("string"), { header: true, skipEmptyLines: true }).data;
  };
  const [skills, positions, education, certs, projects] = await Promise.all(
    ["Skills.csv", "Positions.csv", "Education.csv", "Certifications.csv", "Projects.csv"].map(csv));
  return {
    skills: skills.map((r) => r.Name).filter(Boolean),
    positions: positions.map((r) => ({ company: r["Company Name"] ?? "", title: r.Title ?? "", startedOn: r["Started On"], finishedOn: r["Finished On"], description: r.Description })),
    education: education.map((r) => ({ school: r["School Name"] ?? "", degree: r["Degree Name"], startDate: r["Start Date"], endDate: r["End Date"] })),
    certifications: certs.map((r) => ({ name: r.Name ?? "", authority: r.Authority, url: r.Url })),
    projects: projects.map((r) => ({ title: r.Title ?? "", description: r.Description, url: r.Url })),
  };
}

export async function parseLinkedinPdf(buf: Uint8Array, who?: string): Promise<LinkedinImport> {
  return readPdf(buf, "LinkedIn profile", {
    system: "You extract structured data from a LinkedIn profile PDF export. Copy values verbatim; never invent entries. Use empty arrays when a section is missing.",
    ask: "Return skills (names only), positions, education, certifications and projects.",
    schema: LinkedinSchema, cacheKey: `linkedin-pdf:${fileHash(buf)}`, who,
  });
}

const ResumeSchema = z.object({
  name: str,
  // No email/phone: contact details are never extracted, cached or stored (privacy).
  education: z.array(z.object({ institute: str, degree: str.optional(), year: str.optional(), score: str.optional() })),
  skills: z.array(str),
  projects: z.array(z.object({ title: str, description: str.optional(), tech: z.array(str), url: str.optional() })),
  experience: z.array(z.object({ company: str, title: str.optional(), duration: str.optional(), description: str.optional() })),
  certifications: z.array(str),
  achievements: z.array(z.object({ title: str, date: str.optional(), partners: z.array(str).optional(), description: str.optional() })),
});
export type ResumeImport = z.infer<typeof ResumeSchema>;

export async function parseResume(buf: Uint8Array, who?: string): Promise<ResumeImport> {
  return readPdf(buf, "Resume", {
    system: "You extract structured data from a student's resume. Copy values verbatim from the text; never invent anything. Use empty arrays for missing sections.",
    ask: "Extract name, education, skills (technology/skill names only), projects (with tech used), experience (jobs, internships and positions in clubs or committees), certifications, "
      + "and achievements (awards, ranks, hackathon and competition results, sports and other extra-curriculars not already under experience; date as YYYY-MM when a month is given, partners = teammates' names).",
    schema: ResumeSchema, cacheKey: `resume:v2:${fileHash(buf)}`, who,
  });
}
