// Code runner. Judge0 when JUDGE0_URL/KEY are set; on Vercel, Vercel Sandbox (an isolated VM per run, no key needed);
// outside production, this machine. The last two run the same script (HARNESS). Production with none of them → 503.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError } from "@/lib/api";
import { codeRunner, env } from "@/lib/env";

export type Language = "python3" | "c" | "cpp" | "java" | "javascript";
export type TestCase = { stdin: string; stdout: string };
export type TestResult = { passed: boolean; stdout: string; stderr: string; time: number | null; status: string };
export type RunResult = { runner: "judge0" | "vercel-sandbox" | "local-dev"; results: TestResult[] };

const TIMEOUT_MS = 5000;
const JUDGE0_LANG: Record<Language, number> = { python3: 71, c: 50, cpp: 54, java: 62, javascript: 63 };

/** Output equality ignoring trailing whitespace per line and surrounding blank lines. */
export const sameOutput = (a: string, b: string) => {
  const norm = (s: string) => s.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();
  return norm(a) === norm(b);
};

export async function runCode(p: { language: Language; source: string; tests: TestCase[] }): Promise<RunResult> {
  if (codeRunner === "none") throw new AppError(503, "code runner not configured");
  if (codeRunner === "judge0") return { runner: codeRunner, results: await runJudge0(p) };
  const raw = await (codeRunner === "vercel-sandbox" ? runSandbox(p) : runLocal(p));
  return { runner: codeRunner, results: readHarness(raw, p.tests) };
}

// ── Judge0 ────────────────────────────────────────────────────────────
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const unb64 = (s: string | null) => (s ? Buffer.from(s, "base64").toString("utf8") : "");

async function judge0(path: string, init?: RequestInit) {
  const url = env.JUDGE0_URL!.replace(/\/$/, "") + path;
  // RapidAPI-hosted Judge0 uses RapidAPI headers; self-hosted uses X-Auth-Token.
  const auth: Record<string, string> = url.includes("rapidapi.com")
    ? { "X-RapidAPI-Key": env.JUDGE0_KEY!, "X-RapidAPI-Host": new URL(url).host }
    : { "X-Auth-Token": env.JUDGE0_KEY! };
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...auth, ...init?.headers }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new AppError(502, `Judge0 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

type J0 = { token: string; status: { id: number; description: string }; stdout: string | null; stderr: string | null; compile_output: string | null; time: string | null };

async function runJudge0({ language, source, tests }: { language: Language; source: string; tests: TestCase[] }): Promise<TestResult[]> {
  const created = (await judge0("/submissions/batch?base64_encoded=true", { method: "POST", body: JSON.stringify({
    submissions: tests.map((t) => ({ language_id: JUDGE0_LANG[language], source_code: b64(source), stdin: b64(t.stdin), cpu_time_limit: TIMEOUT_MS / 1000 })),
  }) })) as { token: string }[];
  const tokens = created.map((c) => c.token).join(",");
  for (let i = 0, wait = 500; i < 12; i++, wait = Math.min(wait * 1.6, 4000)) {
    await new Promise((r) => setTimeout(r, wait));
    const { submissions } = (await judge0(`/submissions/batch?tokens=${tokens}&base64_encoded=true&fields=token,status,stdout,stderr,compile_output,time`)) as { submissions: J0[] };
    if (submissions.every((s) => s.status.id > 2)) { // 1 queued, 2 processing
      return submissions.map((s, k) => {
        const stdout = unb64(s.stdout);
        return { passed: s.status.id === 3 && sameOutput(stdout, tests[k].stdout), stdout, stderr: unb64(s.stderr) || unb64(s.compile_output),
          time: s.time ? Number(s.time) : null, status: s.status.description };
      });
    }
  }
  throw new AppError(504, "Judge0 did not finish in time");
}

// ── Harness: Vercel Sandbox and local dev ─────────────────────────────
const FILE: Record<Language, string> = { python3: "main.py", javascript: "main.js", c: "main.c", cpp: "main.cpp", java: "Main.java" };

/** Compiles once, runs every input, prints one JSON line. Expected outputs never enter the machine that runs student code. */
const HARNESS = `
import json, os, re, resource, signal, subprocess, sys, time
lang, limit = sys.argv[1], float(sys.argv[2])
inputs = json.load(open("inputs.json"))
CAP = 64000
def run(cmd, stdin, secs):
    t = time.time()
    with open("out.txt", "wb") as o, open("err.txt", "wb") as e:
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=o, stderr=e, start_new_session=True,
            preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (8000000, 8000000)))
        late = False
        try: p.communicate(stdin.encode(), timeout=secs)
        except subprocess.TimeoutExpired: late = True
        try: os.killpg(p.pid, signal.SIGKILL)
        except OSError: pass
        p.wait()
    read = lambda f: open(f, "rb").read(CAP).decode("utf8", "replace")
    return {"code": p.returncode, "late": late, "stdout": read("out.txt"), "stderr": read("err.txt"), "time": round(time.time() - t, 3)}
