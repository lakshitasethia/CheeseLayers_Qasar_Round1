// GitHub: public repos with the SERVER token (never a user OAuth token). Languages, notable files,
// dependency names and the user's own commit history per repo (coherence = anti-cheating signal). Commit dates are checked against
// GitHub's push times, and in a team repo only the files the user changed count (src/lib/engines/repo-checks.ts).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";
import { checkDates, myWork, type ChangedFile, type DateCheck, type Manifest } from "@/lib/engines/repo-checks";
import { fileMatches } from "@/lib/engines/taxonomy";
import { getStaticData } from "@/lib/static-data";
import { ConnectorError, fetchJSON, fetchText, withFixture } from "./http";

const TTL = 6;
const API = "https://api.github.com";
const DETAIL_REPOS = 12;
const REPOS_AT_ONCE = 4;
const RATE_FLOOR = 50;
// ponytail: a team repo with more commits than this is sampled evenly; raise it if students lose skills they did work on.
const MAX_COMMITS_READ = 40;
const COMMIT_TTL = 24 * 90; // a commit never changes

export type RepoCoherence = { commitCount: number; distinctDays: number; spanDays: number; singleDumpRisk: boolean; coherenceScore: number };
export type GithubRepo = {
  name: string; url: string; description: string | null; pushedAt: string; createdAt: string; sizeKb: number; stars: number;
  languages: Record<string, number>; files: string[]; deps: string[];
  commits: { count: number; first: string | null; last: string | null; distinctDays: number; spanDays: number };
  coherence: RepoCoherence;
  /** Commit dates vs GitHub's push times. Absent on evidence synced before this check existed. */
  dates?: DateCheck;
  /** Others committed too: languages, files and deps above are only this student's. */
  team?: boolean;
};
export type GithubResult = { handle: string; profileUrl: string; repos: GithubRepo[]; skippedForks: number; warnings: string[] };

type ApiRepo = { name: string; full_name: string; html_url: string; description: string | null; fork: boolean; pushed_at: string; created_at: string;
  size: number; stargazers_count: number; default_branch: string };

// Paths worth keeping from the tree: every skills.json detect.files pattern plus the spec's list.
const EXTRA_PATTERNS = ["requirements.txt", "pyproject.toml", "package.json", "pom.xml", "go.mod", ".sql", ".ipynb", "kubernetes/", "helm/"];
let patterns: string[] | undefined;
const interesting = (p: string) => {
  patterns ??= [...new Set([...getStaticData().skills.flatMap((s) => s.detect.files ?? []), ...EXTRA_PATTERNS])];
  return patterns.some((x) => fileMatches(p, x)) || /(^|\/)docker-compose[^/]*$/.test(p);
};

