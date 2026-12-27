"use client";
// Learning path as a roadmap: skills run down a spine in the order to tackle them (prerequisites first).
// Each skill's preparation tasks (study, practice) branch left under "Get ready"; the task that verifies it
// (project or quiz) branches right under "Prove it". The path ends with a mock-drive retake. Clicking any
// node opens a side panel with its details and actions.
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { api, errorText, useApi } from "@/components/api-client";
import { Check, Close, External } from "@/components/icons";
import { roleName } from "@/components/student/labels";
import { Loader, Notice, PageHeader, ui, useDialog } from "@/components/student/ui";
import s from "./learning-path.module.css";

type Kind = "study" | "practice" | "project" | "quiz" | "retest";
type Task = { id: string; kind: Kind; title: string; resource_url: string | null; status: string; order_index: number };
type Brief = { title: string; brief: string; acceptance: string };
type GraphNode = { id: string; type: "skill" | "task" | "milestone"; position: { x: number; y: number }; data: Record<string, unknown> };
type PathView = {
  path: { id: string; role: string; status: string; created_at: string };
  graph: { nodes: GraphNode[]; edges: { id: string; source: string; target: string }[] };
  tasks: Task[];
  progress: { done: number; total: number; pct: number };
};
type StepTask = { task: Task; brief?: Brief };
type Step = { slug: string; name: string; gap: string; reasons: string[]; status: string; prep: StepTask[]; proof: StepTask[] };
type Selected = { type: "skill"; slug: string } | { type: "task"; id: string } | null;

const GAP: Record<string, string> = {
  missing: "Not on your profile",
  unproven: "Claimed, not proven",
  expiring: "Proof expiring soon",
  weak: "Weak in your last mock",
};
const STATUS: Record<string, string> = { verified: "Verified", done: "Tasks done", in_progress: "In progress", todo: "To do" };
const KIND: Record<Kind, string> = { study: "Study", practice: "Practice", project: "Project", quiz: "Quiz", retest: "Mock drive" };

/** Skills in path order, each with its tasks split into preparation and proof. */
function toSteps(v: PathView): Step[] {
  const byId = new Map(v.tasks.map((t) => [t.id, t]));
  const nodes = new Map(v.graph.nodes.map((n) => [n.id, n]));
  return v.graph.nodes
    .filter((n) => n.type === "skill")
    .sort((a, b) => a.position.y - b.position.y)
    .map((n) => {
      const tasks = v.graph.edges
        .filter((e) => e.source === n.id)
        .map((e) => nodes.get(e.target))
        .filter((t): t is GraphNode => !!t && t.type === "task")
        .map((t) => ({ task: byId.get(String(t.data.taskId))!, brief: t.data.brief as Brief | undefined }))
        .filter((t) => !!t.task)
        .sort((a, b) => a.task.order_index - b.task.order_index);
      return {
        slug: String(n.data.slug),
        name: String(n.data.label),
        gap: String(n.data.gap),
        reasons: (n.data.reasons as string[] | undefined) ?? [],
        status: String(n.data.status ?? "todo"),
        prep: tasks.filter((t) => t.task.kind === "study" || t.task.kind === "practice"),
        proof: tasks.filter((t) => t.task.kind === "project" || t.task.kind === "quiz"),
      };
    });
}

/** What a task node shows: the resource or brief name, not the "Study X:" prefix the backend adds. */
const shortTitle = ({ task, brief }: StepTask) =>
  task.kind === "project" && brief ? brief.title : task.title.replace(/^(Study|Practise) [^:]+: /, "").replace(/^Project: /, "");

