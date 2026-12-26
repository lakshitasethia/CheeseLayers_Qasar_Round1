// Resume from the student's profile: verified skills first, projects from repo evidence, achievements from coding
// profiles and certificates, optionally ordered for a JD. Pure: the DB loader is src/lib/resume.ts.
// Claimed skills appear only with includeClaimed (and never as verified); the email only with includeContact.
import { normalizeSkill, skillsInText } from "@/lib/engines/taxonomy";
import { getStaticData } from "@/lib/static-data";

export type ResumeInput = {
  student: { full_name: string; branch: string | null; batch: number | null; cgpa: number | null; pct_10: number | null; pct_12: number | null; college: string | null; email: string | null };
  sources: { type: string; handle: string | null; consent_on: boolean }[];
  skills: { slug: string; name: string; category: string; state: "claimed" | "verified" | "expired"; confidence: number | null }[];
  evidence: { type: string; title: string | null; url: string | null; meta: Record<string, unknown> | null }[];
  requirement?: { label: string; skills: { slug: string; weight: number }[] } | null;
  includeClaimed?: boolean;
  includeContact?: boolean;
};

export type ResumeData = {
  header: { name: string; email: string | null; links: { label: string; url: string }[] };
  education: { programme: string; college: string | null; batch: number | null; cgpa: number | null; pct_10: number | null; pct_12: number | null };
  skills: { verified: { category: string; items: string[] }[]; claimed: string[] };
  projects: { name: string; description: string; tech: string[]; url: string }[];
  achievements: string[];
  tailoredFor: string | null;
};

const CATEGORY: Record<string, string> = { backend: "Backend", frontend: "Frontend", dsa: "DSA", core_cs: "CS fundamentals", data_ml: "Data & ML", cloud_devops: "Cloud & DevOps", soft: "Soft skills" };
const LINK: Record<string, (h: string) => { label: string; url: string }> = {
  github: (h) => ({ label: `github.com/${h}`, url: `https://github.com/${h}` }),
  linkedin: (h) => ({ label: `linkedin.com/${h.replace(/^\/+/, "")}`, url: `https://www.linkedin.com/${h.replace(/^\/+/, "")}` }),
  leetcode: (h) => ({ label: `leetcode.com/u/${h}`, url: `https://leetcode.com/u/${h}/` }),
  codeforces: (h) => ({ label: `codeforces.com/profile/${h}`, url: `https://codeforces.com/profile/${h}` }),
};
const num = (v: unknown) => (typeof v === "number" ? v : null);

export function buildResume(input: ResumeInput): ResumeData {
  const names = new Map(getStaticData().skills.map((s) => [s.slug, s.name]));
  const weight = new Map((input.requirement?.skills ?? []).map((s) => [s.slug, s.weight]));
  const w = (slug: string) => weight.get(slug) ?? 0;

  const verified = input.skills.filter((s) => s.state === "verified")
    .sort((a, b) => w(b.slug) - w(a.slug) || (b.confidence ?? 0) - (a.confidence ?? 0) || a.name.localeCompare(b.name));
  const groups = new Map<string, { items: string[]; score: number }>();
  for (const s of verified) {
    const g = groups.get(s.category) ?? { items: [], score: 0 };
    g.items.push(s.name);
    g.score = Math.max(g.score, w(s.slug));
    groups.set(s.category, g);
  }

  const projects = input.evidence
    .filter((e) => e.type === "repo" && e.url)
    .map((e) => {
      const m = e.meta ?? {};
      const langs = Object.entries((m.languages as Record<string, number> | undefined) ?? {}).sort((a, b) => b[1] - a[1]).map(([l]) => l);
      const fromCode = [...langs, ...((m.deps as string[] | undefined) ?? [])].map((t) => normalizeSkill(t));
      const fromText = skillsInText(`${e.title ?? ""} ${typeof m.description === "string" ? m.description : ""}`);
      const slugs = [...new Set([...fromCode, ...fromText].filter((s): s is string => !!s && names.has(s)))];
      const commits = num((m.commits as Record<string, unknown> | undefined)?.count);
      const [title, ...rest] = (e.title ?? e.url!.split("/").pop() ?? "Project").split(":");
      const description = (typeof m.description === "string" && m.description.trim()) || rest.join(":").trim()
        || `${langs[0] ?? "Software"} project${commits ? `, ${commits} commits` : ""}`;
      const relevance = slugs.reduce((a, s) => a + w(s), 0);
      const coherence = num((m.coherence as Record<string, unknown> | undefined)?.coherenceScore) ?? 0;
      return { name: title.trim(), description, tech: slugs.slice(0, 6).map((s) => names.get(s)!), url: e.url!, rank: relevance * 2 + coherence + (num(m.stars) ?? 0) / 100 };
    })
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))
    .slice(0, 4)
    .map((p) => ({ name: p.name, description: p.description, tech: p.tech, url: p.url }));

  // Coding profiles come first, so a long list of certificates can't push them past the cut.
  const achievements: string[] = [];
  const solved = Math.max(0, ...input.evidence.map((e) => (e.type === "leetcode" && num(e.meta?.totalSolved)) || 0));
  if (solved) achievements.push(`Solved ${solved} problems on LeetCode`);
  const certs: string[] = [];
  for (const e of input.evidence) {
    const m = e.meta ?? {};
    if (e.type === "codeforces" && num(m.rating)) achievements.push(`Codeforces rating ${m.rating}${num(m.maxRating) ? ` (max ${m.maxRating})` : ""}`);
    else if ((e.type === "badge" || e.type === "cert") && e.title && m.owner_verified !== false) certs.push(e.title.replace(/^(Credly badge|Coursera certificate):\s*/, (_, p: string) => (p.startsWith("Credly") ? "Credly badge: " : "Coursera: ")));
  }

  return {
    header: {
      name: input.student.full_name,
      email: input.includeContact ? input.student.email : null,
      links: input.sources.filter((s) => s.consent_on && s.handle && LINK[s.type]).map((s) => LINK[s.type](s.handle!)),
    },
    education: { programme: input.student.branch ? `B.E. ${input.student.branch}` : "B.E.", college: input.student.college, batch: input.student.batch,
      cgpa: input.student.cgpa, pct_10: input.student.pct_10, pct_12: input.student.pct_12 },
    skills: {
      verified: [...groups].sort((a, b) => b[1].score - a[1].score || b[1].items.length - a[1].items.length).map(([c, g]) => ({ category: CATEGORY[c] ?? c, items: g.items })),
      claimed: input.includeClaimed ? input.skills.filter((s) => s.state !== "verified").map((s) => s.name).sort() : [],
    },
    projects,
    achievements: [...new Set([...achievements, ...certs])].slice(0, 6),
    tailoredFor: input.requirement?.label ?? null,
  };
}

