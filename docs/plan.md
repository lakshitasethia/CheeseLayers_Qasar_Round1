# Placify — Plan of Action
**Product name (working):** Placify — Agentic Placement Intelligence Platform
**Goal:** working prototype in 2 days
**Assumed deadline:** end of Fri 5 Dec 2026 (adjust timeline if different)
**Assumed team:** 4 people → 4 tracks (merge tracks if fewer)

---

## 0. Strategy in one paragraph
Don't build "another placement portal" — incumbents (Superset, NeoPAT, Unstop) already do drives and tests. Build **the trust layer they all lack** and show it as one continuous story: *evidence → verified skill → gap → mock drive → learning path → new proof → explainable eligibility → fair, human-approved shortlist → audit log → NAAC export.* Make **P0 fully real**, P1 working-or-seeded, P2 as screens/pitch mentions.

**Priority legend:** **P0** = must work for real · **P1** = should work, seeded data OK · **P2** = only if time, otherwise static screen / pitch mention

---

## 1. Final feature list

### 1.1 Student
| # | Feature | Pri |
|---|---|---|
| S1 | Sign in (email + GitHub OAuth) | P0 |
| S2 | Basic form: name, DOB, roll no, branch, batch, 10th/12th %, CGPA, active & past backlogs, college | P0 |
| S3 | Optional gender + category with "used only for fairness audits" notice | P0 |
| S4 | Connect sources — **per-source consent toggle** (read-only, revoke, delete data): GitHub, LeetCode, Codeforces, Credly, Coursera, LinkedIn | P0 (GitHub, LeetCode, Codeforces) / P1 (Credly, Coursera, LinkedIn) |
| S5 | Ownership check for usernames via bio code `QSR-XXXX` | P1 |
| S6 | LinkedIn: Sign in with LinkedIn (ownership) + data-export ZIP / "Save to PDF" import → Claimed skills | P1 |
| S7 | Resume upload = one-time profile prefill → skills **Claimed only** | P1 |
| S8 | Non-repo evidence upload (lab/competition/cert) + mentor sign-off | P1 |
| S9 | "Sync now" + last-synced per source | P1 |
| S10 | AI skill extraction & categorisation (Frontend, Backend, DSA, Cloud/DevOps, Data/ML, Core CS) | P0 |
| S11 | **Skill states** Claimed / Verified / Expired (colour coded), auto-verify on evidence | P0 |
| S12 | **Skill detail drawer**: why this state — evidence links, confidence %, verified date, expiry date | P0 |
| S13 | Target role / domain selection | P0 |
| S14 | **Target companies + gap** (matched vs missing skills per company) | P0 |
| S15 | Priority-skills list (college history + upcoming JDs + market trend) | P1 |
| S16 | **Mock Drive**: Aptitude (30 Qs randomised) → Machine test (2 × 10, Judge0) → AI interview (role-based, text) | P0 |
| S17 | **Mock Drive report**: score/round, weak topics, where marks lost | P0 |
| S18 | **Learning-path graph** from report + gap; nodes = curated study links + proof-producing tasks; retake mock | P0 |
| S19 | AI re-verification quiz for Claimed/expiring skills; live modification task for coding skills | P1 (quiz) / P2 (live task) |
| S20 | Drive alerts (in-app + email) | P0 |
| S21 | **Drive list with eligibility + reason**; Apply / Ignore; ineligible → failed rule + **Appeal** | P0 |
| S22 | JD-tailored resume (verified skills first) → PDF + **Open in Overleaf** | P1 |
| S23 | In-platform one-click Apply (auto-filled) | P0 |
| S24 | Application tracker: Applied → Shortlisted → Test → Interview → Offer/Rejected | P0 |
| S25 | Outcome capture: placed (CTC) / higher studies / entrepreneurship | P1 |
| S26 | **Privacy page**: consents, who viewed my profile, plain-language score explanations, delete data | P1 |
| S27 | Under-18 → parent email/OTP consent | P2 |
| S28 | Chrome autofill extension for external forms | P2 |

