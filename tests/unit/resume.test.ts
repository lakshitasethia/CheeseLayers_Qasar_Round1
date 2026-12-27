import { describe, expect, it } from "vitest";
import { buildResume, clean, escapeLatex, rankRepos, toLatex, trimResume, type ResumeInput, type ResumeProject } from "@/lib/engines/resume";

const input: ResumeInput = {
  student: { full_name: "Test & Co 100%", branch: "CSE", batch: 2027, cgpa: 7.4, college: "Demo College (Demo)", email: "x@example.invalid" },
  sources: [{ type: "github", handle: "demo-user", consent_on: true }, { type: "leetcode", handle: "off", consent_on: false }],
  skills: [
    { slug: "python", name: "Python", category: "backend", state: "verified", confidence: 0.9 },
    { slug: "sql", name: "SQL", category: "backend", state: "verified", confidence: 0.7 },
    { slug: "rag", name: "RAG", category: "data_ml", state: "verified", confidence: 0.7 },
    { slug: "react", name: "React", category: "frontend", state: "claimed", confidence: 0.2 },
  ],
  evidence: [
    { type: "repo", title: "demo-user", url: "https://github.com/demo-user/demo-user", meta: { coherence: { coherenceScore: 1 } } },
    { type: "repo", title: "py-tool", url: "https://github.com/demo-user/py-tool", meta: { languages: { Python: 10 }, coherence: { coherenceScore: 1 }, commits: { count: 9, last: "2026-09-03T10:00:00Z" } } },
    { type: "repo", title: "sql-lab: SQL project", url: "https://github.com/demo-user/sql-lab", meta: { languages: { PLpgSQL: 5 }, deps: ["postgres"], coherence: { coherenceScore: 0.5 } } },
  ],
};
const resume = { type: "resume", title: "Resume import", url: null, meta: {
  education: [{ institute: "Somewhere Else", degree: "BTech in Data Science", year: "2024 – Present" }],
  projects: [{ title: "SQL Lab", description: "One. Two." }, { title: "Offline App", description: "Built an app.", tech: ["Flutter"] }],
  experience: [{ title: "Head of Marketing", company: "Club", duration: "2026" }, { title: "Research Assistant", company: "Lab" }, { title: "Backend Intern", company: "Acme" }],
} };

describe("resume engine", () => {
  it("lists verified skills only in the format's groups, no email and only consented links by default", () => {
    const d = buildResume(input);
    expect(d.skills.verified).toEqual([{ category: "Languages", items: ["Python", "SQL"] }, { category: "LLM/GenAI", items: ["RAG"] }]);
    expect(d.skills.claimed).toEqual([]);
    expect(d.header.email).toBeNull();
    expect(d.header.links.map((l) => l.url)).toEqual(["https://github.com/demo-user"]);
    expect(d.education).toEqual({ college: "Demo College", degree: "B.E. in CSE", dates: "Class of 2027", cgpa: 7.4 });
  });
  it("orders skills and projects for a JD and skips the GitHub profile repo", () => {
    const d = buildResume({ ...input, requirement: { label: "Data role", skills: [{ slug: "sql", weight: 1 }] }, includeClaimed: true, includeContact: true });
    expect(d.skills.verified[0].items[0]).toBe("SQL");
    expect(d.projects.map((p) => p.name)).toEqual(["sql-lab", "py-tool"]);
    expect(d.skills.claimed).toEqual(["React"]);
    expect(d.header.email).toBe("x@example.invalid");
  });
  it("uses the imported resume for degree, activities and spare project places; the college stays the one on record", () => {
    const d = buildResume({ ...input, evidence: [...input.evidence, resume] });
    expect(d.education).toMatchObject({ college: "Demo College", degree: "BTech in Data Science", dates: "2024 – Present" });
    expect(d.projects.map((p) => p.name)).toEqual(["sql-lab", "py-tool", "Offline App"]); // on their resume → first; no repo → last
    expect([d.activities, d.research, d.experience].map((x) => x.map((e) => e.title))).toEqual([["Head of Marketing"], ["Research Assistant"], ["Backend Intern"]]);
  });
  it("README descriptions replace the plain text and go first", () => {
    const [py] = rankRepos(input);
    expect(py).toMatchObject({ name: "py-tool", date: "Sept 2026", bullets: ["Python project built over 9 commits."] });
    const w: ResumeProject = { name: "SQL Lab", url: "https://github.com/demo-user/sql-lab", tech: ["Postgres"], date: "", bullets: ["Built a **query planner** & more."] };
    const d = buildResume(input, new Map([[w.url!, w]]));
    expect(d.projects.map((p) => p.name)).toEqual(["SQL Lab", "py-tool"]);
    expect(buildResume(input, new Map([[py.url!, null]])).projects.map((p) => p.name)).toEqual(["sql-lab"]); // notes and copies are left out
    expect(toLatex(d)).toContain("\\item Built a \\textbf{query planner} \\& more.");
  });
  it("certificates: newest first, no duplicates, dated and linked", () => {
    const badge = (title: string, issuedAt: string, type = "badge") => ({ type, title, url: "https://www.credly.com/badges/1", meta: { issuer: "Cisco", issuedAt } });
    const d = buildResume({ ...input, evidence: [badge("Old", "2025-01-02"), badge("New", "2026-10-30"), { type: "cert", title: "old", url: null, meta: {} }] });
    expect(d.certifications.map((c) => [c.name, c.date, c.via?.label])).toEqual([["Cisco – New", "Oct 2026", "Credly"], ["Cisco – Old", "Jan 2025", "Credly"]]);
  });
  it("trims step by step and stops", () => {
    let d = buildResume({ ...input, evidence: [...input.evidence, resume] }), n = 0;
    for (let next = trimResume(d); next; next = trimResume(d)) { d = next; n++; }
    expect(n).toBeLessThan(20);
    expect(d.projects.length).toBe(2);
  });
  it("escapes LaTeX specials, drops emoji and renders sections", () => {
    expect(escapeLatex("a & b 100% $5 #1 x_y {z} ~ ^ \\")).toBe("a \\& b 100\\% \\$5 \\#1 x\\_y \\{z\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}");
    expect(clean("🚀 Fast → cheap ₹5")).toBe("Fast to cheap Rs 5");
    const tex = toLatex(buildResume(input));
    expect(tex).toContain("Test \\& Co 100\\%");
    expect(tex).toMatch(/\\section\{Education\}[\s\S]*\\section\{Technical Skills\}[\s\S]*\\section\{Academic Projects\}/);
    expect(tex.trim().endsWith("\\end{document}")).toBe(true);
  });
});
