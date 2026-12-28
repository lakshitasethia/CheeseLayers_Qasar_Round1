// Resume in the one format Placify produces: Education, Technical Skills, Academic Projects, Research, Certifications,
// Achievements and Extra-curricular. Pure: the loader, README fetch and PDF drawing are in src/lib/resume.ts.
// It combines what we hold with the resume the student uploaded: all their skills (verified first), our repos plus a project only
// on their resume, their experience and certificates, and their achievements from both. College and CGPA come from the college's record;
// the email is added only with includeContact.
import { normalizeSkill, skillsInText } from "@/lib/engines/taxonomy";
import { getStaticData } from "@/lib/static-data";

type Imported = {
  education?: { institute?: string; degree?: string; year?: string }[];
  projects?: { title: string; description?: string; tech?: string[]; url?: string }[];
  experience?: { company: string; title?: string; duration?: string; description?: string }[];
  certifications?: string[];
  achievements?: { title: string; date?: string; partners?: string[]; description?: string }[];
  skillSlugs?: string[];
  unmappedSkills?: string[]; // on their resume but not in our skill list
};
export type ResumeInput = {
  student: { full_name: string; branch: string | null; batch: number | null; cgpa: number | null; college: string | null; email: string | null };
  sources: { type: string; handle: string | null; consent_on: boolean }[];
  skills: { slug: string; name: string; category: string; state: "claimed" | "verified" | "expired"; confidence: number | null }[];
  evidence: { type: string; title: string | null; url: string | null; meta: Record<string, unknown> | null; status?: string; observed_at?: string | null }[];
  requirement?: { label: string; skills: { slug: string; weight: number }[] } | null;
  includeContact?: boolean;
};

/** Text fields may mark bold phrases with **…**. */
export type ResumeProject = { name: string; url: string | null; tech: string[]; date: string; bullets: string[] };
export type ResumeEntry = { title: string; org: string; dates: string; bullets: string[] };
export type ResumeData = {
  header: { name: string; email: string | null; links: { type: string; label: string; url: string }[] };
  education: { college: string; degree: string; dates: string; cgpa: number | null };
  skills: { category: string; items: string[] }[];
  projects: ResumeProject[];
  experience: ResumeEntry[];
  research: ResumeEntry[];
  certifications: { name: string; date: string; via: { label: string; url: string } | null }[];
  achievements: ResumeEntry[];
};

const PROJECTS = 3;
const PER_GROUP = 10; // skills on one line of the resume
const ACHIEVEMENTS = 5;
const LINK: Record<string, (h: string) => { label: string; url: string }> = {
  linkedin: (h) => ({ label: "LinkedIn", url: `https://www.linkedin.com/${h.replace(/^\/+/, "")}` }),
  github: (h) => ({ label: "GitHub", url: `https://github.com/${h}` }),
  codeforces: (h) => ({ label: "Codeforces", url: `https://codeforces.com/profile/${h}` }),
  leetcode: (h) => ({ label: "LeetCode", url: `https://leetcode.com/u/${h}/` }),
};
const GROUPS = ["Languages", "ML/DS", "LLM/GenAI", "Backend & Data", "Frontend", "Tools", "CS Fundamentals", "Other"];
const LANGUAGES = new Set(["python", "java", "go", "rust", "kotlin", "csharp", "php", "ruby", "sql", "c", "cpp", "javascript", "typescript", "r-programming", "shell-scripting"]);
const GENAI = new Set(["generative-ai", "prompt-engineering", "llm-orchestration", "rag", "vector-databases", "llm-apis", "huggingface"]);
const BY_CATEGORY: Record<string, string> = { data_ml: "ML/DS", backend: "Backend & Data", frontend: "Frontend", cloud_devops: "Tools", dsa: "CS Fundamentals", core_cs: "CS Fundamentals" };
const groupOf = (s: { slug: string; category: string }) => (LANGUAGES.has(s.slug) ? "Languages" : GENAI.has(s.slug) ? "LLM/GenAI" : BY_CATEGORY[s.category]); // soft skills have no place in the format