### 1.2 Admin (T&P Officer)
| # | Feature | Pri |
|---|---|---|
| A1 | KPI cards: placement rate, verified skill coverage, gap-closure rate, offers, time-to-shortlist, shortlist-to-offer | P0 |
| A2 | **Skill heatmap** batch × branch × skill + AI summary; Excel/PDF download | P0 |
| A3 | **Industry Skill-Gap Profiler agent**: demand % vs verified supply % → alerts | P1 |
| A4 | Workshop suggestions ranked by criticality → add to calendar; before/after delta | P1 |
| A5 | **Predictive placement agent**: batch forecast + at-risk list with top-3 reasons → **officer approval** → notify students + gap report | P0 |
| A6 | Company DB + **bulk invite mail** (template) + tracking (sent/clicked/accepted/declined) | P1 |
| A7 | **Smart invite link** → company picks clash-free slot → auto-allocate → approval queue → calendar | P1 |
| A8 | "Parse reply" box (LLM → structured draft → confirm) | P2 |
| A9 | Upload company JD → AI extracts required skills | P0 |
| A10 | Company-vs-batch match (which batch/branch has most potential) | P0 |
| A11 | **Eligibility rule builder**, versioned; decisions store rule version + inputs | P0 |
| A12 | Appeals inbox | P1 |
| A13 | Drive pipeline: publish shortlist, schedule rounds, record offers | P0 |
| A14 | Unified calendar (drives, tests, interviews, workshops), clash detection | P1 |
| A15 | Mock Drive setup: question bank, review AI interview Qs, see all reports | P1 |
| A16 | **AI Approval Queue** (shortlists, at-risk labels, eligibility overrides, slot allocations) | P0 |
| A17 | **Audit log** — append-only, hash-chained, verify-chain button | P0 |
| A18 | Recruiter access control (approve recruiter → specific drive) | P1 |
| A19 | **Fairness check**: impact ratios per stage, < 0.8 flagged red, small groups suppressed | P0 |
| A20 | **Accreditation export**: NAAC 5.2.1/5.2.2/5.2.3 + NIRF median salary (3 yrs, per programme) + branch-wise; every number traceable | P1 |

### 1.3 Recruiter
| # | Feature | Pri |
|---|---|---|
| R1 | Search by verified skills → each result shows **why matched** (skills, evidence, confidence); no hidden score | P0 |
| R2 | Only consented profiles visible | P1 |
| R3 | Company-specific view of shared calendar | P1 |
| R4 | Submit requirements/JD, shortlist (→ officer approval), per-round feedback | P1 |

### 1.4 Platform
| # | Feature | Pri |
|---|---|---|
| X1 | Roles: University admin, College admin, Dept coordinator, T&P officer, Student, Recruiter | P0 (Officer, Student, Recruiter) / P1 (rest) |
| X2 | `college_id` on every table + **Postgres RLS** | P0 |
| X3 | Demo: 2 colleges under 1 university; isolation proof + university roll-up | P1 |

---

## 2. Workarounds (the 5 infeasible items)
1. **LinkedIn** → OIDC sign-in for ownership + export ZIP / PDF import → Claimed; cross-verify with GitHub/Credly.
2. **External autofill** → in-platform Apply (P0); Chrome extension (P2); copy-panel fallback.
3. **Email parsing** → tokenized invite link with clash-free slot picker (P1); LLM "Parse reply" with officer confirm (P2).
4. **ML prediction** → logistic regression trained on seeded synthetic history, coefficients exported to JSON, inference in app; contributions = reasons.
5. **Job scraping** → Kaggle Indian job-postings dataset (precomputed trends) + uploaded JDs + Adzuna API if India supported.

---

