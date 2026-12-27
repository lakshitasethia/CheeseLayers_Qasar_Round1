import { z } from "zod";

const optional = z.string().min(1).optional();

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  GEMINI_API_KEY: z.string().min(1),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GITHUB_TOKEN: z.string().min(1),
  APP_URL: z.url().default("http://localhost:3000"),

  // Optional integrations — features degrade gracefully when missing.
  GITHUB_CLIENT_ID: optional,
  GITHUB_CLIENT_SECRET: optional,
  JUDGE0_URL: z.url().optional(),
  JUDGE0_KEY: optional,
  RESEND_API_KEY: optional,
  MAIL_FROM: optional,
  // SMTP, e.g. a Gmail account with an App Password (used when Resend isn't configured).
  SMTP_HOST: z.string().min(1).default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  ADZUNA_APP_ID: optional,
  ADZUNA_APP_KEY: optional,
  HERO_GITHUB_USERNAME: optional,
  HERO_LEETCODE_USERNAME: optional,
  HERO_CODEFORCES_HANDLE: optional,
  SUPABASE_DB_URL: optional,
  CRON_SECRET: optional,
  DEMO_PASSWORD: z.string().min(1).default("Quasar@2026"),
  /** "1" = demo mode: writes outside the scripted demo actions get 423 (src/lib/engines/demo-freeze.ts). */
  DEMO_FREEZE: z.enum(["0", "1"]).optional(),
});

// Placeholders in .env.example all start with "your-". Treat those, and empty
// strings, as unset so a half-filled .env.local never counts as configured.
const isPlaceholder = (v: string | undefined) =>
  v === undefined || v.trim() === "" || v.trim().startsWith("your-");

const raw = Object.fromEntries(
  Object.entries(process.env).filter(([, v]) => !isPlaceholder(v)),
);

const parsed = schema.safeParse(raw);
if (!parsed.success) {
  const lines = parsed.error.issues.map(
    (i) => `  - ${i.path.join(".")}: ${i.message}`,
  );
  throw new Error(
    `Invalid or missing environment variables (see .env.example):\n${lines.join("\n")}`,
  );
}

export const env = parsed.data;

// An integration counts as configured only when every one of its vars is set
// (placeholders were already stripped above).
const all = (...vals: (string | undefined)[]) => vals.every((v) => v !== undefined);

export const integrations = {
  githubOAuth: all(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET),
  judge0: all(env.JUDGE0_URL, env.JUDGE0_KEY),
  resend: all(env.RESEND_API_KEY, env.MAIL_FROM),
  smtp: all(env.SMTP_USER, env.SMTP_PASS),
  adzuna: all(env.ADZUNA_APP_ID, env.ADZUNA_APP_KEY),
};

/** What runs student code (src/lib/judge0.ts). Vercel sets VERCEL=1 in its builds and functions. */
export const codeRunner = integrations.judge0 ? "judge0" : process.env.VERCEL ? "vercel-sandbox" : process.env.NODE_ENV === "production" ? "none" : "local-dev";
