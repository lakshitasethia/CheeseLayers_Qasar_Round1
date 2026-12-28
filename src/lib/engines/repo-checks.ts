// Two checks on a GitHub repo before its skills count. Pure: GitHub facts in, verdicts out.
//   checkDates: commit dates are set by the author's computer and can be faked; GitHub's push times can't.
//   myWork:     in a team repo, only the languages, files and packages of the files this student changed.
const DAY = 86_400_000;
const LATE_MS = 7 * DAY; // pushed more than a week after the commit's own date
const MIN_LINES = 20; // a smaller edit doesn't show a skill
const BYTES_PER_LINE = 40;

/** ok: push times back the dates up. mismatch: they don't. unconfirmed: GitHub has no push record that covers them. */
export type DateCheck = { status: "ok" | "mismatch" | "unconfirmed"; pushDays: number };
const days = (iso: string[]) => new Set(iso.map((d) => d.slice(0, 10))).size;

/**
 * commits: the student's commit dates. pushes: when the student pushed. logStart: oldest entry in the repo's activity log
 * (anyone's), null when GitHub has none. createdAt: when the repo was made on GitHub.
 */
export function checkDates(i: { commits: string[]; pushes: string[]; logStart: string | null; createdAt: string }): DateCheck {
  const pushDays = days(i.pushes);
  if (!i.commits.length || !i.pushes.length || !i.logStart) return { status: "unconfirmed", pushDays };
  // A log that reaches back to the repo's creation covers every commit; a shorter one only covers commits made after it starts.
  const complete = Date.parse(i.logStart) <= Date.parse(i.createdAt) + 2 * DAY;
  const covered = complete ? i.commits : i.commits.filter((c) => c >= i.logStart!);
  if (covered.length * 2 < i.commits.length) return { status: "unconfirmed", pushDays };
  const pushes = i.pushes.map((p) => Date.parse(p)).sort((a, b) => a - b);
  const late = covered.filter((c) => {
    const next = pushes.find((p) => p >= Date.parse(c) - 60_000); // a minute of clock drift
    return next !== undefined && next - Date.parse(c) > LATE_MS;
  });
  const oneGo = pushDays === 1 && days(covered) >= 2;
  return { status: oneGo || late.length * 2 > covered.length ? "mismatch" : "ok", pushDays };
}

export type ChangedFile = { filename: string; additions: number };
export type Manifest = { path: string; deps: string[] };

const EXT: Record<string, string> = { py: "Python", ipynb: "Jupyter Notebook", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  ts: "TypeScript", tsx: "TypeScript", java: "Java", kt: "Kotlin", kts: "Kotlin", c: "C", h: "C", cpp: "C++", cc: "C++", cxx: "C++", hpp: "C++", cs: "C#",
  css: "CSS", scss: "SCSS", sass: "Sass", html: "HTML", htm: "HTML", dart: "Dart", go: "Go", tf: "HCL", hcl: "HCL", php: "PHP", rb: "Ruby", rs: "Rust",
  r: "R", sh: "Shell", bash: "Shell", swift: "Swift", svelte: "Svelte", vue: "Vue", sql: "SQL" };
const SQL_DIALECTS = ["SQL", "PLpgSQL", "PLSQL", "TSQL"]; // GitHub names .sql files by dialect
const GENERATED = /(^|\/)(node_modules|vendor|dist|build|\.next|venv|\.venv|site-packages|__pycache__)\/|\.min\.(js|css)$/;
const WEB = ["JavaScript", "TypeScript", "Vue", "Svelte"];
const PY = ["Python", "Jupyter Notebook"];
const JVM = ["Java", "Kotlin"];
const CODE_FOR: Record<string, string[]> = { "package.json": WEB, "requirements.txt": PY, "pyproject.toml": PY, "pom.xml": JVM, "build.gradle": JVM, "build.gradle.kts": JVM };

const base = (p: string) => p.split("/").pop()!;
const languageOf = (p: string) => (/^Dockerfile/.test(base(p)) ? "Dockerfile" : EXT[base(p).split(".").pop()!.toLowerCase()]);

/**
 * The student's share of a team repo. Languages: bytes estimated from the lines they added. Packages: a manifest counts only if they
 * wrote code in its language under its folder, so the person who did ml/*.py doesn't get React from package.json.
 */
// ponytail: folder + language decides who used a package; two people sharing one package.json both get it. Parse imports if that matters.
export function myWork(changed: ChangedFile[], repo: { languages: Record<string, number>; files: string[]; manifests: Manifest[] }) {
  const mine = changed.filter((f) => f.additions > 0 && !GENERATED.test(f.filename));
  const linesIn = (langs: string[], dir = "") =>
    mine.reduce((n, f) => n + (f.filename.startsWith(dir) && langs.includes(languageOf(f.filename) ?? "") ? f.additions : 0), 0);
  const languages: Record<string, number> = {};
  for (const [lang, bytes] of Object.entries(repo.languages)) {
    const lines = linesIn([SQL_DIALECTS.includes(lang) ? "SQL" : lang]);
    if (lines >= (lang === "Dockerfile" ? 1 : MIN_LINES)) languages[lang] = Math.min(bytes, lines * BYTES_PER_LINE);
  }
  const names = new Set(mine.map((f) => f.filename));
  const files = repo.files.filter((p) => names.has(p)); // still in the repo, and theirs
  const deps = repo.manifests.filter((m) => linesIn(CODE_FOR[base(m.path)] ?? [], m.path.slice(0, -base(m.path).length)) >= MIN_LINES).flatMap((m) => m.deps);
  return { languages, files, deps: [...new Set(deps)] };
}