## 3. Tech stack
| Layer | Choice | Why |
|---|---|---|
| Frontend + API | **Next.js 14 (App Router) + TypeScript** | One codebase, API routes, Vercel deploy |
| UI | **Tailwind + shadcn/ui**, **Recharts** (charts/heatmap), **React Flow** (learning-path graph), **FullCalendar** (calendar) | Fast, polished |
| DB + Auth | **Supabase** (Postgres + **RLS** + Auth with GitHub & LinkedIn OIDC providers + Storage) | RLS = tenant isolation for free; OAuth built-in |
| LLM | **Gemini API** (structured JSON output) | Free tier, team already uses it |
| Code execution | **Judge0 CE** (RapidAPI free tier or self-hosted) | Sandboxed machine test |
| ML | **Python + scikit-learn** (offline notebook) → export coefficients JSON → TS inference | No ML server to deploy |
| Email | **Resend** (or Gmail SMTP fallback) | Simple API |
| Exports | **SheetJS** (Excel), **@react-pdf/renderer** or jsPDF (PDF) | Client-side |
| Resume | LaTeX template string → PDF via render + **Open in Overleaf** (POST form to overleaf.com/docs with `snip`) | Matches flow |
| PDF parsing | `pdf-parse` (Node) → Gemini | Resume / LinkedIn PDF |
| Hosting | **Vercel** + Supabase cloud | Live URL for judges |

---

## 4. Architecture
```
[Student UI]  [Officer UI]  [Recruiter UI]        (Next.js, role-based routes)
        \           |            /
         ---- Next.js API routes ----
         |        |         |        |
   Ingestion   Agents     Engines   Exports
   (GitHub,    (Profiler, (Verify,   (Excel, PDF,
   LeetCode,   Gap-scan,  Eligib.,   NAAC/NIRF,
   CF, Credly, Risk,      Fairness,  Resume/Overleaf)
   Coursera,   Scheduler, Matching)
   LinkedIn)   InterviewQ)
         |        |         |
   Supabase Postgres (RLS by college_id) + Storage
         |
   audit_log (hash-chained, append-only)   approvals (human-in-loop queue)
External: GitHub API · LeetCode GraphQL · Codeforces API · Credly · Gemini · Judge0 · Resend · Adzuna
```
**Rule:** every agent writes its proposed action to `approvals` (if it affects candidacy) and every action to `audit_log`.

---

## 5. Data model (core tables — all have `college_id` unless global)
- **universities**(id, name) · **colleges**(id, university_id, name, tier)
- **users**(id, role, college_id, dept, email) — roles: univ_admin, college_admin, dept_coord, officer, student, recruiter
- **students**(user_id, roll_no, name, dob, branch, batch, cgpa, active_backlogs, past_backlogs, pct_10, pct_12, gender?, category?, target_role, outcome, ctc)
- **skills** (global taxonomy ~150: id, name, category, aliases[])
- **sources**(id, student_id, type, handle, consent_on, verified_owner, last_synced, consent_granted_at, revoked_at)
- **evidence**(id, student_id, source_id, type[repo|commit|leetcode|cf|badge|cert|mock|quiz|mentor|upload], url, meta jsonb, observed_at)
- **student_skills**(student_id, skill_id, state[claimed|verified|expired], confidence, evidence_ids[], verified_at, expires_at, origin)
- **questions**(id, type[aptitude|coding|interview], topic, difficulty, content jsonb, approved)
- **mock_attempts**(id, student_id, role, aptitude_score, coding_score, interview_score, weak_topics[], report jsonb, created_at)
- **learning_paths**(id, student_id, graph jsonb) · **path_tasks**(id, path_id, skill_id, kind[study|practice|project|retest], resource_url, status, evidence_id)
- **companies**(id, name, contact, history jsonb) · **invites**(id, company_id, token, status, picked_slot, sent_at, responded_at)
- **jds**(id, company_id, text, extracted_skills[], role, ctc)
- **eligibility_rules**(id, drive_id, version, rule jsonb, created_by, created_at) — immutable versions
- **drives**(id, company_id, jd_id, date, rounds jsonb, status, active_rule_version)
- **eligibility_decisions**(id, student_id, drive_id, rule_version, inputs jsonb, eligible, failed_clauses[])
- **appeals**(id, decision_id, reason, status, resolved_by, comment)
- **applications**(id, student_id, drive_id, stage, resume_url, updated_at) · **offers**(id, application_id, ctc, accepted)
- **risk_scores**(id, student_id, prob_placed, band, reasons jsonb, approved_by, notified_at)
- **market_trends**(skill_id, month, demand_pct, source)
- **workshops**(id, skill_id, date, before_pct, after_pct)
- **approvals**(id, type, payload jsonb, proposed_by_agent, status, decided_by, decided_at, note)
- **audit_log**(id, college_id, actor, actor_type[user|agent], action, entity, entity_id, payload jsonb, prev_hash, hash, created_at) — insert-only (RLS: no update/delete); `hash = sha256(prev_hash || row_json)`
- **recruiter_access**(recruiter_id, drive_id, approved_by) · **profile_views**(recruiter_id, student_id, viewed_at)

