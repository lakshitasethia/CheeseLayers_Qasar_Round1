import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { frozen } from "@/lib/engines/demo-freeze";
import { ZodError, type z } from "zod";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { ConnectorError } from "@/lib/connectors/http";
import { createUserClient, getBearerToken } from "@/lib/supabase/server";
import { isRole, type Role } from "@/types/roles";

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export type ApiBody<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: { message: string; details?: unknown };
};

export const ok = <T>(data: T, status = 200) =>
  NextResponse.json<ApiBody<T>>({ ok: true, data }, { status });

export const fail = (message: string, status: number, details?: unknown) =>
  NextResponse.json<ApiBody>({ ok: false, error: { message, details } }, { status });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Wraps a route handler: ZodError → 400, AppError → its status, anything else → 500. */
export function withHandler<A extends unknown[]>(
  handler: (...args: A) => Promise<Response>,
) {
  return async (...args: A): Promise<Response> => {
    try {
      // Every id-like route param (id, qid, studentId, …) must be a UUID: one consistent 400 instead of per-route 404/500s.
      const req = args[0] instanceof Request ? args[0] : null;
      if (req && process.env.DEMO_FREEZE === "1" && frozen(req.method, new URL(req.url).pathname))
        throw new AppError(423, "Demo mode is on (DEMO_FREEZE=1): this action is disabled so the demo data stays intact");
      const params = (args[1] as { params?: Promise<Record<string, string>> } | undefined)?.params;
      if (params) for (const [k, v] of Object.entries(await params)) if (/^(id|qid|\w+Id)$/.test(k) && !UUID.test(v)) throw new AppError(400, `Invalid ${k}: expected a UUID`);
      return await handler(...args);
    } catch (err) {
      unstable_rethrow(err); // Next's own control-flow errors (prerender bail-out, dynamic usage) must not become a 500
      if (err instanceof ZodError) return fail("Invalid request", 400, err.issues);
      if (err instanceof AppError) {
        const res = fail(err.message, err.status, err.details);
        const retry = (err.details as { retryAfter?: number } | undefined)?.retryAfter;
        if (err.status === 429 && retry) res.headers.set("Retry-After", String(retry));
        return res;
      }
      // Upstream (GitHub/LeetCode/…) failures: pass 400/404/422 through, everything else is a bad gateway.
      if (err instanceof ConnectorError) return fail(err.message, [400, 404, 422].includes(err.status) ? err.status : 502);
      console.error("[api] unhandled error", err);
      // Gemini refused or is overloaded (after llm.ts's own retries), on any route.
      if (err instanceof Error && err.name === "ApiError") return fail("The AI service is busy right now. Wait a minute and try again.", 503);
      return fail("Internal server error", 500);
    }
  };
}

export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new AppError(400, "Request body must be valid JSON");
  }
  return schema.parse(json); // ZodError → 400 via withHandler
}

export type Profile = {
  id: string;
  role: Role;
  college_id: string | null;
  university_id: string | null;
  dept: string | null;
  full_name: string | null;
  email: string | null;
};

export type AuthContext = {
  userId: string;
  role: Role;
  collegeId: string | null;
  universityId: string | null;
  profile: Profile;
  user: User;
  /** RLS-bound client for this user: use it for reads so the DB enforces tenant isolation. */
  db: SupabaseClient;
  /** The user's access token (for Auth endpoints that act as the user, e.g. unlinking an identity). */
  accessToken: string;
};

/**
 * Identity from app_metadata (server-set, in the JWT) cross-checked against the profiles row.
 * 401 if not signed in; 403 if there is no role/profile or the two disagree.
 */
export async function getAuthContext(): Promise<AuthContext> {
  const db = await createUserClient();
  const bearer = await getBearerToken();
  const { data, error } = await db.auth.getUser(bearer); // validates the JWT with Supabase Auth
  if (error || !data.user) throw new AppError(401, "Not authenticated");
  const user = data.user;

  const meta = user.app_metadata ?? {};
  if (!isRole(meta.role)) throw new AppError(403, "No role assigned to this account");
  const collegeId = typeof meta.college_id === "string" ? meta.college_id : null;
  const universityId = typeof meta.university_id === "string" ? meta.university_id : null;

  const { data: profile, error: profileErr } = await db
    .from("profiles")
    .select("id, role, college_id, university_id, dept, full_name, email")
    .eq("id", user.id)
    .maybeSingle<Profile>();
  if (profileErr) throw new AppError(500, "Could not load profile", profileErr.message);
  if (!profile) throw new AppError(403, "No profile for this account");
  if (profile.role !== meta.role || profile.college_id !== collegeId || profile.university_id !== universityId) {
    throw new AppError(403, "Account role/college in token and profile disagree; contact your administrator");
  }

  const accessToken = bearer ?? (await db.auth.getSession()).data.session?.access_token;
  if (!accessToken) throw new AppError(401, "Not authenticated");

  return { userId: user.id, role: meta.role, collegeId, universityId, profile, user, db, accessToken };
}

/** Same as getAuthContext but also requires a college (every non-university, non-recruiter role). */
export async function getCollegeContext(...roles: Role[]): Promise<AuthContext & { collegeId: string }> {
  const ctx = await getAuthContext();
  if (roles.length) requireRole(ctx, ...roles);
  if (!ctx.collegeId) throw new AppError(403, "This action needs a college-scoped account");
  return ctx as AuthContext & { collegeId: string };
}

export function requireRole(ctx: AuthContext, ...roles: Role[]): void {
  if (!roles.includes(ctx.role)) throw new AppError(403, "Forbidden for role " + ctx.role);
}

const MAGIC: Record<string, { mime: string; ext: string; bytes: number[] }> = {
  pdf: { mime: "application/pdf", ext: "pdf", bytes: [0x25, 0x50, 0x44, 0x46] },
  zip: { mime: "application/zip", ext: "zip", bytes: [0x50, 0x4b, 0x03, 0x04] },
  png: { mime: "image/png", ext: "png", bytes: [0x89, 0x50, 0x4e, 0x47] },
  jpg: { mime: "image/jpeg", ext: "jpg", bytes: [0xff, 0xd8, 0xff] },
};
export type FileKind = keyof typeof MAGIC;

/**
 * Multipart upload: the form plus one file, checked by size and by its magic bytes (not the client's
 * claimed type). 400 if missing, 413 if too big, 415 if not one of `kinds`.
 */
export async function parseUpload(req: Request, kinds: FileKind[], maxBytes = 10 * 1024 * 1024, field = "file") {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError(400, "Expected multipart/form-data");
  }
  return { form, ...(await checkFile(form.get(field), kinds, maxBytes, field)) };
}

/** One uploaded file, checked by size and magic bytes. */
export async function checkFile(file: FormDataEntryValue | null, kinds: FileKind[], maxBytes: number, field = "file") {
  if (!(file instanceof File)) throw new AppError(400, `Missing file field '${field}'`);
  if (file.size > maxBytes) throw new AppError(413, `File too large (max ${Math.round(maxBytes / 1024 / 1024)} MB)`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = kinds.find((k) => MAGIC[k].bytes.every((b, i) => bytes[i] === b));
  if (!kind) throw new AppError(415, `Unsupported file: expected ${kinds.join("/")}`);
  return { bytes, name: file.name || `upload.${MAGIC[kind].ext}`, kind, mime: MAGIC[kind].mime, ext: MAGIC[kind].ext };
}