const num = (v: unknown) => (typeof v === "number" ? v : null);
const text = (v: unknown) => (typeof v === "string" ? clean(v) : "");
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const SWAP: Record<string, string> = { "\u20b9": "Rs ", "\u2192": "to", "\u2010": "-", "\u2011": "-", "\u2012": "-" };
/** Keep what both the fonts and LaTeX can print: Latin letters and common punctuation (drops emoji, box drawing…). */
export const clean = (s: string) => s.replace(/[\u20b9\u2192\u2010-\u2012]/g, (c) => SWAP[c]).replace(/[^\n -~\u00a1-\u017f\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/g, " ").replace(/\s+/g, " ").trim();
const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=[A-Z])/).map((x) => x.trim()).filter(Boolean).slice(0, 3);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"];
export function monthYear(iso: unknown): string {
  const d = typeof iso === "string" ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : "";
}

/** The latest month in free text ("Mar 2025 \u2013 Present", "2026-04", "2024") as a number to sort by; still going on is latest of all, no date is oldest. */
export function recency(dates: string): number {
  if (/present|ongoing|current|till date/i.test(dates)) return Infinity;
  const iso = [...dates.matchAll(/\b((?:19|20)\d\d)-(\d\d)/g)].map((m) => Number(m[1]) * 12 + Number(m[2]));
  const written = [...dates.matchAll(/(?:\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+)?\b((?:19|20)\d\d)\b/gi)]
    .map((m) => Number(m[2]) * 12 + (m[1] ? "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[1].toLowerCase()) / 3 + 1 : 0));
  return Math.max(0, ...iso, ...written);
}
const listed = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "Role - Group (ABC)" or "Role (Club)". */
export const heading = (x: ResumeEntry) => (!x.org ? x.title : x.org.includes("(") ? `${x.title} - ${x.org}` : `${x.title} (${x.org})`);
function certName(title: string, issuer: string) {
  const name = clean(title).replace(/\s*-\s*Training Badge$/i, "");
  const by = /^amazon web services/i.test(issuer) ? "AWS" : issuer;
  return !by || name.toLowerCase().startsWith(by.toLowerCase()) || by.length + name.length > 85 ? name : `${by} \u2013 ${name}`;
}

const importedOf = (input: ResumeInput) => (input.evidence.find((e) => e.type === "resume")?.meta ?? {}) as Imported;
const sameProject = (repo: string, title: string) => key(title).length >= 4 && key(repo).includes(key(title));

/**
 * The student's repos, best first: ones that fit the JD, then ones they put on their own resume, then steady work.
 * Texts here are the fallback for repos without a usable README.
 */
export function rankRepos(input: ResumeInput): ResumeProject[] {
  const names = new Map(getStaticData().skills.map((s) => [s.slug, s.name]));
  const weight = new Map((input.requirement?.skills ?? []).map((s) => [s.slug, s.weight]));
  const github = input.sources.find((s) => s.type === "github")?.handle?.toLowerCase();
  const mine = importedOf(input).projects ?? [];
  return input.evidence
    .filter((e) => e.type === "repo" && e.url && e.url.split("/").pop()!.toLowerCase() !== github) // <user>/<user> is the GitHub profile page
    .map((e) => {
      const m = e.meta ?? {};
      const [title, ...rest] = (e.title ?? e.url!.split("/").pop()!).split(":");
      const own = mine.find((p) => sameProject(title, p.title));
      const langs = Object.entries((m.languages as Record<string, number> | undefined) ?? {}).sort((a, b) => b[1] - a[1]).map(([l]) => l);
      const slugs = [...new Set([...[...langs, ...((m.deps as string[] | undefined) ?? [])].map((t) => normalizeSkill(t)), ...skillsInText(`${e.title ?? ""} ${text(m.description)}`)])]
        .filter((s): s is string => !!s && names.has(s));
      const commits = m.commits as { count?: number; last?: string } | undefined;
      const about = text(m.description) || clean(rest.join(":")) || text(own?.description) || `${langs[0] ?? "Software"} project${commits?.count ? ` built over ${commits.count} commits` : ""}.`;
      const fit = slugs.reduce((a, s) => a + (weight.get(s) ?? 0), 0);
      const coherence = num((m.coherence as Record<string, unknown> | undefined)?.coherenceScore) ?? 0;
      return { rank: fit * 2 + (own ? 1 : 0) + coherence + (num(m.stars) ?? 0) / 100,
        project: { name: clean(title), url: e.url!, tech: slugs.slice(0, 6).map((s) => names.get(s)!), date: monthYear(commits?.last ?? m.pushedAt), bullets: sentences(about) } };
    })
    .sort((a, b) => b.rank - a.rank || a.project.name.localeCompare(b.project.name))
    .map((x) => x.project);
}

/** `written`: projects described from their README, by repo URL; they go ahead of repos that have none. null = leave this repo out. */
export function buildResume(input: ResumeInput, written: Map<string, ResumeProject | null> = new Map()): ResumeData {
  const weight = new Map((input.requirement?.skills ?? []).map((s) => [s.slug, s.weight]));
  const w = (slug: string) => weight.get(slug) ?? 0;
  const imported = importedOf(input);

  const groups = new Map<string, string[]>();
  const onTheirs = new Set(imported.skillSlugs ?? []);
  const first = (s: ResumeInput["skills"][number]) => (s.state === "verified" ? 2 : onTheirs.has(s.slug) ? 1 : 0);
  for (const s of input.skills.filter((x) => groupOf(x)).sort((a, b) => w(b.slug) - w(a.slug) || first(b) - first(a) || (b.confidence ?? 0) - (a.confidence ?? 0) || a.name.localeCompare(b.name)))
    groups.set(groupOf(s), [...(groups.get(groupOf(s)) ?? []), s.name].slice(0, PER_GROUP));
  const extra = [...new Set((imported.unmappedSkills ?? []).map(clean).filter((x) => x.length > 1 && x.length <= 30))].slice(0, PER_GROUP);
  if (extra.length) groups.set("Other", extra);

  const repos = rankRepos(input);
  // One place is kept for a project that is only on the student's own resume; the rest fill whatever our repos leave empty.
  const others = (imported.projects ?? []).filter((p) => !repos.some((r) => sameProject(r.name, p.title)))
    .map((p): ResumeProject => ({ name: clean(p.title), url: p.url && /^https:\/\//.test(p.url) ? p.url : null, tech: (p.tech ?? []).map(clean).slice(0, 7), date: "", bullets: sentences(text(p.description)) }));
  const ours = [...repos.flatMap((r) => written.get(r.url!) ?? []), ...repos.filter((r) => !written.has(r.url!))];
  const projects = [...ours.slice(0, others.length ? PROJECTS - 1 : PROJECTS), ...others].slice(0, PROJECTS);

  const entries = (imported.experience ?? []).map((x): ResumeEntry => ({ title: text(x.title) || clean(x.company), org: x.title ? clean(x.company) : "", dates: text(x.duration), bullets: sentences(text(x.description)) }));
  const research = entries.filter((x) => /research/i.test(`${x.title} ${x.org}`));
  const experience = entries.filter((x) => !research.includes(x) && /\b(intern|internship|engineer|developer|analyst|trainee|consultant)\b/i.test(x.title));

  const seen = new Set<string>();
  const certifications = input.evidence.filter((e) => (e.type === "cert" || e.type === "badge") && e.title)
    .map((e) => ({ e, issued: text(e.meta?.issuedAt) }))
    .sort((a, b) => b.issued.localeCompare(a.issued))
    .filter(({ e }) => !seen.has(key(e.title!)) && seen.add(key(e.title!)))
    .map(({ e, issued }): ResumeData["certifications"][number] => {
      return { name: certName(e.title!, text(e.meta?.issuer)), date: monthYear(issued), via: e.url ? { label: e.type === "badge" ? "Credly" : e.url.includes("coursera") ? "Coursera" : "Link", url: e.url } : null };
    });

  // Certificates that are only on their resume come after the ones we can link to.
  for (const c of (imported.certifications ?? []).map(clean)) {
    if (c && ![...seen].some((k) => k.includes(key(c)) || key(c).includes(k)) && seen.add(key(c))) certifications.push({ name: c, date: "", via: null });
  }

  // Achievements: the student's own section (one the officer declined is left out), then their resume's, then its club roles. Latest first.
  const added = input.evidence.filter((e) => e.type === "upload" && e.meta?.kind === "achievement" && e.status !== "rejected" && e.title).map((e): ResumeEntry => {
    const partners = ((e.meta!.partners as string[] | undefined) ?? []).map(clean).filter(Boolean);
    const date = monthYear(e.observed_at);
    return { title: clean(e.title!), org: "", dates: e.meta!.ongoing ? `${date} \u2013 Present` : date, bullets: partners.length ? [`Team achievement with ${listed(partners)}.`] : [] };
  });
  const theirs = (imported.achievements ?? []).map((a): ResumeEntry => {
    const partners = (a.partners ?? []).map(clean).filter(Boolean);
    return { title: clean(a.title), org: "", dates: /^\d{4}-\d\d/.test(a.date ?? "") ? monthYear(a.date) : text(a.date),
      bullets: [...sentences(text(a.description)).slice(0, 1), ...(partners.length ? [`Team achievement with ${listed(partners)}.`] : [])] };
  });
  const have = new Set<string>();
  const achievements = [...added, ...theirs, ...entries.filter((x) => !research.includes(x) && !experience.includes(x))]
    .filter((x) => x.title && !have.has(key(x.title)) && have.add(key(x.title)))
    .map((x) => ({ x, at: recency(x.dates) }))
    .sort((a, b) => (a.at === b.at ? 0 : b.at - a.at))
    .slice(0, ACHIEVEMENTS)
    .map(({ x }) => x);

  const st = input.student;
  const school = imported.education?.[0];
  return {
    header: {
      name: clean(st.full_name) || st.full_name,
      email: input.includeContact ? st.email : null,
      links: Object.keys(LINK).flatMap((t) => input.sources.filter((s) => s.type === t && s.consent_on && s.handle).slice(0, 1).map((s) => ({ type: t, ...LINK[t](s.handle!) }))),
    },
    education: { college: clean((st.college ?? "").replace(/\s*\(Demo\)$/i, "")), degree: text(school?.degree) || (st.branch ? `B.E. in ${st.branch}` : "B.E."), dates: text(school?.year) || (st.batch ? `Class of ${st.batch}` : ""), cgpa: st.cgpa },
    skills: GROUPS.filter((g) => groups.has(g)).map((g) => ({ category: g, items: groups.get(g)! })),
    projects, experience: experience.slice(0, 3), research: research.slice(0, 2), certifications: certifications.slice(0, 4), achievements,
  };
}

/** One step shorter, dropping the least important line first; null when nothing is left to drop. */
export function trimResume(d: ResumeData): ResumeData | null {
  const longest = d.projects.findLastIndex((p) => p.bullets.length > 2);
  if (d.certifications.length > 2) return { ...d, certifications: d.certifications.slice(0, -1) };
  if (d.achievements.length > 3) return { ...d, achievements: d.achievements.slice(0, -1) };
  if (longest >= 0) return { ...d, projects: d.projects.map((p, i) => (i === longest ? { ...p, bullets: p.bullets.slice(0, -1) } : p)) };
  if (d.projects.length > 2) return { ...d, projects: d.projects.slice(0, -1) };
  if (d.achievements.length > 2) return { ...d, achievements: d.achievements.slice(0, -1) };
  if (d.certifications.length) return { ...d, certifications: d.certifications.slice(0, -1) };
  return null;
}

const LATEX_SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}", "&": "\\&", "%": "\\%", $: "\\$", "#": "\\#", _: "\\_", "{": "\\{", "}": "\\}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}",
};
const LATEX_PUNCT: Record<string, string> = { "\u2013": "--", "\u2014": "---", "\u2018": "`", "\u2019": "'", "\u201c": "``", "\u201d": "''" };
export const escapeLatex = (s: string) => s.replace(/[\\&%$#_{}~^]/g, (c) => LATEX_SPECIAL[c]).replace(/[\u2013\u2014\u2018\u2019\u201c\u201d]/g, (c) => LATEX_PUNCT[c]);
const escapeUrl = (u: string) => u.replace(/[\\%#{}]/g, (c) => `\\${c}`);
/** Runs of plain and **bold** text. */
export const runs = (s: string) => s.split("**").map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((r) => r.text);
const rich = (s: string) => runs(s).map((r) => (r.bold ? `\\textbf{${escapeLatex(r.text)}}` : escapeLatex(r.text))).join("");

const ICON: Record<string, string> = { linkedin: "\\faLinkedin", github: "\\faGithub", codeforces: "\\faCode", leetcode: "\\faLaptopCode" };

/** The same resume as LaTeX, for editing on Overleaf (standard packages, pdfLaTeX). */
export function toLatex(d: ResumeData): string {
  const e = escapeLatex;
  const contact = [
    ...(d.header.email ? [`\\faEnvelope\\ ${e(d.header.email)}`] : []),
    ...d.header.links.map((l) => `${ICON[l.type]}\\ \\href{${escapeUrl(l.url)}}{${l.label}}`),
  ];
  const bullets = (xs: string[]) => (xs.length ? ["\\begin{itemize}", ...xs.map((b) => `  \\item ${rich(b)}`), "\\end{itemize}"] : ["\\par"]);
  const entry = (x: ResumeEntry) => [`\\entry{\\textbf{${e(heading(x))}}}{${e(x.dates)}}`, ...bullets(x.bullets)];
  const section = (title: string, lines: string[]) => (lines.length ? ["", `\\section{${title}}`, ...lines] : []);
  const edu = d.education;
  return [
    "\\documentclass[9pt,a4paper]{extarticle}",
    "\\usepackage[left=1.4cm,right=1.4cm,top=1cm,bottom=1cm]{geometry}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage{lmodern,textcomp,enumitem,titlesec,xcolor,fontawesome5}",
    "\\usepackage[colorlinks=true,urlcolor=blue]{hyperref}",
    "\\pagestyle{empty}",
    "\\setlength{\\parindent}{0pt}",
    "\\titleformat{\\section}{\\fontsize{12}{14}\\selectfont\\bfseries}{}{0pt}{\\MakeUppercase}[\\titlerule]",
    "\\titlespacing*{\\section}{0pt}{7pt}{4pt}",
    "\\setlist[itemize]{label=$\\bullet$,leftmargin=10.6pt,labelsep=5pt,itemsep=1.5pt,parsep=0pt,topsep=3pt,partopsep=0pt}",
    "\\newcommand{\\entry}[2]{\\par\\addvspace{5pt}#1\\hfill #2\\par}",
    "\\begin{document}",
    "\\begin{center}",
    `{\\fontsize{17.28}{20}\\selectfont\\bfseries \\MakeUppercase{${e(d.header.name)}}}\\\\[5pt]`,
    `{\\fontsize{10}{12}\\selectfont ${contact.join(" \\quad ")}}`,
    "% To add your phone number, put this before the closing brace on the line above:  \\quad \\faPhone\\ +91 ...",
    "\\end{center}",
    ...section("Education", [`\\entry{\\textbf{${e(edu.college)}}}{${e(edu.dates)}}`, `${e(edu.degree)}\\par`, ...(edu.cgpa !== null ? [`\\textbf{CGPA: ${edu.cgpa}}\\par`] : [])]),
    ...section("Technical Skills", [
      ...(d.skills.length ? d.skills.map((g) => `\\textbf{${e(g.category)}:} ${e(g.items.join(", "))}\\par\\vspace{2pt}`) : ["No skills added yet.\\par"]),
    ]),
    ...section("Academic Projects", d.projects.flatMap((p) => [
      `\\entry{\\textbf{${p.url ? `\\href{${escapeUrl(p.url)}}{${e(p.name)} \\faExternalLink*}` : e(p.name)}}}{${e(p.date)}}`,
      ...(p.tech.length ? [`\\textit{${e(p.tech.join(", "))}}\\par`] : []),
      ...bullets(p.bullets),
    ])),
    ...section("Experience", d.experience.flatMap(entry)),
    ...section("Research", d.research.flatMap(entry)),
    ...section("Certifications", d.certifications.flatMap((c) => [
      `\\entry{\\textbf{${e(c.name)}}}{${e(c.date)}}`,
      ...(c.via ? [`Credentials: \\href{${escapeUrl(c.via.url)}}{${c.via.label}}\\par`] : []),
    ])),
    ...section("Achievements and Extra-curricular", d.achievements.flatMap(entry)),
    "",
    "\\end{document}",
    "",
  ].join("\n");
}