build = None
if lang == "c": build, cmd = ["gcc", "-O2", "-std=gnu17", "-o", "main", "main.c", "-lm"], ["./main"]
elif lang == "cpp": build, cmd = ["g++", "-O2", "-std=c++17", "-o", "main", "main.cpp"], ["./main"]
elif lang == "java":
    m = re.search(r"public\\s+(?:final\\s+)?class\\s+(\\w+)", open("Main.java").read())
    name = m.group(1) if m else "Main"
    if name != "Main": os.rename("Main.java", name + ".java")
    build, cmd = ["javac", "-encoding", "UTF-8", name + ".java"], ["java", "-Xmx512m", "-cp", ".", name]
elif lang == "python3": cmd = ["python3", "main.py"]
else: cmd = ["node", "main.js"]
r = run(build, "", 30) if build else None
if r and (r["late"] or r["code"] != 0): print(json.dumps({"compile": r["stderr"] or "Compilation timed out"}))
else: print(json.dumps({"runs": [run(cmd, i, limit) for i in inputs]}))
`;
type HarnessRun = { code: number; late: boolean; stdout: string; stderr: string; time: number };

const harnessFiles = (p: { language: Language; source: string; tests: TestCase[] }) => [
  { path: "harness.py", content: HARNESS },
  { path: "inputs.json", content: JSON.stringify(p.tests.map((t) => t.stdin)) },
  { path: FILE[p.language], content: p.source },
];
const harnessArgs = (language: Language) => ["harness.py", language, String(TIMEOUT_MS / 1000)];

export function readHarness(raw: string, tests: TestCase[]): TestResult[] {
  let out: { compile?: string; runs?: HarnessRun[] };
  try {
    out = JSON.parse(raw);
  } catch {
    throw new AppError(502, "The code runner stopped before finishing. Please run it again.");
  }
  if (out.compile !== undefined) return tests.map(() => ({ passed: false, stdout: "", stderr: out.compile!, time: null, status: "Compilation Error" }));
  return tests.map((t, i) => {
    const r = out.runs![i];
    const status = r.late ? "Time Limit Exceeded" : r.code !== 0 ? "Runtime Error" : sameOutput(r.stdout, t.stdout) ? "Accepted" : "Wrong Answer";
    return { passed: status === "Accepted", stdout: r.stdout, stderr: r.stderr, time: r.time, status };
  });
}

// The default image has Python and Node. C, C++ and Java run on copies of a sandbox prepared once with their compilers (g++ brings gcc)
// (the first such run takes about a minute; it is prepared again if nobody used it for 30 days).
const TOOLCHAIN = "placify-toolchain-v1";
const REGION = "hnd1"; // next to the functions (vercel.json); a copy has to run where its original lives

async function runSandbox(p: { language: Language; source: string; tests: TestCase[] }): Promise<string> {
  const { Sandbox } = await import("@vercel/sandbox");
  const opts = { region: REGION, resources: { vcpus: 1 }, timeout: 120_000, persistent: false, networkPolicy: "deny-all" } as const;
  const prepare = async () => {
    const box = await Sandbox.getOrCreate({ name: TOOLCHAIN, region: REGION, resources: { vcpus: 2 }, timeout: 280_000, persistent: true, onCreate: async (b) => {
      const r = await b.runCommand({ cmd: "bash", args: ["-c", "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends g++ default-jdk-headless"], sudo: true });
      if (r.exitCode !== 0) {
        const why = (await r.stderr()).slice(-300);
        await b.delete(); // never leave a half-prepared one behind
        throw new Error(`toolchain: ${why}`);
      }
    } });
    await box.stop(); // saves its disk, which is what the copies start from
  };
  const copy = () => Sandbox.fork({ sourceSandbox: TOOLCHAIN, ...opts });
  let box: Awaited<ReturnType<typeof copy>> | null = null;
  try {
    box = p.language === "c" || p.language === "cpp" || p.language === "java" ? await copy().catch(async () => { await prepare(); return copy(); }) : await Sandbox.create(opts);
    await box.writeFiles(harnessFiles(p));
    const r = await box.runCommand({ cmd: "python3", args: harnessArgs(p.language), timeoutMs: 100_000 });
    return await r.stdout();
  } catch (e) {
    console.error("[code-runner] sandbox failed", e);
    throw new AppError(503, "The code runner is busy. Your code is saved: wait a few seconds and try again.");
  } finally {
    await box?.delete().catch(() => {});
  }
}

// ponytail: no isolation (dev only, codeRunner is never "local-dev" in production).
async function runLocal(p: { language: Language; source: string; tests: TestCase[] }): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "placify-run-"));
  try {
    await Promise.all(harnessFiles(p).map((f) => writeFile(join(dir, f.path), f.content)));
    return await new Promise((resolve, reject) => {
      const child = spawn("python3", harnessArgs(p.language), { cwd: dir, env: { PATH: process.env.PATH ?? "", NODE_ENV: process.env.NODE_ENV } });
      let out = "";
      child.stdout.on("data", (c: Buffer) => (out += c.toString()));
      child.on("error", reject);
      child.on("close", () => resolve(out));
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
