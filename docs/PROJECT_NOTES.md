# Placify: Project Notes

Simple notes on how Placify works, plus questions and answers for the hackathon panel.
Checked against the code on 26 Dec 2026.

**Contents**
1. [What Placify is](#1-what-placify-is)
2. [Architecture](#2-architecture)
3. [The agents](#3-the-agents)
4. [Backend structure](#4-backend-structure)
5. [Database structure](#5-database-structure)
6. [Tech stack and tools](#6-tech-stack-and-tools)
7. [Questions we asked while preparing](#7-questions-we-asked-while-preparing)
8. [Questions the panel may ask](#8-questions-the-panel-may-ask)
9. [Known gaps](#9-known-gaps)

---

## 1. What Placify is

Placify helps a college's Training & Placement (T&P) cell run placements using **proof instead of resume claims**.

- **Students** connect GitHub, LeetCode, certificates and so on. Placify checks the proof and marks each skill as Claimed, Verified or Expired.
- **Officers** run drives, see who is eligible and why, and approve or reject what the AI suggests.
- **Recruiters and university admins** have backend APIs, but no screens yet.

**Main idea:** agents suggest, a person decides, and actions are recorded.

---

## 2. Architecture

Placify is one Next.js app (screens and backend together) with one Supabase database.

```mermaid
flowchart LR
  U[Student and officer screens] --> API[Backend API routes]
  API --> ENG[Engines: rules and scoring]
  API --> AG[Agents: make proposals]
  API --> CON[Connectors: fetch outside data]
  CON --> EXT[GitHub, LeetCode, Codeforces, Credly, Coursera]
  AG --> GEM[Gemini, only where text must be read or written]
  ENG --> DB[(Supabase database)]
  AG --> DB
  CON --> DB
  CRON[Daily jobs] --> API
```

**The main flow**

1. A student gives consent and connects a source.
2. A connector fetches the data and saves it as **evidence**.
3. The verification engine turns evidence into **skills**, each with a reason, a confidence score and an expiry date.
4. Skills feed the learning path, job matching, shortlists, risk scores and skill gap reports.
5. Agents put their suggestions in the **Approvals** queue.
6. An officer approves, edits or rejects. Only then does anything happen to a student.
7. The action is written to the **audit log**.

---

## 3. The agents

Most of our agents use **clear rules and formulas**, not an AI chatbot. Gemini is used only for reading or writing text.

### Agents that need an officer's approval

| Agent | Data it takes | What it does | Where the result goes |
|---|---|---|---|
| **Shortlist** | Applicants' verified skills and the job description (JD) | Ranks applicants by match score, with reasons | Approvals. Approved students move to Shortlisted and are told |
| **Risk** | CGPA, backlogs, skills, mocks, learning path, activity, past shortlists | Predicts the chance of placement and gives the top 3 reasons | Approvals. Only approved students are notified |
| **Fairness** | Who was eligible, shortlisted and offered | Compares selection rates between groups and flags big differences | Approvals, for the officer to acknowledge. It never changes a selection |
| **Scheduler** | A company's preferred dates and the college calendar | Picks a date with no clash | Approvals. Approval creates a draft drive |

### Agents that help directly

| Agent | Data it takes | What it does | Where the result goes | Gemini? |
|---|---|---|---|---|
| **Profile and verification** | Evidence from connected sources, quizzes, mocks and mentors | Decides if each skill is Claimed, Verified or Expired | Student's skill profile | No |
| **JD reader** | JD text or PDF | Pulls out skills, CGPA limit, branches and package; suggests an eligibility rule | Saved with the JD. The officer chooses whether to use the rule | Yes |
| **Skill gap** | JDs, market trends, verified skills of the batch | Finds skills that are in demand but few students have | Alerts and workshop ideas for officers | No |
| **Learning path** | Missing skills, weak mock topics, target role, market trends | Picks up to 8 skills and orders them, basics first | Student's task list | No |
| **Interview grader** | Student's answer, ideal points and marking guide | Scores 0 to 3 and gives feedback | Mock report | Yes |
| **Quiz writer** | Skill name | Writes 15 questions if the skill has fewer than 10 | Saved question bank | Yes |

### Three formulas worth knowing

- **Match score** = weight of required skills that are *verified* ÷ weight of all required skills. Claimed skills add nothing.
- **Skill demand** = 50% our college's recent JDs + 30% Adzuna job ads + 20% market trend. If one source is missing, the others share its weight.
- **Fairness flag** = a group's selection rate is below 80% of the best group's rate (the "four-fifths rule").

---

## 4. Backend structure

| Folder | What it holds |
|---|---|
| `src/app/api/` | 119 API route files. They check login, role and input, then call the logic below |
| `src/lib/engines/` | Pure rules and maths: verification, eligibility, matching, risk, fairness, mock marking |
| `src/lib/agents/` | JD reader and shortlist agent. Other agents are in `src/lib/` (`risk.ts`, `market.ts`, `fairness.ts`, `invites.ts`) |
| `src/lib/connectors/` | Code that fetches GitHub, LeetCode and other data, and reads PDFs |
| `src/lib/llm.ts` | The only place that calls Gemini. Checks the answer's format, retries and saves responses for reuse |
| `src/lib/approvals.ts`, `audit.ts` | The approval queue and the audit log |
| `data/` | Skill list (169), 8 job roles, study links, question banks |
| `ml/` | Risk model and its training data |

**Path of one request:** screen → API route → check login and role → check input → engine or agent → database → audit log → reply.

**Daily jobs (India time)**

| Time | Job |
|---|---|
| 2:00 AM | Mark old skills as expired and warn students 30 days before expiry |
| 2:30 AM | Refresh up to 25 connected sources |
| 3:00 AM | Scan for skill gaps |
| 3:30 AM | Send waiting emails, if email is set up |
| 4:00 AM | Check that the audit log has not been changed |

---

## 5. Database structure

Supabase Postgres, with 41 tables across the migrations. The main groups:

| Group | Main tables | What they store |
|---|---|---|
| **People and colleges** | `universities`, `colleges`, `profiles`, `students`, `recruiters` | Accounts, roles, CGPA, branch, batch |
| **Proof and skills** | `sources`, `evidence`, `skills`, `student_skills`, `skill_state_history`, `removed_skills` | Connected accounts, proof, skill status and its history |
| **Practice** | `questions`, `question_secrets`, `quiz_attempts`, `mock_attempts`, `learning_paths`, `path_tasks` | Questions, answer keys (kept separately), attempts, tasks |
| **Drives** | `companies`, `jds`, `invites`, `drives`, `eligibility_rules`, `eligibility_decisions`, `appeals`, `applications`, `offers` | The hiring process from invite to offer |
| **Agents and insights** | `approvals`, `risk_scores`, `market_trends`, `workshops` | Suggestions, predictions, demand data |
| **Trust and privacy** | `audit_log`, `share_consents`, `profile_views`, `recruiter_access` | Who did what, who can see what |
| **System** | `notifications`, `outbox`, `email_templates`, `llm_cache`, `http_cache`, `rate_limits` | Messages, saved responses, usage limits |

**How the main tables connect**

```mermaid
flowchart LR
  students --> sources --> evidence --> student_skills
  companies --> jds --> drives
  drives --> eligibility_rules --> eligibility_decisions
  students --> eligibility_decisions --> appeals
  students --> applications --> offers
  drives --> applications
```

**How data is kept safe**
- **Colleges are separated by the database.** Tenant tables carry a `college_id`, and row-level security (RLS) stops one college reading another's data.
- **Answer keys are in a separate table** that students cannot read.
- **The audit log is a hash chain.** Each entry includes the hash of the one before it, so a changed entry can be detected.
- **Rules are versioned.** An old eligibility decision still shows the rule used at that time.

---

## 6. Tech stack and tools

| Part | Tech or tool | Used for |
|---|---|---|
| **Frontend** | Next.js 16.5, React 19, TypeScript | Screens |
| **Styling and motion** | CSS Modules, GSAP | Design and landing page animation |
| **Backend** | Next.js API routes | All server logic |
| **Input checks** | Zod | Checks user input and Gemini's replies |
| **Database** | Supabase Postgres with RLS | Data, with colleges kept separate |
| **Login and files** | Supabase Auth and Storage, GitHub OAuth | Sign-in, linking GitHub, uploaded certificates |
| **AI** | Google Gemini (default `gemini-3.5-flash-lite`) | Reading JDs and PDFs, grading answers, writing questions and summaries |
| **Risk model** | Logistic regression written in TypeScript | Placement prediction with reasons |
| **Profile data** | GitHub REST API, LeetCode GraphQL, Codeforces API, Credly, Coursera pages | Proof of skills |
| **Reading files** | pdf-parse, JSZip, PapaParse | Resume PDFs, LinkedIn ZIP and CSV files |
| **Making files** | PDFKit, SheetJS (xlsx) | PDF resumes and Excel reports |
| **Code runner** | Vercel Sandbox (Judge0 optional) | Runs student code in the mock drive, each run in its own isolated machine |
| **Job market data** | Adzuna API | Live job ads (*not set up on the live site*) |
| **Email** | Resend or SMTP (Nodemailer) | Sending mail (*not set up on the live site*) |
| **Testing** | Vitest, SQL tests, API test script | Checking logic, college separation and APIs |
| **Hosting** | Vercel, with Vercel Cron | Live site and daily jobs |
| **Demo data** | Faker, plus `npm run demo:extras` | Made-up students and companies, sample uploads, old job descriptions, risk scores |

---

## 7. Questions we asked while preparing

### Q1. What creates the quiz and mock questions? Are they different each time?

- **Skill quiz:** 15 questions in 10 minutes, in the same exam mode as the mock drive. Questions come from saved ones the student hasn't seen; when fewer than 15 are left, **Gemini writes 20 more** and all students share them.
- **Mock drive:** 30 aptitude (from 150), 2 coding (from 12) and 5 interview questions (from 120, 15 per role).
- **Different each time?** Partly. Questions are random and avoid the **previous attempt only**.
- **Is there a count of unique attempts?** No. In practice:
  - Gemini-written quiz: only the 1st attempt is fully new. The 2nd has 5 new and 5 repeated.
  - Aptitude: the first 2 attempts share no questions.
  - Mock coding and interview: the same, if both mocks are for the same role. The exception is data scientist coding, which has only 3 problems, so one repeats.

### Q2. Are the questions from real interviews?

**No.** Gemini writes from its general knowledge and is not connected to any interview website. The fixed question banks have no source recorded either; our build plan had an AI coding tool write them in the *style* of campus tests.

**What to say:** "The questions are AI-written in campus-placement style, not taken from real interviews. Colleges can also add their own."

### Q3. How do we fetch GitHub, LeetCode and other data, and read resumes?

- **GitHub:** official API. Up to 12 recent public repos, without forks.
- **LeetCode:** its public GraphQL endpoint. **Codeforces:** its official API.
- **Credly and Coursera:** public badge data and certificate pages, with the name matched to the student.
- **LinkedIn:** no live fetching. The student uploads their data ZIP or profile PDF.
- **Resume:** `pdf-parse` takes out the text, Gemini arranges it into fields, and the skills are added as **Claimed only**. Scanned PDFs don't work.

### Q4. How is a student's commit history used?

It checks whether the work was done over time. We read only commit **dates**, not messages or code changes.

| Commit history in a repo | Result |
|---|---|
| 3 or more commits on 2 or more days | Can verify the skill (confidence 0.6 to 0.7) |
| Less than that | Does not verify it (0.4) |
| 1 or 2 commits with a lot of code | Does not verify it, and adds a note asking for a walkthrough |
| GitHub account not proven to be theirs | Only 0.2 |

The last commit date also starts the 12-month validity period, and steadier repos rank higher in the resume builder.

### Q5. What can the officer do, and where does the data come from?

| Section | What it is for | Data from |
|---|---|---|
| **Overview** | What needs attention today | All other sections |
| **Approvals** * | Decide on agent suggestions | Agents |
| **Appeals** | Answer students who were marked not eligible | Students and eligibility decisions |
| **Evidence checks** | Accept or reject certificates | Student uploads |
| **Drives** | Create, publish and run drives, record offers | Officer input and applications |
| **Companies and JDs** | Add a JD, see who fits, invite a recruiter | Company records and the JD reader |
| **Students** | Search, view skills, check academics, assign mentors, allow a student one-time access to edit on-file details (only if they asked from their Profile) | Student profiles |
| **Skill gaps** | See missing skills, plan workshops | JDs, market trends, learning paths |
| **At-risk students** | See who may need help and why | Risk model |
| **Fairness** * | Compare selection rates | Drive results |
| **Audit log** * | See who did what | Recorded automatically |
| **Reports** | Placement figures, NAAC/NIRF Excel file | Offers and outcomes |

\* Hidden from department coordinators, who see only their own department.

---

## 8. Questions the panel may ask

### About the idea

**1. How is this different from existing placement portals?**
Portals manage drives and tests. Placify adds trust: each verified skill links to its proof, each eligibility decision shows its reason, and AI suggestions wait for a person.

**2. Who would use and pay for it?**
Colleges and universities would be the customers, because it saves the T&P cell's time and prepares NAAC/NIRF figures. Pricing is not decided or tested yet.

**3. What is really "agentic" here?**
Agents collect data, analyse it, prepare an action with reasons and send it for approval. After approval, the system carries out the action. They work in fixed steps, not as free-roaming chatbots. We chose this because placement decisions must be predictable and explainable.

### About AI and fairness

**4. Why not let Gemini rank the students?**
Its answer could change each time and would be hard to explain. Our match score is a formula, so the same data gives the same rank and a clear reason.

**5. What if Gemini gives a wrong answer?**
Its reply must match a fixed format or it is retried. It never shortlists, rejects or decides eligibility. An officer reviews a suggested rule before using it. Interview grading and quiz answer keys can still contain mistakes, and a passed quiz or mock can verify a skill, so human review there is a next step.

**6. How accurate is the risk model?**
On test data it had 82% accuracy and an AUC of 0.78 (0.5 is guessing, 1 is perfect). But this is **synthetic data** (720 rows to train, 180 to test), so it shows that the method works, not real-world accuracy. We would retrain it on a college's real history.

**7. How do you explain a risk score? Do you use SHAP?**
We don't need SHAP. In logistic regression, each factor's effect is its weight × the student's value. We show the three factors that lower the score most.

**8. How do you avoid bias?**
Gender and category are never used in matching or risk scores. They are used only in group-level fairness checks, with the student's consent. Groups under 10 students are not judged. A flag asks for a review; it is not proof of discrimination.

### About trust and security

**9. Can a student cheat?**
We make it harder. Students must prove they own their accounts, forks don't count, bulk uploads don't verify a skill, and answers are checked on the server. It is not cheat-proof: someone could copy code slowly over many days or get help in a quiz. We don't have proctoring yet.

**10. How do you protect student data?**
Each source needs separate consent. Turning it off deletes the evidence collected from it. The database keeps colleges apart, and we don't store phone or email from resumes as extracted fields. One thing to be open about: resume text is sent to Gemini for reading.

**11. Is the audit log really tamper-proof?**
It is tamper-**evident**. The database blocks edits and deletes, and the hash chain shows if an entry was changed. Someone with full database control could rebuild the whole chain, so a next step is saving the latest hash outside our system.

### About scale and technology

**12. Can it handle many colleges?**
The design supports it: every college uses the same app with its data kept separate, and responses are cached. We have not done a large load test. The first limits would be the daily sync (25 sources a day) and outside API limits, so we would add a job queue.

**13. What happens if GitHub, LeetCode or Gemini is down?**
Saved skills stay as they are, because they are in our database. A failed sync shows an error and can be retried. A cached Gemini reply is reused if the same request was made before; otherwise that AI feature is unavailable until Gemini is back.

**14. Why Next.js and Supabase?**
Next.js keeps screens and backend in one project, which is quick for a small team. Supabase gives us the database, login, file storage and row-level security together.

**15. What was the hardest part?**
*Answer this from your own experience.* Good topics: deciding what counts as proof, keeping each college's data separate, or explaining each decision in simple words.

**16. What will you build next?**
1. A pilot with one college, and retraining the risk model on its data.
2. Email and Adzuna on the live site.
3. Screens for recruiters, university admins and question review.
4. More questions and basic proctoring.

---

## 9. Known gaps

Know these before presenting, so no question is a surprise.

- **The coding round uses Vercel Sandbox's free plan** on the live site: 5,000 runs a month and 10 at the same time. The first C, C++ or Java run takes about a minute.
- **Emails are recorded but not sent** on the live site. In-app notifications don't depend on email.
- **Adzuna is not set up**, so skill demand uses our JDs and stored trend data.
- **No screens** for recruiters, university admins, question review or company invites. The APIs exist.
- **Gemini-written quiz questions go live without approval.**
- **LeetCode's endpoint is not an official, documented API**, so it could change without notice.
- **CGPA and backlogs are not pulled from a college system.** Staff check them by hand.
- **All demo students and companies are made up.**