export default function LearningPathView() {
  const q = useApi<PathView>("/api/students/me/path");
  const [confirming, setConfirming] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildError, setRebuildError] = useState<string | null>(null);

  async function rebuild() {
    setRebuilding(true);
    setRebuildError(null);
    try {
      q.setData(await api<PathView>("/api/students/me/path/regenerate", { method: "POST" }));
      setConfirming(false);
    } catch (e) {
      setRebuildError(errorText(e));
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Learning path"
        lede="Work down the path from the top. Get ready with the tasks on the left; the task on the right is what verifies the skill. Click any box for details."
        actions={
          q.data &&
          (confirming ? (
            <div className={s.confirm}>
              <span>Rebuild from your current gaps? Finished tasks stay done.</span>
              <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={rebuild} disabled={rebuilding}>
                {rebuilding ? "Rebuilding…" : "Rebuild"}
              </button>
              <button
                type="button"
                className={`${ui.btn} ${ui.ghost} ${ui.small}`}
                onClick={() => setConfirming(false)}
                disabled={rebuilding}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => setConfirming(true)}>
              Rebuild path
            </button>
          ))
        }
      />
      {rebuildError && <Notice kind="alert">{rebuildError}</Notice>}

      <Loader q={q} label="Building your path…">
        {(v) => <Roadmap key={v.path.id} view={v} onChange={q.reload} />}
      </Loader>
    </>
  );
}

/* ---------------- the chart ---------------- */

type Edge = { from: string; to: string; kind: "spine" | "left" | "right"; done: boolean };
type Drawn = { d: string; kind: Edge["kind"]; done: boolean };

