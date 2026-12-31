import { z } from "zod";
import { BRANCHES } from "@/types/roles";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { consumeEditAccess } from "@/lib/edit-access";
import { notify, studentStaffIds } from "@/lib/notify";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

const roleSlugs = getStaticData().roles.map((r) => r.slug);

const Body = z.object({
  full_name: z.string().trim().min(2).max(120),
  dob: z.iso.date(),
  roll_no: z.string().trim().min(1).max(30),
  branch: z.enum(BRANCHES),
  batch: z.number().int().min(2024).max(2030),
  pct_10: z.number().min(0).max(100),
  pct_12: z.number().min(0).max(100),
  cgpa: z.number().min(0).max(10),
  active_backlogs: z.number().int().min(0),
  past_backlogs: z.number().int().min(0),
  target_role: z.string().refine((r) => roleSlugs.includes(r), `must be one of: ${roleSlugs.join(", ")}`),
  fairness: z.object({
    gender: z.enum(["M", "F", "O"]).nullish(),
    category: z.enum(["GEN", "OBC", "SC", "ST", "EWS"]).nullish(),
    fairness_consent: z.boolean(),
  }).optional(),
}).refine((b) => b.past_backlogs >= b.active_backlogs, { message: "past_backlogs counts active ones too", path: ["past_backlogs"] });

// Eligibility runs on these. Once the college has them on record they are officer-corrected only,
// otherwise a student could raise their own CGPA to pass a drive's rule. The exception: one save after an officer
// allowed the student's edit request (src/lib/edit-access.ts); the academics then count as not checked again.
const ACADEMIC = ["roll_no", "branch", "batch", "pct_10", "pct_12", "cgpa", "active_backlogs", "past_backlogs"] as const;

/** Student onboarding form. Gender/category are stored only with fairness_consent = true. */
export const PUT = withHandler(async (req: Request) => {
  const body = await parseBody(req, Body);
  const ctx = await getCollegeContext("student");

  const { data: current, error } = await ctx.db.from("students").select("*").eq("id", ctx.userId).maybeSingle();
  if (error) throw new Error(error.message);
  const same = (a: unknown, b: unknown) => (typeof b === "number" ? Number(a) === b : String(a) === String(b));
  const locked = current ? ACADEMIC.filter((k) => current[k] !== null && !same(current[k], body[k])) : [];
  const giveBack = locked.length ? await consumeEditAccess(ctx.userId) : null;
  if (locked.length && !giveBack) {
    throw new AppError(409, "Academic records are already on file; ask your T&P officer to correct them", { locked });
  }

  const { fairness, ...fields } = body;
  const fairnessFields = fairness === undefined ? {} : fairness.fairness_consent
    ? { gender: fairness.gender ?? null, category: fairness.category ?? null, fairness_consent: true }
    : { gender: null, category: null, fairness_consent: false };

  // RLS gives students no UPDATE on students (by design): write with the service role, scoped to self.
  const admin = createAdminClient();
  const { error: upErr } = await admin.from("students")
    .upsert({ id: ctx.userId, college_id: ctx.collegeId, ...fields, ...fairnessFields,
      ...(giveBack ? { academics_verified: false } : {}) }, { onConflict: "id", defaultToNull: false });
  if (upErr) {
    await giveBack?.();
    throw new AppError(400, "Could not save profile", upErr.message);
  }
  const { error: profErr } = await admin.from("profiles").update({ full_name: fields.full_name, dept: fields.branch }).eq("id", ctx.userId);
  if (profErr) throw new Error(profErr.message);

  const { data: student, error: readErr } = await ctx.db.from("students").select("*, is_minor").eq("id", ctx.userId).single();
  if (readErr) throw new Error(readErr.message);

  const changed = Object.keys(fields).filter((k) => !current || !same(current[k], fields[k as keyof typeof fields]));
  await auditUser(ctx, current ? "profile_updated" : "profile_created", "students", ctx.userId, {
    changed, // values omitted; gender/category never written to the audit log
    fairness_consent: fairness === undefined ? "unchanged" : fairness.fairness_consent,
    ...(giveBack ? { edit_access_used: true } : {}),
  });
  if (giveBack) {
    await notify(await studentStaffIds(ctx.collegeId, ctx.userId), { title: "On-file details edited: please check them again",
      body: `${fields.full_name} (${fields.roll_no}) changed ${locked.map((k) => `${k.replace(/_/g, " ")} ${current![k]} → ${body[k]}`).join(", ")}.`,
      link: "/officer/students" });
  }
  return ok({ student, parent_consent_required: student.is_minor === true, edit_access_used: !!giveBack });
});