---

## 6. Key logic specs

### 6.1 Verification engine

> **Changed 28 Dec 2026, replaces the rules below where they differ:** only a passed skill quiz (≥ 70%) verifies a skill, for 12 months. Repos, coding
> profiles, certificates, mentor sign-offs and mock drives back a claim but never verify it. An old quiz pass, or evidence older than 12 months with no quiz,
> is Expired until the quiz is passed. Commit dates are checked against GitHub's push times (a mismatch flags the repo; no record means "unconfirmed", never
> "fake"), and in a team repo only the files the student changed count. Code: `src/lib/engines/verification.ts`, `src/lib/engines/repo-checks.ts`.

| Evidence | Rule | Confidence |
|---|---|---|
| GitHub (non-fork) | Language bytes ≥ threshold or dependency file contains framework (e.g. `react` in package.json) **and** ≥ 5 commits by student touching it | 0.6–0.9 by volume/recency |
| LeetCode | Topic-tag solved count (e.g. ≥ 30 for DSA sub-skill) | 0.7–0.9 |
| Codeforces | Rating ≥ 1200 → DSA verified | 0.8 |
| Credly / Coursera | Verified badge/cert URL + name match | 0.7 |
| Mock / quiz | Score ≥ 70% on that skill's questions | 0.6 (quiz) / 0.8 (mock) |
| Mentor sign-off | Faculty attests | 0.7 |
| Resume / LinkedIn / self | Never verifies → Claimed | 0.2 |
- `expires_at = newest_evidence.observed_at + 12 months`; Expired when past; "expiring soon" at < 30 days.
- Confidence = max of evidence confidences + small bonus for multiple independent sources (cap 0.98).
- Every state change → `audit_log`.

### 6.2 Eligibility engine
- Rule JSON, e.g. `{"all":[{"field":"cgpa","op":">=","value":7},{"field":"active_backlogs","op":"==","value":0},{"field":"branch","op":"in","value":["CSE","IT","DS"]},{"skill":"SQL","state":"verified"}]}`
- Evaluate per student → store decision with `rule_version`, `inputs` snapshot, `failed_clauses` → human-readable reason ("CGPA 6.8 < 7.0 (rule v3)").
- Editing a rule creates a new version; old decisions stay reproducible.

### 6.3 Gap & matching
- Role/company requirement = skill set with weights (from JD extraction).
- Gap = required − verified (claimed shown separately as "unproven").
- Match score = weighted % of required skills Verified; **explanation = list of matched skills + evidence links + missing skills** (no opaque number without breakdown).

### 6.4 Mock Drive
- Aptitude: bank ~150 Qs (topics: quant, logical, verbal), draw 30 random stratified by topic, 30-min timer.
- Machine test: 2 problems per role from bank, Judge0 run against hidden tests → partial marks per test case (10 each).
- Interview: Gemini generates 5 role-based Qs (from officer-approved pool); student answers in text; Gemini grades with rubric → per-topic scores.
- Report: per-round score, weak topics (topic score < 60%), "where marks lost" (wrong-answer topics, failed test cases), feeds learning path.

### 6.5 Learning path
- Nodes = weak topics + gap skills ordered by priority (role weight × market demand).
- Each node: 1–2 curated resources (from `resources.json`, no LLM URLs) + 1 proof task (practice set / mini project to push to GitHub / re-test).
- Completing a proof task → new evidence → re-run verification → node turns green. Final node: retake Mock Drive.

### 6.6 Risk model
- Features: cgpa, active_backlogs, verified_coverage_for_role, mock_avg, mock_trend, path_completion, days_since_evidence, shortlist_rate.
- Train logistic regression on ~900 synthetic past students (rules + noise) → export `{intercept, coef[], feature_means, feature_stds}`.
- Inference in TS → prob_placed; band: High risk < 0.4, Medium 0.4–0.65, Low > 0.65.
- Reasons = top-3 negative contributions (coef × standardized value) in plain words.
- Batch forecast = mean(prob_placed) ± bootstrap interval.
- Output goes to **approvals** → officer approves → notify + gap report + mentor assign.

