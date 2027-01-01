import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError, checkFile, getCollegeContext, ok, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { collegeOfficerIds, departmentHodIds, notify } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_IMAGES = 3;
const MAX_ACHIEVEMENTS = 30;
const Fields = z.object({
  title: z.string().trim().min(3).max(120),
  date: z.iso.date().refine((d) => d <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), "The date can't be in the future"),
  ongoing: z.enum(["true", "false"]).transform((v) => v === "true"),
  partners: z.array(z.string().trim().min(2).max(80)).max(10),
});
type Meta = { ongoing?: boolean; partners?: string[]; images?: string[] };

/** My achievements, newest first, with 10-minute signed URLs to their images. */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("student");
  const { data, error } = await ctx.db.from("evidence").select("id, title, status, observed_at, meta").eq("student_id", ctx.userId)
    .eq("type", "upload").eq("meta->>kind", "achievement").order("observed_at", { ascending: false });
  if (error) throw new AppError(500, "Could not load your achievements", error.message);
  const paths = data.flatMap((e) => (e.meta as Meta).images ?? []);
  const signed = paths.length ? (await createAdminClient().storage.from("evidence").createSignedUrls(paths, 600)).data ?? [] : [];
  const url = new Map(signed.map((x) => [x.path, x.signedUrl]));
  return ok(data.map((e) => {
    const m = e.meta as Meta;
    return { id: e.id, title: e.title, status: e.status, date: e.observed_at, ongoing: !!m.ongoing, partners: m.partners ?? [], images: (m.images ?? []).flatMap((p) => url.get(p) ?? []) };
  }));
});

/**
 * Add an achievement (multipart: title, date, ongoing, partners…, up to 3 images). Stored as evidence of kind "achievement", waiting for the
 * HOD of the student's department. It goes on the resume while it waits, and never changes a skill.
 */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("student");
  const form = await req.formData().catch(() => {
    throw new AppError(400, "Expected multipart/form-data");
  });
  const f = Fields.parse({ title: form.get("title"), date: form.get("date"), ongoing: form.get("ongoing") ?? "false", partners: form.getAll("partners").map(String).filter((p) => p.trim()) });
  const sent = form.getAll("images");
  if (sent.length > MAX_IMAGES) throw new AppError(400, `Add up to ${MAX_IMAGES} images`);
  const images = await Promise.all(sent.map((x) => checkFile(x, ["jpg", "png"], 4 * 1024 * 1024)));

  const { count, error: cErr } = await ctx.db.from("evidence").select("id", { count: "exact", head: true }).eq("student_id", ctx.userId).eq("type", "upload").eq("meta->>kind", "achievement");
  if (cErr) throw new AppError(500, "Could not check your achievements", cErr.message);
  if ((count ?? 0) >= MAX_ACHIEVEMENTS) throw new AppError(409, `You can have up to ${MAX_ACHIEVEMENTS} achievements. Delete an old one first.`);

  const admin = createAdminClient();
  const files = images.map((x) => ({ path: `${ctx.userId}/${randomUUID()}.${x.ext}`, x }));
  const paths = files.map((x) => x.path);
  const undo = () => (paths.length ? admin.storage.from("evidence").remove(paths) : null);
  const ups = await Promise.all(files.map(({ path, x }) => admin.storage.from("evidence").upload(path, x.bytes, { contentType: x.mime })));
  const bad = ups.find((u) => u.error);
  if (bad) {
    await undo();
    throw new AppError(500, "Could not save the images", bad.error!.message);
  }
  // source_id stays null: switching a source's consent off deletes that source's evidence, which must not take these along.
  const { data: ev, error } = await admin.from("evidence").insert({ college_id: ctx.collegeId, student_id: ctx.userId, source_id: null, type: "upload", title: f.title, url: null,
    observed_at: `${f.date}T00:00:00Z`, status: "pending_attestation", meta: { kind: "achievement", ongoing: f.ongoing, partners: f.partners, images: paths } }).select("id").single();
  if (error) {
    await undo();
    throw new AppError(500, "Could not save the achievement", error.message);
  }
  await auditUser(ctx, "achievement_added", "evidence", ev.id, { title: f.title, ongoing: f.ongoing, partners: f.partners.length, images: paths.length });
  // Only the HOD decides. A department without one: tell the officers, who can invite the HOD.
  const { data: me } = await admin.from("students").select("branch").eq("id", ctx.userId).single();
  const hods = await departmentHodIds(ctx.collegeId, me?.branch ?? null);
  const added = `${ctx.profile.full_name ?? "A student"} added "${f.title}".`;
  await notify(hods.length ? hods : await collegeOfficerIds(ctx.collegeId), hods.length
    ? { title: "Achievement to check", body: added, link: `/attestations/${ev.id}` }
    : { title: "Achievement waiting, but no HOD to check it", body: `${added} Invite an HOD for ${me?.branch ?? "the student's department"} so it can be checked.`, link: "/officer/staff" });
  return ok({ id: ev.id, status: "pending_attestation" }, 201);
});