const LATEX_SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}", "&": "\\&", "%": "\\%", $: "\\$", "#": "\\#", _: "\\_", "{": "\\{", "}": "\\}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}",
};
export const escapeLatex = (s: string) => s.replace(/[\\&%$#_{}~^]/g, (c) => LATEX_SPECIAL[c]);
const escapeUrl = (u: string) => u.replace(/[\\%#{}]/g, (c) => `\\${c}`);

/** One-page LaTeX resume (article class; standard packages only, so it compiles as-is on Overleaf). */
export function toLatex(d: ResumeData): string {
  const e = escapeLatex;
  const contact = [...(d.header.email ? [`\\href{mailto:${escapeUrl(d.header.email)}}{${e(d.header.email)}}`] : []), ...d.header.links.map((l) => `\\href{${escapeUrl(l.url)}}{${e(l.label)}}`)];
  const edu = d.education;
  const scores = [edu.cgpa !== null ? `CGPA ${edu.cgpa.toFixed(2)}` : null, edu.pct_12 !== null ? `Class XII ${edu.pct_12}\\%` : null, edu.pct_10 !== null ? `Class X ${edu.pct_10}\\%` : null].filter(Boolean);
  const out = [
    "\\documentclass[10pt]{article}",
    "\\usepackage[a4paper,margin=1.6cm]{geometry}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage{lmodern}",
    "\\usepackage[hidelinks]{hyperref}",
    "\\usepackage{enumitem}",
    "\\usepackage{titlesec}",
    "\\titleformat{\\section}{\\large\\bfseries}{}{0pt}{}[\\titlerule]",
    "\\titlespacing{\\section}{0pt}{8pt}{4pt}",
    "\\setlist[itemize]{leftmargin=1.2em,itemsep=1pt,topsep=2pt}",
    "\\setlength{\\parindent}{0pt}",
    "\\pagestyle{empty}",
    "\\begin{document}",
    "\\begin{center}",
    `{\\LARGE\\bfseries ${e(d.header.name)}}\\\\[3pt]`,
    contact.length ? contact.join(" \\textbar{} ") : "",
    "\\end{center}",
    "\\section{Education}",
    `\\textbf{${e(edu.programme)}}${edu.college ? `, ${e(edu.college)}` : ""} \\hfill ${edu.batch ? `Batch of ${edu.batch}` : ""}\\\\`,
    scores.join(" \\quad "),
    "\\section{Skills}",
    ...(d.skills.verified.length ? d.skills.verified.map((g) => `\\textbf{${e(g.category)}:} ${e(g.items.join(", "))}\\\\`) : ["No verified skills yet.\\\\"]),
    "{\\small\\itshape Skills above are verified from public evidence (code, coding profiles, certificates).}",
    ...(d.skills.claimed.length ? [`\\\\\\textbf{Also learning (not yet verified):} ${e(d.skills.claimed.join(", "))}`] : []),
  ];
  if (d.projects.length) {
    out.push("\\section{Projects}", "\\begin{itemize}");
    for (const p of d.projects) out.push(`\\item \\textbf{\\href{${escapeUrl(p.url)}}{${e(p.name)}}}${p.tech.length ? ` --- \\textit{${e(p.tech.join(", "))}}` : ""}\\\\ ${e(p.description)}`);
    out.push("\\end{itemize}");
  }
  if (d.achievements.length) {
    out.push("\\section{Achievements}", "\\begin{itemize}", ...d.achievements.map((a) => `\\item ${e(a)}`), "\\end{itemize}");
  }
  out.push("\\end{document}", "");
  return out.join("\n");
}