/** Dependency names from a manifest's text. */
export function parseDeps(file: string, text: string): string[] {
  const base = file.split("/").pop()!;
  try {
    if (base === "package.json") {
      const j = JSON.parse(text);
      return [...Object.keys(j.dependencies ?? {}), ...Object.keys(j.devDependencies ?? {})];
    }
  } catch {
    return [];
  }
  if (base === "requirements.txt") {
    return text.split("\n").map((l) => l.replace(/#.*/, "").trim()).filter((l) => l && !l.startsWith("-"))
      .map((l) => l.split(/[<>=~!;\[\s]/)[0].toLowerCase()).filter((n) => /^[a-z0-9_.-]+$/.test(n));
  }
  if (base === "pyproject.toml") {
    const pep621 = [...(/\bdependencies\s*=\s*\[([\s\S]*?)\]/.exec(text)?.[1] ?? "").matchAll(/["']([A-Za-z0-9_.-]+)/g)].map((m) => m[1]);
    const poetry = [...(/\[tool\.poetry\.(?:dev-)?dependencies\]([\s\S]*?)(?:\n\[|$)/.exec(text)?.[1] ?? "").matchAll(/^\s*([A-Za-z0-9_.-]+)\s*=/gm)]
      .map((m) => m[1]).filter((n) => n !== "python");
    return [...pep621, ...poetry].map((n) => n.toLowerCase());
  }
  if (base === "pom.xml") return [...text.matchAll(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/g)].map((m) => m[1]);
  if (base === "build.gradle" || base === "build.gradle.kts") {
    return [...text.matchAll(/["']([\w.-]+):([\w.-]+)(?::[^"']*)?["']/g)].map((m) => m[2]);
  }
  return [];
}
const DEP_FILES = ["package.json", "requirements.txt", "pyproject.toml", "pom.xml", "build.gradle", "build.gradle.kts"];

const DAY = 86_400_000;
export function coherenceOf(dates: string[], languageBytes: number): RepoCoherence {
  const days = new Set(dates.map((d) => d.slice(0, 10)));
  const times = dates.map((d) => Date.parse(d)).sort((a, b) => a - b);
  const spanDays = times.length ? Math.round((times[times.length - 1] - times[0]) / DAY) : 0;
  const commitCount = dates.length;
  // More commits spread over more days = higher.
  const coherenceScore = Math.round((0.5 * Math.min(1, commitCount / 20) + 0.5 * Math.min(1, days.size / 10)) * 100) / 100;
  return { commitCount, distinctDays: days.size, spanDays, singleDumpRisk: commitCount <= 2 && languageBytes >= 20_000, coherenceScore };
}

export async function fetchGithub(handle: string): Promise<GithubResult & { source: "live" | "fixture" }> {
  return withFixture("github", handle, () => fetchGithubLive(handle));
}

type Gh = <T>(p: string, fresh: boolean, opts?: { ttlHours?: number; pick?: (body: unknown) => T }) => Promise<{ status: number; body: T } | null>;

/** Server-token GitHub client; `low` flips once the rate limit nears the floor (callers return partial results). */
function client() {
  const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const state = { low: false, warnings: [] as string[] };
  const gh: Gh = async <T>(p: string, fresh: boolean, opts: { ttlHours?: number; pick?: (body: unknown) => T } = {}) => {
    if (state.low) return null;
    const r = await fetchJSON<T>(`${API}${p}`, { headers, ttlHours: opts.ttlHours ?? TTL, fresh }, opts.pick);
    const remaining = Number(r.headers?.get("x-ratelimit-remaining"));
    if (Number.isFinite(remaining) && remaining < RATE_FLOOR) {
      state.low = true;
      state.warnings.push(`GitHub rate limit low (${remaining} left): returning partial results`);
    }
    return r;
  };
  return { gh, state };
}

type ApiCommit = { sha: string; parents: unknown[]; commit: { author: { date: string } | null } };
type Activity = { timestamp: string; activity_type: string; actor: { login: string } | null };
const same = (a: string | null | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/** The student's pushes and how far back GitHub's log goes. Fail-soft: no log means "couldn't check", never a failed sync. */
async function pushLog(base: string, handle: string, gh: Gh, fresh: boolean) {
  const r = await gh<Activity[]>(`${base}/activity?per_page=100`, fresh).catch(() => null);
  const log = r?.status === 200 && Array.isArray(r.body) ? r.body : [];
  return { pushes: log.filter((a) => same(a.actor?.login, handle) && a.activity_type !== "branch_deletion").map((a) => a.timestamp),
    onlyMe: log.length > 0 && log.every((a) => same(a.actor?.login, handle)), logStart: log.map((a) => a.timestamp).sort()[0] ?? null };
}

/**
 * Has anyone else (bots aside) committed? Commits from an email not linked to any GitHub account could be a teammate's or the student's
 * own; they're the student's when nobody else has ever pushed.
 */
async function isTeam(base: string, handle: string, gh: Gh, fresh: boolean) {
  const r = await gh<{ login?: string; type: string }[]>(`${base}/contributors?anon=1&per_page=100`, fresh);
  const others = (r?.status === 200 && Array.isArray(r.body) ? r.body : []).filter((c) => c.type !== "Bot" && !same(c.login, handle));
  return { others: others.length > 0, linked: others.some((c) => c.login) };
}

/** Files the student's own commits changed (merges skipped). */
async function changedFiles(base: string, commits: ApiCommit[], gh: Gh): Promise<ChangedFile[]> {
  const own = commits.filter((c) => c.parents.length < 2);
  const step = Math.max(1, own.length / MAX_COMMITS_READ);
  const sample = Array.from({ length: Math.min(own.length, MAX_COMMITS_READ) }, (_, i) => own[Math.floor(i * step)]);
  const out: ChangedFile[] = [];
  for (let i = 0; i < sample.length; i += 8) {
    const got = await Promise.all(sample.slice(i, i + 8).map((c) => gh<ChangedFile[]>(`${base}/commits/${c.sha}`, false, { ttlHours: COMMIT_TTL,
      pick: (b) => ((b as { files?: ChangedFile[] }).files ?? []).map((f) => ({ filename: f.filename, additions: f.additions })) })));
    for (const r of got) if (r?.status === 200 && Array.isArray(r.body)) out.push(...r.body);
  }
  return out;
}

/** Languages, interesting files, dependency names and the handle's own commit history for one repo. */
async function repoDetail(r: ApiRepo, handle: string, gh: Gh, state: { low: boolean }, fresh: boolean): Promise<GithubRepo> {
  const base = `/repos/${r.full_name}`;
  const [langRes, tree, listed, { pushes, onlyMe, logStart }, { others, linked }] = await Promise.all([
    gh<Record<string, number>>(`${base}/languages`, fresh),
    gh<{ tree?: { path: string; type: string }[] }>(`${base}/git/trees/${encodeURIComponent(r.default_branch)}?recursive=1`, fresh),
    gh<ApiCommit[]>(`${base}/commits?author=${encodeURIComponent(handle)}&per_page=100`, fresh),
    pushLog(base, handle, gh, fresh),
    isTeam(base, handle, gh, fresh),
  ]);
  const langs = langRes?.body ?? {};
  const paths = (tree?.status === 200 ? tree.body.tree ?? [] : []).filter((t) => t.type === "blob" || t.type === "tree").map((t) => t.path);
  const files = paths.filter(interesting);

  const manifests = (await Promise.all(DEP_FILES.map(async (name): Promise<Manifest[]> => {
    const file = paths.filter((p) => p.split("/").pop() === name).sort((a, b) => a.split("/").length - b.split("/").length)[0];
    if (!file || state.low) return [];
    const raw = await fetchText(`https://raw.githubusercontent.com/${r.full_name}/${encodeURIComponent(r.default_branch)}/${file}`, { ttlHours: TTL, fresh });
    return raw.status === 200 && typeof raw.body === "string" ? [{ path: file, deps: parseDeps(file, raw.body) }] : [];
  }))).flat();

  const commits = listed?.status === 200 && Array.isArray(listed.body) ? listed.body : [];
  const team = linked || (others && !onlyMe);
  const all = { languages: langs, files, deps: [...new Set(manifests.flatMap((m) => m.deps))] };
  const mine = team ? myWork(await changedFiles(base, commits, gh), { languages: langs, files, manifests }) : all;
  const dates = commits
    .map((c) => c.commit.author?.date).filter((d): d is string => !!d).sort();
  const coherence = coherenceOf(dates, Object.values(mine.languages).reduce((a, b) => a + b, 0));
  return {
    name: r.name, url: r.html_url, description: r.description, pushedAt: r.pushed_at, createdAt: r.created_at, sizeKb: r.size, stars: r.stargazers_count,
    languages: mine.languages, files: mine.files.slice(0, 200), deps: mine.deps,
    commits: { count: dates.length, first: dates[0] ?? null, last: dates[dates.length - 1] ?? null, distinctDays: coherence.distinctDays, spanDays: coherence.spanDays },
    coherence, dates: checkDates({ commits: dates, pushes, logStart, createdAt: r.created_at }), team,
  };
}

/** The evidence row for a repo. Dated by its newest commit, but never later than GitHub's last push. */
export const repoEvidence = (repo: GithubRepo, ownerVerified: boolean, fetchedFrom: string) => ({
  type: "repo", title: repo.name, url: repo.url,
  observed_at: repo.commits.last && repo.commits.last < repo.pushedAt ? repo.commits.last : repo.pushedAt,
  meta: { languages: repo.languages, files: repo.files, deps: repo.deps, commits: repo.commits, coherence: repo.coherence, dates: repo.dates, team: repo.team,
    owner_verified: ownerVerified, description: repo.description, stars: repo.stars, pushedAt: repo.pushedAt, sizeKb: repo.sizeKb, fetchedFrom },
});

async function fetchGithubLive(handle: string): Promise<GithubResult> {
  const { gh, state } = client();
  const list = await gh<ApiRepo[]>(`/users/${encodeURIComponent(handle)}/repos?per_page=30&sort=pushed&type=owner`, true);
  if (!list || list.status === 404) throw new ConnectorError(404, `GitHub user ${handle} not found`);
  if (list.status !== 200 || !Array.isArray(list.body)) throw new ConnectorError(list.status, `GitHub repos: HTTP ${list.status}`);
  const own = list.body.filter((r) => !r.fork).sort((a, b) => b.pushed_at.localeCompare(a.pushed_at));

  const repos: GithubRepo[] = [];
  const wanted = own.slice(0, DETAIL_REPOS);
  for (let i = 0; i < wanted.length; i += REPOS_AT_ONCE) {
    const batch = await Promise.all(wanted.slice(i, i + REPOS_AT_ONCE).map((r) =>
      // Cached details are at most TTL old, so they can only be out of date for a repo pushed within the TTL.
      repoDetail(r, handle, gh, state, Date.now() - Date.parse(r.pushed_at) < TTL * 3600_000)));
    if (state.low) break; // maybe half-read: keep what the last full sync said about these
    repos.push(...batch);
  }
  return { handle, profileUrl: `https://github.com/${handle}`, repos, skippedForks: list.body.length - own.length, warnings: state.warnings };
}

/**
 * One repo, fresh (bypasses http_cache reads): learning-path project checks. Outside production a recorded
 * fixture at data/fixtures/github-repo/<owner>__<repo>.json wins, so tests are deterministic.
 * ponytail: fixture-first only for repos someone deliberately recorded; production always goes live.
 */
export async function fetchRepo(owner: string, name: string): Promise<GithubRepo & { fork: boolean; source: "live" | "fixture" }> {
  if (process.env.NODE_ENV !== "production") {
    const file = path.join(process.cwd(), "data", "fixtures", "github-repo", `${owner.toLowerCase()}__${name.toLowerCase()}.json`);
    const json = await readFile(file, "utf8").catch(() => null);
    if (json) return { fork: false, ...(JSON.parse(json) as GithubRepo), source: "fixture" };
  }
  const { gh, state } = client();
  const r = await gh<ApiRepo>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, true);
  if (!r || r.status === 404) throw new ConnectorError(404, `GitHub repo ${owner}/${name} not found (is it public?)`);
  if (r.status !== 200) throw new ConnectorError(r.status, `GitHub repo: HTTP ${r.status}`);
  return { ...(await repoDetail(r.body, owner, gh, state, true)), fork: r.body.fork, source: "live" };
}
