import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";

/** Delete one of my achievements and its images. */
export const DELETE = withHandler(async (_req: Request, { params }: RouteContext<"/api/students/me/achievements/[id]">) => {
  const ctx = await getCollegeContext("student");
  const { id } = await params;
  const admin = createAdminClient();
  const { data, error } = await admin.from("evidence").delete().eq("id", id).eq("student_id", ctx.userId).eq("type", "upload").eq("meta->>kind", "achievement")
    .select("title, status, meta").maybeSingle();
  if (error) throw new AppError(500, "Could not delete the achievement", error.message);
  if (!data) throw new AppError(404, "Achievement not found");
  const images = (data.meta as { images?: string[] }).images ?? [];
  if (images.length) await admin.storage.from("evidence").remove(images);
  await auditUser(ctx, "achievement_deleted", "evidence", id, { title: data.title, status: data.status });
  return ok({ id, deleted: true });
});
