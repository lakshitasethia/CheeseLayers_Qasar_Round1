import { AppError, ok, withHandler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireCron } from "@/lib/cron";
import { notify } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";

type Result = { expired: number; expiringSoon: number; warn: { student_id: string; skill: string; expires_at: string }[] };

/**
 * Set-based expiry (SQL, no per-student recompute): verified → expired past expires_at, refresh expiring_soon,
 * and warn each student once per skill (per expiry date) when it expires within 30 days. Auth: Authorization: Bearer $CRON_SECRET (Vercel Cron) or x-cron-secret.
 */
export const POST = withHandler(async (req: Request) => {
  requireCron(req);
  const { data, error } = await createAdminClient().rpc("expire_skills");
  if (error) throw new AppError(500, error.message);
  const r = data as Result;
  const byStudent = new Map<string, Result["warn"]>();
  for (const w of r.warn) byStudent.set(w.student_id, [...(byStudent.get(w.student_id) ?? []), w]);
  for (const [studentId, items] of byStudent) {
    const names = items.map((i) => i.skill);
    await notify([studentId], {
      title: names.length === 1 ? `${names[0]} expires soon` : `${names.length} skills expire soon`,
      body: `Proof for ${names.join(", ")} expires within 30 days. Pass ${names.length === 1 ? "its quiz" : "their quizzes"} again to stay verified.`,
      link: "/profile/skills",
    });
  }
  await audit({ collegeId: null, actorId: null, actorType: "system", action: "skills_expiry_pass", entity: "student_skills", entityId: null,
    payload: { expired: r.expired, expiringSoon: r.expiringSoon, studentsWarned: byStudent.size } });
  return ok({ expired: r.expired, expiringSoon: r.expiringSoon, studentsWarned: byStudent.size, skillsWarned: r.warn.length });
});

/** Vercel Cron calls GET. */
export const GET = POST;