### 6.7 Market skill-gap agent
- Precompute from Kaggle dataset → `market_trends` (monthly demand % per skill).
- Blend: 0.5 uploaded JDs (current season) + 0.3 live API (if available) + 0.2 historical trend.
- Supply % = share of batch with skill Verified.
- Alert if demand − supply ≥ 25 pts → suggestion card "Run Docker workshop" → one-click workshop.

### 6.8 Fairness check
- For each drive stage (eligible → shortlisted → offered) and each attribute (gender, category, branch, tier):
  `selection_rate(g) = selected_g / applicants_g`; `impact_ratio(g) = rate(g) / max_rate`.
- Flag red if < 0.8; suppress groups < 2% or n < 10 ("insufficient data").
- Flag creates an `approvals` item "Review shortlist for adverse impact". Attributes never used by any model.

### 6.9 Audit log
- Postgres trigger on insert computes `hash = sha256(prev_hash || canonical_json(row))`.
- RLS denies UPDATE/DELETE for everyone.
- "Verify chain" button recomputes and shows ✅ or the first broken row (demo: tamper a row via SQL → ❌).

### 6.10 Multi-tenancy
- Every table: `college_id`; RLS policy `college_id = auth.jwt() ->> 'college_id'`; university admin policy uses `university_id` join for aggregate views only.
- Demo: log in as College B officer → College A data invisible; university admin sees roll-up counts.

---

## 7. Seed data (build first — every dashboard depends on it)
- 1 university, **2 colleges** (A = demo college, B = isolation proof)
- **~300 current students** (College A) across CSE/IT/DS/EXTC/MECH, batches 2026/2027, realistic CGPA/backlog distributions, gender/category consented for ~85%
- **~900 past students** (3 past batches) with outcomes (placed/CTC/higher studies/NET-GATE) → risk model training + NAAC/NIRF export
- **~30 companies** with history, 8 upcoming drives, JDs (realistic text)
- Skill taxonomy (~150 skills with aliases) + curated `resources.json`
- Question bank: ~150 aptitude, ~10 coding problems with test cases, interview Q pool per role
- **Hero student "Rahul"** — real GitHub account you control, LeetCode handle, scripted journey
- Fairness demo: one seeded drive where shortlist rate for one group falls below 0.8

---

## 8. Timeline

### Tonight — Wed 3 Dec (19:30 → 01:00)
- [ ] Repo, Next.js + Supabase project, Vercel deploy pipeline (Track A)
- [ ] Schema + RLS + audit trigger (Track A)
- [ ] Skill taxonomy, resources.json, question bank generation (Track D)
- [ ] Seed script for students/companies/history (Track C)
- [ ] UI shell: layouts for 3 roles, nav, design tokens (Track B)

### Day 1 — Thu 4 Dec (P0 day)
**Morning (9–14)**
- Track A: GitHub OAuth + ingestion (repos, languages, deps, commits), LeetCode + Codeforces fetch, verification engine
- Track B: Student profile page — skill cards with 3 states, skill detail drawer, consent toggles
- Track C: Eligibility rule builder + engine + decisions + drive list with reasons/appeal button
- Track D: Mock Drive — aptitude round + Judge0 machine test

**Afternoon (14–20)**
- Track A: Target companies + gap, JD upload + skill extraction, matching with explanations
- Track B: Officer dashboard — KPI cards, heatmap, Excel export
- Track C: Approvals queue + audit log viewer + verify-chain; drive pipeline + application tracker
- Track D: AI interview round + Mock report + learning-path graph

**Night (20–24)**
- Integration pass on hero journey end-to-end; fix blockers
- Risk model notebook → coefficients JSON (Track D)

### Day 2 — Fri 5 Dec (P1 + demo day)
**Morning (9–14)**
- Track A: Credly/Coursera/LinkedIn import, bio-code ownership check, resume generator + Open in Overleaf
- Track B: Recruiter search with match reasons, recruiter access control, privacy page
- Track C: Fairness check screen, NAAC/NIRF export, bulk mail + smart invite link + calendar
- Track D: Risk agent UI (forecast + at-risk list → approval → notify), market skill-gap agent + workshop suggestions

