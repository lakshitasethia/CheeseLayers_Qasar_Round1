import { describe, expect, it } from "vitest";
import { buildTasks, checkBrief, currentPath, rankSkills, toGraph } from "@/lib/engines/learning-path";
import { requirementFromRole } from "@/lib/engines/matching";

const backend = requirementFromRole("backend");
let n = 0;
/** Every backend skill verified except the overrides (a realistic profile, so the 8-node cap doesn't hide anything). */
const profile = (over: Record<string, "claimed" | "verified" | "expired" | null>) =>
  backend.skills.filter((s) => over[s.slug] !== null).map((s) => ({ slug: s.slug, state: over[s.slug] ?? ("verified" as const) }));
const id = () => `t${++n}`;

describe("learning path", () => {
  it("ranks missing > unproven, adds the weak-topic bonus, caps at 8, skips verified", () => {
    const nodes = rankSkills({ role: backend, weakTopics: ["docker"], trends: new Map(),
      skills: [...profile({ docker: "claimed", "rest-apis": "claimed", dbms: null }), { slug: "nope", state: "claimed" as const }] });
    const slugs = nodes.map((x) => x.slug);
    expect(nodes.length).toBeLessThanOrEqual(8);
    expect(slugs).not.toContain("sql");
    expect(slugs).toContain("docker");
    const by = new Map(nodes.map((x) => [x.slug, x]));
    expect(by.get("rest-apis")!.priority).toBe(0.7); // weight 1 × unproven 0.7
    expect(by.get("docker")!.priority).toBe(0.5); // weight 0.5 × (unproven 0.7 + weak 0.3)
    expect(by.get("dbms")!.priority).toBe(0.8); // weight 0.8 × missing 1.0
    expect(by.get("docker")!.reasons).toContain("weak in your last mock");
  });

  it("verified-but-weak skills get only the weak bonus; market boost multiplies", () => {
    const rising = new Map([["docker", [10, 12, 14, 16, 18, 20].map((v, i) => ({ month: `2026-0${i + 1}-01`, demand_pct: v }))]]);
    const nodes = rankSkills({ role: backend, weakTopics: ["docker"], trends: rising, skills: profile({}) });
    const d = nodes.find((x) => x.slug === "docker");
    expect(d?.gap).toBe("weak");
    expect(d!.priority).toBeCloseTo(0.5 * 0.3 * 1.5, 3); // boost clamped at 0.5
  });

  it("puts prerequisites first even when they rank lower", () => {
    const devops = requirementFromRole("devops-cloud");
    const nodes = rankSkills({ role: devops, weakTopics: [], trends: new Map(), skills: [] });
    const slugs = nodes.map((x) => x.slug);
    if (slugs.includes("docker") && slugs.includes("kubernetes")) expect(slugs.indexOf("docker")).toBeLessThan(slugs.indexOf("kubernetes"));
    if (slugs.includes("linux") && slugs.includes("docker")) expect(slugs.indexOf("linux")).toBeLessThan(slugs.indexOf("docker"));
  });

  it("builds study + project (from the brief) or quiz tasks, ending with a mock retake, and a graph over them", () => {
    const nodes = rankSkills({ role: backend, weakTopics: ["docker"], trends: new Map(), skills: profile({ docker: "claimed", sql: "claimed", python: null }) });
    const tasks = buildTasks(nodes, id);
    const docker = tasks.filter((t) => t.skill === "docker");
    expect(docker.map((t) => t.kind)).toContain("study");
    expect(docker.find((t) => t.kind === "project")?.brief?.detect.files).toEqual(["Dockerfile"]);
    expect(docker[docker.length - 1].kind).toBe("quiz"); // the project builds evidence; the quiz verifies
    expect(tasks[tasks.length - 1].kind).toBe("retest");
    const g = toGraph(nodes, tasks);
    expect(g.nodes.filter((x) => x.type === "skill").length).toBe(nodes.length);
    expect(g.nodes.filter((x) => x.type !== "skill").length).toBe(tasks.length);
    expect(g.edges.every((e) => g.nodes.some((x) => x.id === e.source) && g.nodes.some((x) => x.id === e.target))).toBe(true);
  });

  it("the current path is the target role's, even when another role's is newer", () => {
    const paths = [{ role: "backend", created_at: "2026-01-01" }, { role: "sde", created_at: "2026-02-01" }];
    expect(currentPath(paths, "backend")?.role).toBe("backend");
    expect(currentPath(paths, "devops-cloud")?.role).toBe("sde");
    expect(currentPath([], "sde")).toBeUndefined();
  });

  it("checks a repo against a brief and says what's missing", () => {
    expect(checkBrief({ files: ["Dockerfile"] }, { files: ["api/Dockerfile"], deps: [], languages: {} }).ok).toBe(true);
    expect(checkBrief({ files: ["Dockerfile"] }, { files: ["package.json"], deps: [], languages: {} })).toEqual({ ok: false, missing: ["No Dockerfile found"] });
    expect(checkBrief({ files: [".sql"] }, { files: ["db/schema.sql"], deps: [], languages: {} }).ok).toBe(true);
    expect(checkBrief({ files: [".sql"] }, { files: ["a.py"], deps: [], languages: {} }).missing).toEqual(["No .sql files found"]);
    expect(checkBrief({ packages: ["express"] }, { files: [], deps: ["Express"], languages: {} }).ok).toBe(true);
    expect(checkBrief({ languages: ["Python"] }, { files: [], deps: [], languages: { Python: 10 } }).ok).toBe(true);
  });
});
