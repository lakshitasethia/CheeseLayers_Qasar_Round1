// LinkedIn (data-export ZIP or "Save to PDF") and resume PDF imports. Everything here is CLAIMED only.
// PDFs: pdf-parse → ONE generateJSON call, cached by file hash.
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
  const parser = new PDFParse({ data: buf.slice(), CanvasFactory });
  try {
    const { text } = await parser.getText();
    if (!text.trim()) throw new ConnectorError(422, "PDF has no extractable text (scanned image?)");
    return text.slice(0, MAX_TEXT);
  } finally {
    await parser.destroy();
  }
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
  const text = await pdfText(buf);
  return generateJSON({
    ...(who ? { rateLimit: { bucket: "llm:document-import" as const, who } } : {}),
    system: "You extract structured data from a LinkedIn profile PDF export. Copy values verbatim; never invent entries. Use empty arrays when a section is missing.",
    prompt: `LinkedIn profile text:\n"""\n${text}\n"""\nReturn skills (names only), positions, education, certifications and projects.`,
    schema: LinkedinSchema,
    cacheKey: `linkedin-pdf:${fileHash(buf)}`,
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
});
export type ResumeImport = z.infer<typeof ResumeSchema>;

export async function parseResume(buf: Uint8Array, who?: string): Promise<ResumeImport> {
  const text = await pdfText(buf);
  return generateJSON({
    ...(who ? { rateLimit: { bucket: "llm:document-import" as const, who } } : {}),
    system: "You extract structured data from a student's resume. Copy values verbatim from the text; never invent anything. Use empty arrays for missing sections.",
    prompt: `Resume text:\n"""\n${text}\n"""\nExtract name, education, skills (technology/skill names only), projects (with tech used), experience and certifications.`,
    schema: ResumeSchema,
    cacheKey: `resume:${fileHash(buf)}`,
  });
}
