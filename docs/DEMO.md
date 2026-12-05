# Demo script (about 7 minutes)

All accounts use the password in `DEMO_PASSWORD` (default `Quasar@2026`). The routes are listed so the person driving the demo can show the API if the UI isn't ready.

| Login | Role | Used in |
|---|---|---|
| `rahul@sie.demo` | student (the hero), Sanghvi Institute of Engineering (SIE), CSE 2027 | steps 1–2 |
| `officer@sie.demo` | placement officer, SIE | steps 3–5, 7 |
| `recruiter@nimbus.demo` | recruiter, Frappe | step 6 |
| `univ@mtu.demo` | university admin | step 7 |
| `officer@wit.demo` | officer at College B (WIT) | step 7 (isolation) |
| `admin@sie.demo`, `coord.cse@sie.demo` | college admin, CSE department coordinator | optional |

**Never use `apitest@sie.demo` on stage**: it belongs to the test suite.

## Before you start (5 min)

```bash
npm run reset:demo     # reseed + demo:check; every row must be ✅
```
- Set `DEMO_FREEZE=1` on the deployment. Only the actions below can then write; anything else returns 423 and the demo data stays intact.
- `demo:check` also warms the slow first loads: the heatmap's AI summary and the route compiles.

Expected starting state, all checked by `demo:check`:
- **Rahul**:
  - ZS Associates: **ineligible, "CGPA 7.4 < 7.5 (rule v2)"**, no appeal.
  - Skills: **SQL verified**, **Docker claimed**.
  - Mock report: weak on Docker and problem-solving.
- **Jio Star – Analyst**: the gender impact ratio is **0.54**, so it is flagged.
- **Workshops**: SQL Bootcamp, 60% → 25% of CSE-2027 missing SQL.
- **Approvals**: at least 3 pending.

## 1. Problem (30 s)
Placement data today lives in Excel files and PDF resumes. Nobody can tell whether a claimed skill is real, or whether a shortlist was fair.

## 2. Student: Rahul (2 min), `rahul@sie.demo`
1. **Skills** (`GET /api/students/me/skills`): Python and SQL are **Verified**, each linked to its evidence (GitHub repos, LeetCode). **Docker** is only **Claimed**. Open a verified skill to show the "why" (`GET /api/students/me/skills/sql`).
2. **Sources**: GitHub, LeetCode and Codeforces are connected and owner-verified. Turn a consent toggle off and back on (`PATCH /api/students/me/sources/:type`).
3. **Gap and target role**: Backend Developer (`GET /api/students/me/gap`).
4. **Mock drive report** (`GET /api/students/me/mock`): weak on **Docker** (interview 35%).
5. **Learning path** (`GET /api/students/me/path`): the first node is Docker, with a "Containerise a project (Dockerfile)" task. The repo is `../docker-api-demo` (a tiny Express API, already pushed **without** a Dockerfile; setup in its README):
   1. Submit its URL on the task: **422 "No Dockerfile found"**. Docker is still Claimed.
   2. **Live push.** Split `LIVE_PUSH_DOCKERFILE.txt` into `Dockerfile` and `.dockerignore`, then commit and push (the exact commands are in its README).
   3. Submit the URL again (`POST /api/students/me/path/tasks/:id/complete {repo_url}`): **Docker turns Verified** live.
   - Alternative: the Docker quiz (`POST /api/students/me/quiz/start {skill: "docker"}`, then submit). A score of 80% or more verifies it.
6. **Drives** (`GET /api/students/me/drives`): Frappe is eligible, with the reason. **ZS Associates is ineligible: "CGPA 7.4 < 7.5 (rule v2)"**. File an appeal (`POST /api/students/me/appeals`).
7. **Resume**: download the PDF (`/api/students/me/resume.pdf`, verified skills only, no email), or *Open in Overleaf*.

## 3. Officer: insight (1.5 min), `officer@sie.demo`
1. **KPIs** (`/api/officer/kpis`): placement rate, verified-skill coverage, gap closure, shortlist → offer, median days to shortlist. Each KPI shows its definition.
2. **Heatmap** (`/api/officer/heatmap`): **SQL is the most-demanded skill** in this college's JDs, yet only about half of CSE-2027 have it Verified. The AI summary suggests interventions. The SQL Bootcamp went from 60% → 25% of the batch missing SQL.
3. **Market scan** (`POST /api/officer/market/scan {batch: 2027}`): the **Docker** alert, demand far above verified supply.
4. **At-risk** (`POST /api/officer/risk/run`): the forecast lands in the **approval queue**. Approve it (`POST /api/approvals/:id/decide`); only then are the students notified.

## 4. Officer: drive with fairness and audit (1.5 min)
1. **JD upload** (`POST /api/officer/jds`) → batch match (`GET /api/officer/jds/:id/batch-match`).
2. **AI shortlist** for Frappe (`POST /api/officer/drives/:id/propose-shortlist`): a pending approval, ranked with reasons. Approve it.
3. **Fairness** for Jio Star – Analyst (`GET /api/officer/fairness?drive_id=…`): the **gender impact ratio is 0.54**, flagged red, with a p-value. Acknowledge the fairness review in the queue.
4. **Appeals inbox**: resolve Rahul's appeal (`POST /api/officer/appeals/:id/resolve`). His ZS Associates card updates.
5. **Audit log** (`GET /api/audit`, then `GET /api/audit/verify`): the chain shows ✅. Every step above is in it.

## 5. Officer: company invites (1 min)
1. **Invite companies** (`POST /api/officer/invites/send {company_ids:[…]}`): each company gets a unique link. Mail lands in the outbox; demo addresses are never delivered.
2. Open the link as the company (`GET /api/public/invites/:token`). It shows only clash-free weekdays: drives, workshops and holidays are excluded. Accept with two dates, one of them clashing (`POST …/respond`).
3. The **scheduler agent** proposes the clash-free date as a `slot_allocation` approval. Approve it: a **draft drive** appears on the calendar (`GET /api/calendar`) and the company's confirmation mail carries an `.ics`.
4. Optional: paste a company's email reply into **Parse reply** (`POST /api/officer/invites/parse-reply`). You get an editable draft; nothing is saved until you apply it.

## 6. Recruiter (30 s), `recruiter@nimbus.demo`
1. **Search** for students with verified SQL and Python (`GET /api/recruiter/search?skills=sql,python`). The results come with match %, a "why" and public evidence. It only shows students who consented to share with Frappe. Gender, category and contact details are never shown; filtering on gender returns 400.
2. Open a profile (`GET /api/recruiter/students/:id`). The view is logged on the student's privacy page.
3. Propose a shortlist (`POST /api/recruiter/drives/:id/shortlist`). It goes to the officer's approval queue.

## 7. Close (30 s)
1. **NAAC/NIRF export** (`/api/officer/export/naac.xlsx`): criteria 5.2.1–5.2.3, NIRF graduate outcomes, and an evidence sheet with an audit hash for every offer.
2. **Isolation**: sign in as `officer@wit.demo`. SIE's students and drives are invisible, and SIE ids return 404.
3. **University roll-up** as `univ@mtu.demo` (`/api/university/rollup`).

> "Other tools run the drives and the tests. Placify shows **why** a student qualifies, whether the skill is **real**, and whether the shortlist was **fair**."

## After the demo
```bash
npm run reset:demo
```
