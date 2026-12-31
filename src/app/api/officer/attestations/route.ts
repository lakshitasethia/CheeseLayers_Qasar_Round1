import { z } from "zod";
import { getCollegeContext, ok, withHandler } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";

const Status = z.enum(["pending", "accepted", "rejected"]).default("pending");

/**
 * Uploaded evidence awaiting (or past) attestation, with 10-minute signed URLs to the files.
 * Reads via RLS: officers/admins see their college, a dept_coord only their department.
 */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const status = Status.parse(new URL(req.url).searchParams.get("status") ?? undefined);
  const { data, error } = await ctx.db.from("evidence")
    .select("id, student_id, title, status, observed_at, meta, attested_by, attested_at, students(full_name, roll_no, branch, batch)")
    .eq("type", "upload").eq("status", status === "pending" ? "pending_attestation" : status)
    .order("created_at", { ascending: true }).limit(200);
  if (error) throw new Error(error.message);

  const pathsOf = (e: { meta: unknown }) => {
    const m = e.meta as { storagePath?: string; images?: string[] } | null;
    return m?.images ?? (m?.storagePath ? [m.storagePath] : []); // an achievement has up to 3 images, any other upload one file
  };
  const paths = data.flatMap(pathsOf);
  const signed = paths.length ? (await createAdminClient().storage.from("evidence").createSignedUrls(paths, 600)).data ?? [] : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));
  return ok(data.map((e) => ({ ...e, fileUrls: pathsOf(e).flatMap((p) => urlFor.get(p) ?? []) })));
});
