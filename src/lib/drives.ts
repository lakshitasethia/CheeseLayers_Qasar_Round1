// Shared pieces of the drive workflow routes.
import { z } from "zod";
import { AppError, type AuthContext } from "@/lib/api";

export const RoundSchema = z.object({ name: z.string().trim().min(2).max(80), type: z.enum(["aptitude", "coding", "interview", "gd", "hr"]),
  date: z.iso.datetime({ offset: true }).optional() });

/** A drive of the caller's college (RLS), or 404. */
export async function loadDrive(ctx: AuthContext, id: string, cols = "id, title, status, active_rule_id, company_id, jd_id") {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Drive not found");
  const { data } = await ctx.db.from("drives").select(cols).eq("id", id).maybeSingle<Record<string, unknown> & { id: string; title: string | null;
    status: string | null; active_rule_id: string | null }>();
  if (!data) throw new AppError(404, "Drive not found");
  return data;
}
