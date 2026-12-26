import { describe, expect, it } from "vitest";
import { buildResume, escapeLatex, toLatex, type ResumeInput } from "@/lib/engines/resume";

const input: ResumeInput = {
  student: { full_name: "Test & Co 100%", branch: "CSE", batch: 2027, cgpa: 7.4, pct_10: 80.1, pct_12: 76.8, college: "Demo College", email: "x@example.invalid" },
  sources: [{ type: "github", handle: "demo-user", consent_on: true }, { type: "leetcode", handle: "off", consent_on: false }],
  skills: [
    { slug: "python", name: "Python", category: "backend", state: "verified", confidence: 0.9 },
    { slug: "sql", name: "SQL", category: "backend", state: "verified", confidence: 0.7 },
    { slug: "react", name: "React", category: "frontend", state: "claimed", confidence: 0.2 },
  ],
  evidence: [
    { type: "repo", title: "py-tool", url: "https://github.com/demo-user/py-tool", meta: { languages: { Python: 10 }, coherence: { coherenceScore: 1 } } },
    { type: "repo", title: "sql-lab: SQL project", url: "https://github.com/demo-user/sql-lab", meta: { languages: { PLpgSQL: 5 }, deps: ["postgres"], coherence: { coherenceScore: 0.5 } } },
    { type: "leetcode", title: "LeetCode", url: "https://leetcode.com/u/x/", meta: { totalSolved: 64 } },
  ],
};

describe("resume engine", () => {
  it("lists verified skills only, no email and only consented links by default", () => {
    const d = buildResume(input);
    expect(d.skills.verified).toEqual([{ category: "Backend", items: ["Python", "SQL"] }]);
    expect(d.skills.claimed).toEqual([]);
    expect(d.header.email).toBeNull();
    expect(d.header.links.map((l) => l.url)).toEqual(["https://github.com/demo-user"]);
    expect(d.achievements).toContain("Solved 64 problems on LeetCode");
  });
  it("orders skills and projects for a JD", () => {
    const d = buildResume({ ...input, requirement: { label: "Data role", skills: [{ slug: "sql", weight: 1 }] }, includeClaimed: true, includeContact: true });
    expect(d.skills.verified[0].items[0]).toBe("SQL");
    expect(d.projects[0].name).toBe("sql-lab");
    expect(d.skills.claimed).toEqual(["React"]);
    expect(d.header.email).toBe("x@example.invalid");
  });
  it("puts one LeetCode line and Codeforces ahead of a long list of certificates", () => {
    const certs = Array.from({ length: 7 }, (_, i) => ({ type: "badge", title: `Badge ${i}`, url: null, meta: {} }));
    const d = buildResume({ ...input, evidence: [...certs, ...input.evidence, { type: "leetcode", title: null, url: null, meta: { totalSolved: 12 } },
      { type: "codeforces", title: null, url: null, meta: { rating: 864 } }] });
    expect(d.achievements).toHaveLength(6);
    expect(d.achievements.slice(0, 3)).toEqual(["Solved 64 problems on LeetCode", "Codeforces rating 864", "Badge 0"]);
  });
  it("escapes LaTeX specials and renders sections", () => {
    expect(escapeLatex("a & b 100% $5 #1 x_y {z} ~ ^ \\")).toBe("a \\& b 100\\% \\$5 \\#1 x\\_y \\{z\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}");
    const tex = toLatex(buildResume(input));
    expect(tex).toContain("Test \\& Co 100\\%");
    expect(tex).toMatch(/\\section\{Skills\}[\s\S]*\\section\{Projects\}/);
    expect(tex.trim().endsWith("\\end{document}")).toBe(true);
  });
});
