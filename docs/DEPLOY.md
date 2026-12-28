# Deploying Placify (Vercel + Supabase)

## 1. Supabase

1. Create the project, then link it and apply every migration:
   ```bash
   npx supabase link --project-ref <ref>
   npx supabase db push --linked --yes   # supabase/migrations/0001 … 0020
   npm run db:types
   ```
2. Seed the demo and check it: `npm run reset:demo`. This seeds the demo, then runs `demo:check`.
3. **Auth → URL Configuration**:
   - **Site URL**: your production URL, e.g. `https://placify.example.app`.
   - **Redirect URLs** (allow-list), for production and for each preview domain you use:
     - `https://placify.example.app/login`
     - `https://placify.example.app/login?confirmed=1`: staff/recruiter invite links (`src/lib/accounts.ts`)
     - `https://placify.example.app/auth/callback**`: GitHub OAuth sign-in and account linking (`?next=…`)
     - `http://localhost:3000/**`: local development
4. **Auth → Providers → GitHub** (optional): set the OAuth app's callback to `https://<ref>.supabase.co/auth/v1/callback`.
5. **Storage**: the private `evidence` bucket is created by migration 0008. Nothing to click.

## 2. Vercel

Import the repo (framework: Next.js; build: `npm run build`). Add these **Environment Variables** (Production, plus Preview if you use it):

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **Secret.** Server only; an ESLint rule stops `.tsx` files from importing the admin client |
| `GEMINI_API_KEY` | yes | Secret. Google AI Studio |
| `GEMINI_MODEL` | no | Default `gemini-3.5-flash-lite` |
| `GITHUB_TOKEN` | yes | A PAT used for public GitHub API reads |
| `APP_URL` | yes | The production URL, no trailing slash. Used in mail links and invite links |
| `CRON_SECRET` | yes | A long random string. Vercel Cron sends it as `Authorization: Bearer …`; without it every cron returns 503 |
| `DEMO_PASSWORD` | for the demo | The password the seed gives every demo account |
| `DEMO_FREEZE` | for the demo | `1` = only the scripted demo actions can write; every other write returns **423** (`src/lib/engines/demo-freeze.ts`). `0` or unset = off |
| `RESEND_API_KEY` + `MAIL_FROM` | no | Real email. Without them mail is only recorded in `outbox`. Mail to demo domains (`.demo`, `.invalid`, `.test`, `example.*`) is never delivered |
| `SMTP_USER` + `SMTP_PASS` (+ `SMTP_HOST`, `SMTP_PORT`) | no | Used instead of Resend when Resend isn't set. **Student sign-up needs one of the two**: it emails a one-time code, and returns 503 in production without a mail provider |
| `GITHUB_CLIENT_ID` + `GITHUB_CLIENT_SECRET` | no | GitHub OAuth (account linking) |
| `JUDGE0_URL` + `JUDGE0_KEY` | no | Code runner for the mock coding round. Without them the live site uses Vercel Sandbox, which needs no key (Hobby: 5,000 runs a month, 10 at once) |
| `ADZUNA_APP_ID` + `ADZUNA_APP_KEY` | no | Live job-demand feed for the market scan. Seeded trends are used without it |
| `HERO_GITHUB_USERNAME`, `HERO_LEETCODE_USERNAME`, `HERO_CODEFORCES_HANDLE` | seed only | Only `npm run seed` reads these; you don't need them on Vercel |
| `SUPABASE_DB_URL` | tests only | Used by `test:rls`, `test:all` and scratch SQL; you don't need it on Vercel |

**Region:** `vercel.json` pins the functions to `hnd1` (Tokyo) because the Supabase project is in `ap-northeast-1`. Every request makes several database calls, and from the default US region each one crossed the world (a student dashboard took ~4 s). If the Supabase project is ever recreated in another region, change `regions` to the nearest Vercel region.

A value that starts with `your-` counts as unset (`src/lib/env.ts`). The app fails fast at boot if a required variable is missing.

## 3. Crons

`vercel.json` schedules five **daily** crons, which the Hobby plan allows. Times are UTC; 20:30–22:30 UTC is 02:00–04:00 IST.

| Path | UTC | What it does | Why a re-run is safe |
|---|---|---|---|
| `/api/cron/expire` | 20:30 | Verified skills older than 12 months → expired; warns students 30 days ahead | Set-based; each warning is sent once per skill per expiry date |
| `/api/cron/sync` | 21:00 | Re-syncs up to 25 consented sources that weren't synced in the last 24 h | Only picks stale sources |
| `/api/cron/market` | 21:30 | Adzuna refresh (if keys are set), then a skill-gap scan for every college's final year | Upserts trends; alerts at most once per skill per 7 days |
| `/api/cron/outbox` | 22:00 | Delivers queued mail (50 per run, 20/min per college) | Touches only `queued` rows |
| `/api/cron/audit-verify` | 22:30 | Re-verifies every audit hash chain; alerts officers on a break | Read-only; alerts once per broken entry |

To trigger one by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/outbox`.

## 4. Before a demo

```bash
npm run reset:demo        # reseed, then demo:check (PASS/FAIL table, exit 1 on any FAIL)
```
Then set `DEMO_FREEZE=1` on the deployment and redeploy, so the env var takes effect. Follow `docs/DEMO.md`. Afterwards, run `npm run reset:demo` again.

## 5. Security notes

- **Headers**: every response carries the security headers from `next.config.ts` (nosniff, X-Frame-Options DENY, HSTS, Referrer-Policy, Permissions-Policy). API routes also get a deny-all CSP, except the Overleaf hand-off page. The frontend owns any page CSP.
- **Rate limits**: per user, defined in `src/lib/accounts.ts` `LIMITS`. LLM budgets count real model calls only; cache hits are free. Exports, recruiter search and resume downloads are capped. Every 429 carries `Retry-After`.
- **Shared database**: `test:api` and `test:all` write and then clean up test rows. Never point them at a production database that has real students.
