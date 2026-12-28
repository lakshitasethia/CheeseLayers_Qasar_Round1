import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { addClaimedSkills } from "@/lib/connectors/sync";
import { recomputeStudentSkills, restoreSkills } from "@/lib/skills";
import { getStaticData } from "@/lib/static-data";

const Body = z.object({ slugs: z.array(z.string()).min(1).max(30) });

/** Self-claim skills (claimed, confidence 0.2, origin 'self'); existing rows are left alone. */
export const POST = withHandler(async (req: Request) => {
  const { slugs } = await parseBody(req, Body);
  const ctx = await getCollegeContext("student");
  const known = new Set(getStaticData().skills.map((s) => s.slug));
  const bad = slugs.filter((s) => !known.has(s));
  if (bad.length) throw new AppError(400, `Unknown skill slugs: ${bad.join(", ")}`);
  await restoreSkills(ctx.userId, slugs); // adding a skill by hand undoes an earlier removal
  const added = await addClaimedSkills(ctx.userId, ctx.collegeId, [...new Set(slugs)], "self");
  await auditUser(ctx, "skills_claimed", "students", ctx.userId, { added });
  // Fills in explanations (a newly claimed skill verifies at once only if its quiz was already passed).
  const skills = added.length ? await recomputeStudentSkills(ctx.userId, { actorId: ctx.userId }) : null;
  return ok({ added, alreadyPresent: slugs.filter((s) => !added.includes(s)), skills });
});