**Afternoon (14–18)**
- Multi-college isolation demo (College B login, university roll-up)
- Polish, empty/loading states, seed data sanity
- **Code freeze 18:00**

**Evening (18–deadline)**
- Record demo video (backup in case live demo fails), PPT, README with architecture + screenshots, submit

---

## 9. Team split (4 tracks)
| Track | Owner | Scope |
|---|---|---|
| **A — Data & Evidence** | ? | Supabase schema/RLS/auth, ingestion connectors, verification engine, JD extraction, matching, resume/Overleaf |
| **B — Frontend & UX** | ? | Design system, student profile, officer dashboard, recruiter UI, privacy page, charts |
| **C — Workflow & Governance** | ? | Eligibility engine, drives/pipeline, approvals queue, audit log, fairness, NAAC export, mail/invite/calendar, multi-tenant demo |
| **D — AI & Assessment** | ? | Question bank, Mock Drive (3 rounds + Judge0), report, learning path, risk model, market agent, seed data for ML |

Daily syncs: 09:00, 14:00, 20:00 (15 min each). One person owns the **hero demo journey** and tests it after every merge.

---

## 10. Demo script (≈ 6 min)
1. **Problem (30s):** Excel + PDF resumes; NIRF inflation cases; 38–48% interview cheating signals → "nobody can trust skills or placement data."
2. **Student Rahul (2 min):** signs in → connects GitHub/LeetCode (consent toggles) → "Python, React" turn **Verified** with evidence; "Docker" stays **Claimed** → picks Backend Dev → target company gap → Mock Drive report: *weak SQL* → learning path → pushes SQL mini-project → **SQL turns Verified** live.
3. **Drives (45s):** Rahul sees Drive X eligible with reason; Drive Y ineligible → "CGPA 6.8 < 7.0 (rule v3)" → files appeal.
4. **Officer (2 min):** heatmap (SQL gap shrinking after workshop) → market alert "Docker demand 40% vs 10%" → risk agent "68% forecast, 45 at risk" → **approve** → JD upload → batch match → AI shortlist in **approval queue** → **fairness check flags red** → officer reviews → approves → **audit log** shows chain ✅ (tamper → ❌).
5. **Recruiter (30s):** search "SQL + Python verified" → results with reasons, no secret scores.
6. **Close (30s):** one-click NAAC export; College B login shows isolation; "Superset runs drives, NeoPAT runs tests — Placify tells you why, whether it's real, and whether it's fair."

---

## 11. Deliverables checklist
- [ ] Live deployed URL (Vercel) with 3 demo logins (student / officer / recruiter) + College B officer
- [ ] GitHub repo with README (problem, features, architecture diagram, tech stack, setup, screenshots)
- [ ] Demo video (backup)
- [ ] PPT: problem → solution → flow → differentiators table → architecture → regulatory hooks → impact → roadmap
- [ ] Seed data script committed

---

## 12. Risks & fallbacks
| Risk | Fallback |
|---|---|
| LeetCode GraphQL blocked/rate-limited | Cached JSON for demo handles |
| Judge0 quota/latency | Pre-run results for hero; local Judge0 Docker |
| Gemini quota / slow | Cache LLM outputs for hero journey; smaller prompts |
| GitHub API rate limit | Authenticated token (5k/hr); analyse ≤ 10 repos |
| Email lands in spam | Show tracking in-app; send to team inboxes |
| Live demo breaks | Recorded video + seeded state reset script |
| Behind schedule | Use cut list below |

## 13. Cut list (drop in this order if behind)
1. Chrome autofill extension (S28) 2. Parse-reply box (A8) 3. Live modification task 4. Adzuna live feed (keep Kaggle) 5. LinkedIn import 6. Coursera verify 7. Smart invite link → seeded accepted invites 8. College B isolation demo → slide only
**Never cut:** skill states + evidence drawer, Mock Drive + report, learning path → new proof, eligibility with reasons/appeal, approvals queue, audit log, fairness check, recruiter search with reasons.
