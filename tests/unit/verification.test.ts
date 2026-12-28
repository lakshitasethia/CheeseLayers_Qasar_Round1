import { describe, expect, it } from "vitest";
import { computeSkills, type EvidenceInput, type ExistingSkill } from "@/lib/engines/verification";
import { getStaticData } from "@/lib/static-data";

const { skills } = getStaticData();
const NOW = new Date("2026-12-01T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
let n = 0;
const ev = (type: string, meta: Record<string, unknown>, observedDaysAgo = 10, title = `${type} ${++n}`): EvidenceInput =>
  ({ id: `ev-${++n}`, type, title, url: `https://example.com/${n}`, observed_at: daysAgo(observedDaysAgo), created_at: daysAgo(1), status: "accepted", meta });
const repo = (languages: Record<string, number>, commitCount: number, distinctDays: number, extra: Record<string, unknown> = {}) =>
  ev("repo", { owner_verified: true, languages, files: [], deps: [], coherence: { commitCount, distinctDays, spanDays: distinctDays,
    singleDumpRisk: commitCount <= 2, coherenceScore: Math.min(1, commitCount / 20) * 0.5 + Math.min(1, distinctDays / 10) * 0.5 }, ...extra });
const run = (evidence: EvidenceInput[], existing: ExistingSkill[] = []) => computeSkills({ evidence, existing, skills, now: NOW });
const get = (rows: ReturnType<typeof run>, slug: string) => rows.find((r) => r.slug === slug);
const claimed = (slug: string, origin = "resume"): ExistingSkill => ({ slug, state: "claimed", confidence: 0.2, evidence_ids: [], origin, verified_at: null });

const quiz = (skill: string, score = 80, ago = 10) => ev("quiz", { skill, score }, ago);
const day = 86_400_000;

describe("only a quiz verifies", () => {
  it("strong evidence of every other kind leaves a skill claimed, and says to take the quiz", () => {
    const rows = run([repo({ Python: 40_000 }, 30, 12), ev("leetcode", { owner_verified: true, totalSolved: 120, byTag: { "dynamic-programming": 45 } }),
      ev("codeforces", { owner_verified: true, rating: 1350, acceptedByTag: { dp: 12 } }), ev("mentor", { skills: ["sql"], mentor: "Prof. Rao" }),
      ev("badge", { name_match: 0.95 }, 10, "AWS Certified Cloud Practitioner"), ev("mock", { skillScores: { "aptitude-quant": 95 } })]);
    for (const slug of ["python", "dynamic-programming", "data-structures", "algorithms", "sql", "aws", "aptitude-quant"]) {
      expect(get(rows, slug), slug).toMatchObject({ state: "claimed", verified_at: null, expires_at: null });
      expect(get(rows, slug)!.confidence).toBeLessThanOrEqual(0.5);
    }
    expect(get(rows, "python")!.explanation.summary).toMatch(/backed by GitHub\. Pass the Python quiz/);
  });

  it("a passed quiz verifies for 12 months from the quiz, not from the evidence", () => {
    const py = get(run([repo({ Python: 40_000 }, 10, 5), quiz("python", 85, 100)]), "python")!;
    expect(py).toMatchObject({ state: "verified", confidence: 0.65 });
    expect(py.expires_at).toBe(new Date(Date.parse(daysAgo(100)) + 365 * day).toISOString());
    expect(py.explanation.summary).toMatch(/verified by quiz, backed by GitHub/);
  });

  it("a quiz alone verifies; a failed one doesn't", () => {
    expect(get(run([quiz("python")]), "python")).toMatchObject({ state: "verified", confidence: 0.6 });
    expect(get(run([quiz("python", 60)]), "python")!.state).toBe("claimed");
  });

  it("an old quiz pass expires even when the work is recent; passing again re-verifies", () => {
    const old = [repo({ Python: 40_000 }, 10, 5), quiz("python", 90, 400)];
    expect(get(run(old), "python")!.state).toBe("expired");
    expect(get(run(old), "python")!.explanation.summary).toMatch(/pass the quiz again/);
    expect(get(run([...old, quiz("python", 75, 1)]), "python")!.state).toBe("verified");
  });

  it("work older than 12 months comes in expired, and the quiz verifies it", () => {
    const old = { ...repo({ Python: 40_000 }, 10, 5), observed_at: daysAgo(425) };
    const py = get(run([old]), "python")!;
    expect(py.state).toBe("expired");
    expect(py.explanation.summary).toMatch(/older than 12 months.*pass the quiz/);
    expect(get(run([old, quiz("python")]), "python")!.state).toBe("verified");
  });

  it("a quiz pass close to a year old is flagged as expiring soon", () => {
    expect(get(run([quiz("python", 80, 350)]), "python")).toMatchObject({ state: "verified", expiring_soon: true });
  });
});

describe("what backs a claim", () => {
  it("single-dump repo → integrity note", () => {
    const py = get(run([repo({ Python: 60_000 }, 1, 1)]), "python")!;
    expect(py).toMatchObject({ state: "claimed", confidence: 0.4 });
    expect(py.explanation.integrityNotes[0]).toMatch(/walkthrough or live modification task/);
  });

  it("commit dates that don't match push times → note, and the repo stops backing the claim", () => {
    const py = get(run([repo({ Python: 60_000 }, 20, 10, { dates: { status: "mismatch", pushDays: 1 } })]), "python")!;
    expect(py).toMatchObject({ state: "claimed", confidence: 0.4 });
    expect(py.explanation.integrityNotes[0]).toMatch(/don't match GitHub's push times/);
    expect(py.explanation.summary).not.toMatch(/backed by/);
  });

  it("no push record is said plainly and isn't held against the student; push days cap commit days", () => {
    const un = get(run([repo({ Python: 60_000 }, 20, 10, { dates: { status: "unconfirmed", pushDays: 0 } })]), "python")!;
    expect(un.explanation.summary).toMatch(/backed by GitHub/);
    expect(un.explanation.reasons[0]).toMatch(/no push record/);
    expect(un.explanation.integrityNotes).toEqual([]);
    expect(get(run([repo({ Python: 60_000 }, 20, 10, { dates: { status: "ok", pushDays: 4 } })]), "python")!.explanation.reasons[0]).toMatch(/over 4 days/);
  });

  it("unverified owners, low name matches, resumes and pending uploads don't back anything", () => {
    const rows = run([repo({ Python: 40_000 }, 10, 5, { owner_verified: false }), ev("cert", { name_match: 0.4, valid: true }, 10, "Docker Essentials"),
      ev("leetcode", { owner_verified: false, totalSolved: 300, byTag: { "dynamic-programming": 80 } }), { ...ev("mentor", { skills: ["sql"] }), status: "pending_attestation" },
      ev("resume", { skills: ["Java"], skillSlugs: ["java"] })], [claimed("java")]);
    expect(get(rows, "python")!.explanation.summary).toMatch(/only weak evidence/);
    expect(get(rows, "docker")!.explanation.summary).toMatch(/only weak evidence/);
    expect(get(rows, "java")).toMatchObject({ state: "claimed", confidence: 0.2 });
    expect(get(rows, "dynamic-programming")).toBeUndefined();
    expect(get(rows, "sql")).toBeUndefined();
  });

  it("extra repos raise a verified skill's confidence, capped at 0.95 with the quiz", () => {
    const r = () => repo({ Python: 40_000 }, 30, 12);
    expect(get(run([r(), r(), r(), quiz("python")]), "python")!.confidence).toBe(0.95);
  });
});
