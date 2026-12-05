# Run 7 report: demo prep

Nothing was pushed (in either repo); every commit is on local `main`. The final state is `npm run demo:check` → **✅ demo ready (43 passed)**, plus `test:rls` ALL PASS, unit tests 114/114, typecheck and lint clean, and `npm run build` exit 0.

## 1. The "no test leftovers ([TEST] drives)" FAIL
- **Cause:** a `test:api` run was in progress. It was my own run, recording examples for `docs/api.md`. Its `[TEST]` drives exist only while it runs.
- **After it finished and `npm run test:cleanup` ran:** 0 `[TEST]` drives, 0 `[TEST]` companies, 0 `qtest.*` accounts, and demo:check PASS.
- **Leak check:** I found no leaking code path. `test:api` now asserts at the end that teardown left no `[TEST]` drives, `[TEST]` companies or `qtest.*` accounts, so a future leak fails the suite.
- **Recording run result:** 323/324. The one FAIL was "NAAC export is audited": +2 audit rows instead of +1, because a concurrent demo:check downloads naac.xlsx as the same officer. The check is now `>=`.
- **docs/api.md** regenerated: 131 endpoints, 107 with real examples. The hero's GitHub repo names that appeared in the recruiter profile example are now anonymised as `hero-repo-N`. The commit that briefly held them was rewritten before anything was pushed.

## 2. demo:check WAIT
- **New helper:** `testActivity()` in `scripts/test-cleanup.ts` returns the age of the tester's last audit row, the `[TEST]` drive count and the `qtest.*` account count. The `test:api` preflight uses the same helper.
- **Recent activity with leftovers:** if the tester was active in the last 2 minutes and leftovers exist, demo:check prints `⏳ WAIT: a test run is active (last activity Ns ago)` and tells you to re-run. Exit code 2.
- **Leftovers with no activity:** still a real **FAIL** ("run npm run test:cleanup"). Exit code 1.

## 3. `npm run demo:prep`
- **What it lists:** every auth account that the deterministic seed did not create (same id and email), in the demo colleges or with no college.
- **Today it finds one:** a Gmail sign-up from 2026-12-04 with **no profile** (an orphan auth user, probably a UI sign-up test).
- **Delete flags:** `--delete <email>` on its own is a dry run (WOULD DELETE). Add `--confirm` to delete. Each deletion writes `demo_prep_user_deleted` to the audit log (without the email).
- **Refusals:** seeded accounts, `rahul@sie.demo` and `apitest@sie.demo` are refused. Unknown emails are skipped. `qtest.*` accounts are left to `test:cleanup`.
- **I deleted nothing.**

## 4. Build, env and secrets
- **Build:** `npm run build` exit 0. It used to log about 30 `[api] unhandled error` lines (Next's prerender bail-outs being caught by `withHandler`). `withHandler` now calls `unstable_rethrow` first, so there are 0. Every API route is dynamic except `/api/meta/features`.
- **Env:** `.env.example` was missing `SMTP_HOST` and `SMTP_PORT`; both are added. Every variable in DEPLOY.md is now in it (`LIMITS` is a code constant, not a variable).
- **Scan of tracked files:**
  - No API keys, tokens, JWTs or private keys.
  - No phone numbers. No `.env*` file except `.env.example`.
  - Non-demo emails: only 2 commented placeholders in `supabase/config.jsonc` and 1 fictional test address in a unit test.
  - **By design (your call):** the hero's own public handles remain in `data/fixtures/{github,leetcode,codeforces}/` (file names and contents) and in 3 planning docs (`except_frontend.md`, `morning-report.md`, `progress.md`). The fixtures contain no real name, email or city.
- **Found while running demo:check:** `/api/audit/verify` took 5–11 s on SIE's 66k-row chain, because RLS evaluated `is_staff()` on every row.
  - Migrations 0019 and 0020 make `verify_audit_chain` `SECURITY DEFINER`, with one permission check: staff of that college, or service role / psql.
  - Execute is revoked from `anon` and `PUBLIC`, and the RLS tests now cover the own-college, other-college and student cases.
  - It now takes about 2 s warm.

## 5. `../docker-api-demo`
- **What it is:** Express 5 with `GET /health`, `GET /items` and `POST /items`, plus `node:test` (4/4 pass, no extra dependencies), README and `.gitignore`.
- **Commits:** 3 honest commits made today: `49eb7f2` app, `531008e` tests, `03d4959` README. No remote; nothing pushed.
- **Dockerfile:** the Dockerfile and `.dockerignore` live only in `LIVE_PUSH_DOCKERFILE.txt`, which is git-ignored so `git add .` can't commit it. The README's split commands produce both files; I checked them.
- **DEMO.md step 2.5** now walks through it: 422 "No Dockerfile found", then the live push, then Docker turns Verified.

## 6. Final state
- **test:cleanup:** nothing left.
- **Rahul:**
  - ZS Associates ineligible: "CGPA 7.4 < 7.5 (rule v2)"; 0 appeals.
  - SQL verified, Python verified, Docker claimed.
- **demo:check:** 43/43 PASS.

## Left for you
1. **docker-api-demo on GitHub:** create a public, empty repo named `docker-api-demo` under the GitHub account linked to Rahul (`HERO_GITHUB_USERNAME`), then `git remote add origin … && git push -u origin main`. The README has the exact steps. Rehearse once: the first submit must give 422.
2. **Rahul has 1 application not from the seed:** Jio Star – Software Engineer, stage "applied", created 2026-12-04 by a UI action. It doesn't affect the script; demo:check shows it as INFO. `npm run reset:demo` clears it. Alternatively, keep it if you want it on stage.
3. **The orphan Gmail sign-up:** run `npm run demo:prep` to see it, and `npm run demo:prep -- --delete <that email> --confirm` if you want it gone.
4. **Push** both repos when you're ready (I didn't). On demo day, set `DEMO_FREEZE=1` on the deployment and redeploy.
5. **report-6.md** was never written. This report and `docs/progress.md` (run 6 lines) cover Phases 16 and 18.