function Roadmap({ view, onChange }: { view: PathView; onChange: () => void }) {
  const steps = toSteps(view);
  const retest = view.tasks.find((t) => t.kind === "retest");
  const [selected, setSelected] = useState<Selected>(null);
  const chart = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<Drawn[]>([]);
  const animated = useRef(false);

  // Connectors, from the skill nodes outwards. Recomputed from the laid-out boxes on every resize.
  const edges: Edge[] = [];
  steps.forEach((st, i) => {
    const next = i + 1 < steps.length ? `skill:${steps[i + 1].slug}` : retest ? "retest" : null;
    if (next) edges.push({ from: `skill:${st.slug}`, to: next, kind: "spine", done: st.status === "verified" });
    st.prep.forEach(({ task }) =>
      edges.push({ from: `skill:${st.slug}`, to: `task:${task.id}`, kind: "left", done: task.status === "done" }),
    );
    st.proof.forEach(({ task }) =>
      edges.push({ from: `skill:${st.slug}`, to: `task:${task.id}`, kind: "right", done: task.status === "done" }),
    );
  });
  const edgeKey = JSON.stringify(edges);

  useLayoutEffect(() => {
    const root = chart.current;
    if (!root) return;
    const measure = () => {
      // Layout boxes via offsetLeft/Top, which ignore transforms: the entrance animation and hover lifts
      // must not bend the lines.
      const rect = (id: string) => {
        const el = root.querySelector<HTMLElement>(`[data-node="${id}"]`);
        if (!el) return null;
        let x = 0;
        let y = 0;
        for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
          x += n.offsetLeft;
          y += n.offsetTop;
        }
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        return { l: x, r: x + w, t: y, b: y + h, cx: x + w / 2, cy: y + h / 2 };
      };
      const out: Drawn[] = [];
      for (const e of JSON.parse(edgeKey) as Edge[]) {
        const a = rect(e.from);
        const b = rect(e.to);
        if (!a || !b) continue;
        if (e.kind === "spine") {
          out.push({ d: `M${a.cx},${a.b} L${b.cx},${b.t}`, kind: e.kind, done: e.done });
        } else {
          const [x1, x2] = e.kind === "left" ? [a.l, b.r] : [a.r, b.l];
          const mid = (x1 + x2) / 2;
          out.push({ d: `M${x1},${a.cy} C${mid},${a.cy} ${mid},${b.cy} ${x2},${b.cy}`, kind: e.kind, done: e.done });
        }
      }
      setPaths(out);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [edgeKey]);

  // First paint: the spine draws downward and each row's boxes come in after it.
  useEffect(() => {
    if (animated.current || !paths.length || !chart.current) return;
    animated.current = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = chart.current;
    const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
    tl.from(root.querySelectorAll("[data-row]"), { autoAlpha: 0, y: 24, duration: 0.6, stagger: 0.09 }, 0)
      .from(root.querySelectorAll("[data-edge='spine']"), { strokeDashoffset: 100, duration: 0.5, stagger: 0.09, ease: "none" }, 0.1)
      .from(root.querySelectorAll("[data-edge='left'], [data-edge='right']"), { autoAlpha: 0, duration: 0.5, stagger: 0.03 }, 0.3);
    return () => {
      tl.progress(1);
    };
  }, [paths.length]);

  const done = view.progress.done;
  const allTasks = steps.flatMap((st) => [...st.prep, ...st.proof]);

  return (
    <>
      <section className={s.summary} aria-label="Progress">
        <div className={s.summaryText}>
          <p>
            For <strong>{roleName(view.path.role)}</strong> · {steps.length} skill{steps.length === 1 ? "" : "s"} ·{" "}
            <Link href="/student/profile" className={s.roleLink} title="Your progress on this path is saved and comes back if you switch back">
              Change target role
            </Link>
          </p>
          <p>
            <strong>
              {done} of {view.progress.total}
            </strong>{" "}
            tasks done
          </p>
        </div>
        <span className={s.track} aria-hidden="true">
          <span style={{ width: `${view.progress.pct}%` }} />
        </span>
        <ul className={s.legend} aria-label="Key">
          <li>
            <span className={`${s.swatch} ${s.swSkill}`} /> Skill to work on
          </li>
          <li>
            <span className={`${s.swatch} ${s.swTask}`} /> Task
          </li>
          <li>
            <span className={`${s.swatch} ${s.swProof}`} /> Verifies the skill
          </li>
          <li>
            <span className={`${s.swatch} ${s.swDone}`} /> Done
          </li>
        </ul>
      </section>

      {steps.length === 0 ? (
        <div className={ui.empty}>
          <strong>Nothing to work on</strong>
          Every skill this role needs is verified. Rebuild the path after your next mock drive to target weak topics.
        </div>
      ) : (
        <div className={s.chartWrap}>
          <div className={s.columns} aria-hidden="true">
            <span>Get ready</span>
            <span />
            <span>Prove it</span>
          </div>
          <div ref={chart} className={s.chart}>
            <svg className={s.lines} aria-hidden="true">
              {paths.map((p, i) => (
                <path
                  key={i}
                  d={p.d}
                  data-edge={p.kind}
                  pathLength={p.kind === "spine" ? 100 : undefined}
                  className={`${p.kind === "spine" ? s.spine : s.branch} ${p.done ? s.edgeDone : ""}`}
                />
              ))}
            </svg>

            <ol className={s.rows}>
              {steps.map((st, i) => (
                <li key={st.slug} className={s.row} data-row>
                  <div className={`${s.side} ${s.left}`}>
                    {st.prep.map((t) => (
                      <TaskNode
                        key={t.task.id}
                        t={t}
                        onOpen={() => setSelected({ type: "task", id: t.task.id })}
                        active={selected?.type === "task" && selected.id === t.task.id}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    data-node={`skill:${st.slug}`}
                    className={`${s.skill} ${s[`skill_${st.status}`] ?? ""} ${selected?.type === "skill" && selected.slug === st.slug ? s.active : ""}`}
                    onClick={() => setSelected({ type: "skill", slug: st.slug })}
                  >
                    <span className={s.skillNum}>{st.status === "verified" ? <Check size={13} /> : i + 1}</span>
                    <span className={s.skillName}>{st.name}</span>
                    <span className={s.skillMeta}>{st.status === "todo" ? (GAP[st.gap] ?? st.gap) : STATUS[st.status]}</span>
                  </button>
                  <div className={`${s.side} ${s.right}`}>
                    {st.proof.map((t) => (
                      <TaskNode
                        key={t.task.id}
                        t={t}
                        proof
                        onOpen={() => setSelected({ type: "task", id: t.task.id })}
                        active={selected?.type === "task" && selected.id === t.task.id}
                      />
                    ))}
                  </div>
                </li>
              ))}
              {retest && (
                <li className={s.row} data-row>
                  <span />
                  <button
                    type="button"
                    data-node="retest"
                    className={`${s.milestone} ${retest.status === "done" ? s.milestoneDone : ""} ${selected?.type === "task" && selected.id === retest.id ? s.active : ""}`}
                    onClick={() => setSelected({ type: "task", id: retest.id })}
                  >
                    {retest.status === "done" && <Check size={14} />}
                    Retake the mock drive
                  </button>
                  <span />
                </li>
              )}
            </ol>
          </div>
        </div>
      )}

      <NodePanel
        selected={selected}
        steps={steps}
        tasks={[...allTasks, ...(retest ? [{ task: retest }] : [])]}
        onSelect={setSelected}
        onChange={onChange}
      />
    </>
  );
}

function TaskNode({ t, proof, active, onOpen }: { t: StepTask; proof?: boolean; active: boolean; onOpen: () => void }) {
  const done = t.task.status === "done";
  return (
    <button
      type="button"
      data-node={`task:${t.task.id}`}
      className={`${s.task} ${proof ? s.proof : ""} ${done ? s.taskDone : ""} ${active ? s.active : ""}`}
      onClick={onOpen}
    >
      <span className={s.taskKind}>
        {done ? <Check size={12} /> : null}
        {KIND[t.task.kind]}
        {proof && !done && <span className={s.verifies}>verifies</span>}
      </span>
      <span className={s.taskTitle}>{shortTitle(t)}</span>
    </button>
  );
}

/* ---------------- side panel ---------------- */

function NodePanel({
  selected,
  steps,
  tasks,
  onSelect,
  onChange,
}: {
  selected: Selected;
  steps: Step[];
  tasks: StepTask[];
  onSelect: (s: Selected) => void;
  onChange: () => void;
}) {
  const dialog = useDialog();
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (selected && !d.open) d.showModal();
    if (!selected && d.open) d.close();
  }, [selected, dialog]);

  const step = selected?.type === "skill" ? steps.find((st) => st.slug === selected.slug) : undefined;
  const task = selected?.type === "task" ? tasks.find((t) => t.task.id === selected.id) : undefined;
  const owner = task ? steps.find((st) => [...st.prep, ...st.proof].some((t) => t.task.id === task.task.id)) : undefined;

  return (
    <dialog ref={dialog} className={s.panel} onClose={() => onSelect(null)} aria-labelledby="node-title">
      <div className={s.panelBody}>
        <div className={s.panelHead}>
          <p className={s.panelKicker}>{step ? "Skill" : task ? KIND[task.task.kind] : ""}</p>
          <button type="button" className={s.close} onClick={() => dialog.current?.close()} aria-label="Close">
            <Close size={20} />
          </button>
        </div>

        {step && (
          <>
            <h2 id="node-title" className={s.panelTitle}>
              {step.name}
            </h2>
            <p className={`${s.status} ${s[`status_${step.status}`] ?? ""}`}>{STATUS[step.status] ?? step.status}</p>
            <h3 className={s.panelSub}>Why it&apos;s on your path</h3>
            <ul className={s.reasons}>
              {step.reasons.map((r) => (
                <li key={r}>{r.replace(/^\w/, (c) => c.toUpperCase())}</li>
              ))}
            </ul>
            <h3 className={s.panelSub}>Tasks</h3>
            <ul className={s.taskList}>
              {[...step.prep, ...step.proof].map((t) => (
                <li key={t.task.id}>
                  <button type="button" onClick={() => onSelect({ type: "task", id: t.task.id })}>
                    <span className={t.task.status === "done" ? s.tickOn : s.tickOff} aria-hidden="true">
                      {t.task.status === "done" && <Check size={11} />}
                    </span>
                    <span>
                      <strong>{KIND[t.task.kind]}:</strong> {shortTitle(t)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {task && (
          <TaskDetail
            key={task.task.id}
            t={task}
            skill={owner}
            onChange={onChange}
            onBack={owner ? () => onSelect({ type: "skill", slug: owner.slug }) : undefined}
          />
        )}
      </div>
    </dialog>
  );
}

const KIND_HELP: Record<Kind, string> = {
  study: "Work through this resource. It gets you ready, but marking it done doesn't verify the skill on its own.",
  practice: "Practise until it feels easy. Like study tasks, this prepares you; the project or quiz is what verifies the skill.",
  project:
    "Build this in your own GitHub repo, then submit the link. We check the repo against the brief, and if it passes it becomes evidence for the skill.",
  quiz: "Pass the quiz with 70% or more. The result is added to your profile as evidence for the skill.",
  retest: "Once you've worked through the path, take a new mock drive. It shows what has improved and what's still weak.",
};

function TaskDetail({ t, skill, onChange, onBack }: { t: StepTask; skill?: Step; onChange: () => void; onBack?: () => void }) {
  const { task, brief } = t;
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "alert"; text: string } | null>(null);
  const done = task.status === "done";

  async function complete() {
    setBusy(true);
    setResult(null);
    try {
      const r = await api<{ note: string }>(`/api/students/me/path/tasks/${task.id}/complete`, {
        method: "POST",
        body: task.kind === "project" ? { repo_url: repo.trim() } : {},
      });
      setResult({ kind: "success", text: r.note });
      onChange();
    } catch (e) {
      setResult({ kind: "alert", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2 id="node-title" className={s.panelTitle}>
        {shortTitle(t)}
      </h2>
      {skill && onBack && (
        <button type="button" className={s.backLink} onClick={onBack}>
          Part of {skill.name}
        </button>
      )}
      {done && (
        <p className={`${s.status} ${s.status_done}`}>
          <Check size={12} /> Done
        </p>
      )}
      <p className={s.help}>{KIND_HELP[task.kind]}</p>

      {task.kind === "project" && brief && (
        <div className={s.brief}>
          <p>{brief.brief}</p>
          <p>
            <strong>Accepted when:</strong> {brief.acceptance}
          </p>
        </div>
      )}

      {!done && (
        <div className={s.actions}>
          {task.resource_url && (
            <a href={task.resource_url} target="_blank" rel="noreferrer" className={`${ui.btn} ${ui.ghost}`}>
              Open resource <External size={14} />
            </a>
          )}
          {task.kind === "quiz" && skill && (
            <Link href={`/student/quiz/${skill.slug}`} className={`${ui.btn} ${ui.ghost}`}>
              Take the quiz
            </Link>
          )}
          {task.kind === "retest" && (
            <Link href="/student/mock-drive" className={`${ui.btn} ${ui.ghost}`}>
              Start a mock drive
            </Link>
          )}
          {task.kind !== "project" && (
            <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={complete} disabled={busy}>
              {busy ? "Checking…" : task.kind === "quiz" ? "Check my quiz" : task.kind === "retest" ? "Check my retake" : "Mark done"}
            </button>
          )}
        </div>
      )}

      {!done && task.kind === "project" && (
        <form
          className={s.repoForm}
          onSubmit={(e) => {
            e.preventDefault();
            complete();
          }}
        >
          <label className={ui.label} htmlFor="repo-url">
            Your GitHub repo
          </label>
          <input
            id="repo-url"
            className={ui.input}
            type="url"
            placeholder="https://github.com/you/repo"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            required
          />
          <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy || !repo.trim()}>
            {busy ? "Checking the repo…" : "Submit repo"}
          </button>
        </form>
      )}
      {result && <Notice kind={result.kind}>{result.text}</Notice>}
    </>
  );
}
