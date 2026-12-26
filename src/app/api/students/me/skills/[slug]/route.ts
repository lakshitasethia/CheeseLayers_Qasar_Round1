import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { loadSkills } from "@/lib/skill-views";
import { removeSkill, skillIdMap } from "@/lib/skills";

/** One skill with its explanation and state history. */
export const GET = withHandler(async (_req: Request, { params }: RouteContext<"/api/students/me/skills/[slug]">) => {
  const { slug } = await params;
  const ctx = await getCollegeContext("student");
  const skill = (await loadSkills(ctx.db, ctx.userId)).find((s) => s.slug === slug);
  if (!skill) throw new AppError(404, `No ${slug} skill on your profile`);
  const skillId = (await skillIdMap()).get(slug)!;
  const { data: history, error } = await ctx.db.from("skill_state_history").select("from_state, to_state, reason, evidence_id, created_at")
    .eq("student_id", ctx.userId).eq("skill_id", skillId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return ok({ ...skill, history });
});

/** Take a skill off my profile, whatever its state. It stays off through syncs until I add it again or prove it with a quiz or project. */
export const DELETE = withHandler(async (_req: Request, { params }: RouteContext<"/api/students/me/skills/[slug]">) => {
  const { slug } = await params;
  const ctx = await getCollegeContext("student");
  const skillId = (await skillIdMap()).get(slug);
  if (!skillId) throw new AppError(404, `Unknown skill ${slug}`);
  if (!(await removeSkill(ctx.userId, ctx.collegeId, skillId))) throw new AppError(404, `No ${slug} skill on your profile`);
  await auditUser(ctx, "skill_removed", "students", ctx.userId, { slug });
  return ok({ removed: slug });
});
