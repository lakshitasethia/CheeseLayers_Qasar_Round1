<div align="center">

<img src="docs/assets/placify-mark.svg" width="72" alt="Placify" />

# Placify

### Agentic placement intelligence for college Training & Placement cells

<br/>

**Skills you can prove. Placements you can explain.**

Placify turns the work a student has already done — repos, contests, certificates, mock drives — into a **verified skill profile**,
then runs eligibility, drives and shortlists on top of it. Every rule shows its reasons, every AI proposal waits for a
T&P officer, and every step lands in a tamper-evident audit log.

<br/>

### **[ Open Placify live → ](https://cheese-layers-qasar-round1.vercel.app)**

<br/>

![Next.js](https://img.shields.io/badge/Next.js-16.5-0b1f3f?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-0b1f3f?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-0b1f3f?style=flat-square&logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres_·_Auth_·_Storage_·_RLS-0b1f3f?style=flat-square&logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-structured_JSON-0b1f3f?style=flat-square&logo=googlegemini&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-live-b8903a?style=flat-square&logo=vercel&logoColor=white)

</div>

<br/>

![Placify landing page](docs/assets/screenshots/landing.jpg)

<br/>

**Contents** · [The problem](#the-problem) · [The approach](#placify-is-the-trust-layer-not-another-portal) · [Ground rules](#ground-rules) · [What each role gets](#what-each-role-gets) · [One loop](#one-loop-between-student-and-placement-office) · [Architecture](#how-placify-is-built) · [Human in the loop](#agents-propose-officers-decide) · [Engineering](#engineering-notes) · [Inside Placify](#inside-placify) · [Verified state](#verified-state) · [Run it](#run-it-locally) · [Built by](#built-by)

---

# The Problem

College placement cells run on PDF resumes, Excel eligibility filters and training that starts after hiring season has begun. A few things follow from that:

- **Skill claims can't be checked.** A resume line saying "React" looks the same whether the student built three apps or watched a video. Recruiters learn to ignore it, and honest students lose out.
- **Eligibility is a black box.** A student is told "you're not eligible" with no rule, no failed check and no way to appeal.
- **Training is reactive.** The cell finds out the batch has no Docker skills when the Docker-heavy company has already visited.
- **Automation without accountability.** Once a tool ranks or flags students, nobody can say who approved it, or whether it treated groups fairly.
- **Reporting is a scramble.** NAAC and NIRF numbers get assembled from spreadsheets at the last minute, with nothing tying a placement to its evidence.

Employability is already a worry at national level: the India Skills Report 2026 puts graduate employability at 56.35%. This is a matching problem, not a volume problem, and the tools that run drives and tests today don't fix it.

---

# Placify Is the Trust Layer, Not Another Portal

Existing platforms already run drives and tests. Placify adds the layer they lack and shows it as one continuous story:

> **evidence → verified skill → gap → mock drive → learning path → new proof → explainable eligibility → fair, human-approved shortlist → audit log → NAAC export**

<p align="center">
  <img src="docs/diagrams/01-evidence-to-trust.svg" width="1000" alt="Evidence from GitHub, LeetCode, certificates and quizzes flows through the verification engine into a verified profile and downstream decisions" />
</p>

A skill is **Claimed** when only a resume or a self-claim backs it, **Verified** when real evidence does, and **Expired** when the newest proof is older than 12 months. The student always sees why.

---

# Ground Rules

These come from the problem statement and are enforced in the code, not just promised in a document.

| Rule | How it is enforced |
| --- | --- |
| A skill is **never Verified without evidence** | Resume, LinkedIn and self-claims are capped as *Claimed*. Only repos, solved problems, quizzes, mock drives and mentor-attested uploads can verify |
| **AI proposes, people decide** | Every agent writes a proposal to the `approvals` queue. Nothing that affects a student runs until an officer approves it |
| **Every decision is explainable** | Eligibility stores the rule version, the inputs and the failed clause. The student sees "CGPA 7.4 < 7.5 (rule v2)", not a score |
| **No penalty for AI-written code** | Integrity comes from repo history, live tasks and mentor sign-off, never from an AI-code detector |
| **One college can never see another** | Row-level security on `college_id` in Postgres. Queries run as the signed-in user, so the database itself enforces it |
| **Consent first** | Each source is a separate, revocable consent. Turning it off deletes what was collected from it |

---

# What Each Role Gets

### Student

| | |
| --- | --- |
| **Skill profile** | Verified, Claimed and Expired skills, each with the evidence behind it, a plain-English reason, a confidence score and an expiry date |
| **Evidence** | Link GitHub (OAuth), LeetCode and Codeforces (ownership proved with a short bio code), Credly and Coursera links, resume and LinkedIn files (claims only), certificate uploads that a mentor can attest |
| **Mock drive** | A 30-question aptitude test, a 2-problem machine test run against hidden tests, and a 5-answer interview graded on a rubric. All graded on the server |
| **Learning path** | Weak topics and gap skills become a path of study links and proof tasks. Finishing a task produces new evidence and turns the skill green |
| **Drives** | Every drive shows whether the student is eligible and which rule says so. Apply, track every stage, appeal a rejection, accept or decline an offer |
| **Resume** | A job-tailored resume that puts verified skills first, as PDF, LaTeX or *Open in Overleaf* |
| **Privacy** | Per-source consent, who viewed the profile, and a delete-my-data control |

### T&P officer

| | |
| --- | --- |
| **Overview** | Placement KPIs, a skill heatmap by batch and branch, pending approvals and upcoming drives |
| **Drives and rules** | Paste a JD and get skills and a suggested rule. Rules are versioned, so an old decision always stays reproducible. See the exact students affected before publishing |
| **Approvals** | Review, edit and approve what agents propose: shortlists, eligibility exceptions, at-risk lists, drive slots, fairness reviews |
| **Appeals and evidence** | Decide appeals with a note. Check uploaded certificates, and add a skill the mentor vouches for |
| **Insights** | At-risk students with their top reasons, skill-gap alerts with workshop suggestions and a before/after delta, a fairness check on every shortlist |
| **Reports** | Excel and PDF exports, and a NAAC / NIRF workbook where each placement links to its offer and audit entry |
| **Audit log** | Search the log and verify the hash chain in one click |

### Recruiter and university admin

- **Recruiters** get access to the drives they were invited to. They search verified skills (only students who consented, and only the eligible ones), view profiles, and send shortlist proposals that still go through the officer.
- **University admins** see roll-up counts and tier-level fairness across colleges, with no student rows.

---

# One Loop Between Student and Placement Office

Nothing an officer does is invisible to the student, and the reverse is true too. Each action sends a notification with a link to the page it is about.

<p align="center">
  <img src="docs/diagrams/04-student-officer-loop.svg" width="1000" alt="Student and placement office lanes with arrows showing what each side sends the other" />
</p>

---

# How Placify Is Built

One Next.js app on Vercel, one Supabase project. API functions run in Tokyo, next to the database, which cut a student dashboard from about 4 seconds to about 1.

<p align="center">
  <img src="docs/diagrams/02-architecture.svg" width="1000" alt="Architecture: users, Next.js app with engines, agents, connectors and exports, Supabase, and outside services" />
</p>

```text
src/
├── app/            pages (student, officer, auth, landing) and 119 API route files
├── lib/
│   ├── engines/    pure business logic: verification, eligibility, matching, fairness, risk
│   ├── agents/     proposal-making agents: profiler, gap scan, risk, shortlist, scheduler, interview
│   └── connectors/ GitHub, LeetCode, Codeforces, Credly, resume and LinkedIn parsing
├── components/     student and officer UI, auth stage, brand
supabase/
├── migrations/     21 migrations: schema, RLS, hash-chained audit log, comms
└── tests/          tenant-isolation SQL tests
scripts/            seed, reset, test:api, demo:check, cleanup
data/               skills taxonomy, roles, curated resources, question banks
ml/                 risk-model training and exported coefficients
docs/               plan, research, API reference, demo script, deploy guide
```

---

# Agents Propose, Officers Decide

This is the central design rule. An agent never changes a student's candidacy on its own. It writes a proposal, with its reasons and its data, to a queue. A person reads it, edits it if needed, and decides.

<p align="center">
  <img src="docs/diagrams/03-human-in-the-loop.svg" width="1000" alt="An agent proposes, the proposal waits in an approvals queue, an officer decides, and every step is written to the audit log" />
</p>

| Proposal | What the officer can do | What runs on approval |
| --- | --- | --- |
| **Shortlist** | Edit the ranked list, then approve | Exactly those students move to *shortlisted* and are told |
| **Eligibility exception** | Approve or reject a student's appeal | The student becomes eligible and is told why |
| **At-risk list** | Edit the list, then approve | Only the approved students get a gentle note and a gap report |
| **Drive slot** | Approve the company's chosen date | A draft drive appears on the calendar and the company gets a confirmation |
| **Fairness review** | Acknowledge with a note | Recorded; selections stay unchanged |

---

# Engineering Notes

### Verification is rules, not vibes

| Evidence | What it takes to verify | Confidence |
| --- | --- | --- |
| GitHub repo (not a fork) | Language or framework in the repo **and** at least 5 of the student's own commits touching it | 0.6 to 0.9 |
| LeetCode | Enough solved problems in the topic | 0.7 to 0.9 |
| Codeforces | Rating of 1200 or more for DSA | 0.8 |
| Credly or Coursera | A verified badge or certificate whose name matches | 0.7 |
| Quiz or mock drive | 70% or more on that skill's questions | 0.6 / 0.8 |
| Mentor sign-off | A teacher attests the upload | 0.7 |
| Resume, LinkedIn, self-claim | Never verifies | 0.2 |

Proof expires 12 months after the newest evidence. "Expiring soon" appears at 30 days. Every state change is written to the audit log.

### Eligibility you can reproduce

A rule is JSON (`cgpa >= 7.5`, `active_backlogs == 0`, `branch in [...]`, `skill SQL is verified`). Editing a rule creates a **new version**. Each decision stores the version, a snapshot of the inputs and the failed clauses, so a decision made under v2 still reads the same after v3 ships.

### Fairness is checked, and never used to decide

For each drive stage and each attribute, Placify compares selection rates and flags any group below four-fifths of the best rate, with a significance test. Groups with too few students are marked "insufficient data" instead of guessed. A flag creates a review in the approvals queue. Gender and category are optional, stored only with consent, and never used by any model.

### A tamper-evident audit log

Each audit row stores a SHA-256 hash of the row before it. The table rejects updates and deletes, and one click recomputes the whole chain for a college and shows the first broken row. A daily background job re-verifies the chains.

### AI where it helps, with fallbacks

Gemini is called through one wrapper that asks for structured JSON, caches responses and fails soft. It extracts skills from JDs, grades interview answers, drafts summaries and generates quiz questions for an officer to approve. Study links come from a curated list, never from the model.

### Risk forecast with a model card

A logistic regression trained on synthetic past students predicts placement probability from CGPA, backlogs, verified coverage for the role and mock-drive trend. The top three reasons come from the largest negative contributions, in plain words. The page shows a model card (AUC and a note that the training data is synthetic), and nobody is flagged until an officer approves the list.

---

# Technology Stack

| Layer | Technology | Role |
| --- | --- | --- |
| App | Next.js 16.5 (App Router, Cache Components), React 19 | Student and officer workspaces and the REST API in one codebase |
| Language | TypeScript (strict), Zod 4 | Typed routes, validated request bodies |
| Styling | CSS Modules, a navy and gold design system | No UI framework |
| Database | Supabase Postgres with row-level security | Multi-tenant data, hash-chained audit log |
| Auth | Supabase Auth (email and GitHub OAuth) | Roles set server-side, checked against the profile on every request |
| Storage | Supabase Storage (private bucket) | Certificate uploads, signed links only |
| AI | Gemini (`@google/genai`) | Structured extraction, grading and drafting, with caching |
| Code runner | Judge0 | Sandboxed machine test in the mock drive |
| Mail | Resend or SMTP (Nodemailer) | Invites, shortlists, offers |
| Exports | SheetJS, PDFKit | Excel workbooks, PDFs, NAAC / NIRF report, resume |
| Tests | Vitest, SQL tenant-isolation tests, an end-to-end API suite | See [Verified state](#verified-state) |
| Hosting | Vercel (Tokyo) and Supabase (Tokyo) | Live site, daily cron jobs |

---

# Inside Placify

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshots/student-overview.jpg" alt="Student overview"/><br/><sub><b>Student overview</b>: verified, claimed and expired skills, upcoming drives with eligibility, and what to work on next</sub></td>
<td width="50%"><img src="docs/assets/screenshots/skill-profile.jpg" alt="Skill profile"/><br/><sub><b>Skill profile</b>: every skill says what backs it, how confident we are and when it expires</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/screenshots/drives.jpg" alt="Drives"/><br/><sub><b>Drives</b>: eligibility with the rule version it was checked against</sub></td>
<td width="50%"><img src="docs/assets/screenshots/evidence.jpg" alt="Evidence"/><br/><sub><b>Evidence</b>: link GitHub, LeetCode and more, with per-source consent</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/screenshots/mock-drive.jpg" alt="Mock drive"/><br/><sub><b>Mock drive</b>: aptitude, machine test and interview, graded on the server</sub></td>
<td width="50%"><img src="docs/assets/screenshots/signup.jpg" alt="Sign up"/><br/><sub><b>Sign up</b>: the diagonal panel sweeps between log in and sign up</sub></td>
</tr>
</table>

<br/>

**The placement office**

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshots/officer-overview.jpg" alt="Officer overview"/><br/><sub><b>Overview</b>: what is waiting for the officer, upcoming drives and college numbers</sub></td>
<td width="50%"><img src="docs/assets/screenshots/officer-approvals.jpg" alt="Approvals"/><br/><sub><b>Approvals</b>: every agent proposal waits here until an officer decides</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/screenshots/officer-fairness.jpg" alt="Fairness"/><br/><sub><b>Fairness</b>: selection rates by group for every drive, flagged under four-fifths</sub></td>
<td width="50%"><img src="docs/assets/screenshots/officer-skill-gaps.jpg" alt="Skill gaps"/><br/><sub><b>Skill gaps</b>: employer demand against verified supply, with workshop results</sub></td>
</tr>
</table>

<sub>All screens use the seeded demo college and made-up students, not real people's data.</sub>

---

# Verified State

Everything above is taken from the code. Here is what has been run:

| Check | Result |
| --- | --- |
| Unit tests | **114 passed** (`npm run test:unit`) |
| Tenant isolation | SQL tests for cross-college reads, role visibility and the audit chain all pass (`npm run test:rls`) |
| End-to-end API suite | About **250 checks** across student, officer, recruiter and university-admin endpoints (`npm run test:api`) |
| Type and lint checks | `npm run typecheck` and `npm run lint` clean |
| Pages | 28 pages, all load |
| Migrations | 21, applied to the hosted Supabase project |
| Live site | Deployed on Vercel, running against Supabase in the same region |

**Known gaps, stated plainly**

- The mock drive's machine test needs Judge0 configured in production. Without it, production returns "code runner not configured"; the local runner is for development only.
- Email delivery on the live site is not configured, so mail is recorded but not sent. Sign-up therefore does not require email confirmation yet.
- The university-admin workspace is not built. That role has API roll-ups but no pages.
- Auto-filling a profile from a resume or LinkedIn, and calculating CGPA from uploaded grade cards, are designed but not built yet.
- Risk scores come from a model trained on synthetic data, and are labelled that way.

---

# Run It Locally

<details>
<summary><b>Set up, seed and start</b></summary>

<br/>

```bash
cp .env.example .env.local     # then fill in the values below
npm install
npm run dev                    # http://localhost:3000, health check at /api/health
```

**Required:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `APP_URL`, `CRON_SECRET`.
**Optional:** GitHub OAuth, Judge0, Resend or SMTP, Adzuna. Features degrade gracefully when these are missing. `src/lib/env.ts` lists anything missing at startup.

```bash
npx supabase link --project-ref <ref>
npm run db:push                # apply the 21 migrations
npm run seed                   # demo colleges, students, drives and evidence
npm run demo:check             # PASS / FAIL table for the demo data
```

| Command | What it does |
| --- | --- |
| `npm run test:unit` | Unit tests |
| `npm run test:rls` | Tenant-isolation and audit-chain SQL tests |
| `npm run test:api` | End-to-end API suite (writes to the database, then cleans up) |
| `npm run typecheck` / `npm run lint` | Static checks |

Do not point `test:api` or `reset:demo` at a database that holds real students.

**Supabase dashboard settings** (once): set the Site URL and Redirect URLs (`/login`, `/auth/callback**`), allow manual linking, and turn on the GitHub provider with its OAuth callback set to `https://<project-ref>.supabase.co/auth/v1/callback`. The full list is in [`docs/DEPLOY.md`](docs/DEPLOY.md).

</details>

**More:** [API reference](docs/api.md) · [Demo script](docs/DEMO.md) · [Deploy guide](docs/DEPLOY.md) · [Plan](docs/plan.md) · [Research](docs/info%26research.md)

---

# Built By

Built for **Quasar 5.0**, EdTech track: *Agentic Placement Intelligence Platform*.

[@Akarshakk](https://github.com/Akarshakk) · [@lakshitasethia](https://github.com/lakshitasethia)

---

<div align="center">

Placify is built on one idea: **a placement decision should come with its proof, its reasons, and a person who approved it.**

<br/>

### **[ Open Placify live → ](https://cheese-layers-qasar-round1.vercel.app)**

</div>
