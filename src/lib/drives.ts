// Shared pieces of the drive workflow routes.
import { z } from "zod";
import { AppError, type AuthContext } from "@/lib/api";

export const RoundSchema = z.object({ name: z.string().trim().min(2).max(80), type: z.enum(["aptitude", "coding", "interview", "gd", "hr"]),
  date: z.iso.datetime({ offset: true }).optional() });

/** T&P staff prepare drafts; once students can see a drive, only an officer or college admin may change it (same rule as the DB policies in 0025). */
export function requireDraftForStaff(ctx: AuthContext, status: string | null) {
  if (ctx.role === "tpo_staff" && !["draft", "scheduled"].includes(status ?? "draft")) throw new AppError(403, "This drive is already open; ask the T&P officer to change it");
}

/** A drive of the caller's college (RLS), or 404. */
export async function loadDrive(ctx: AuthContext, id: string, cols = "id, title, status, active_rule_id, company_id, jd_id") {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Drive not found");
  const { data } = await ctx.db.from("drives").select(cols).eq("id", id).maybeSingle<Record<string, unknown> & { id: string; title: string | null;
    status: string | null; active_rule_id: string | null }>();
  if (!data) throw new AppError(404, "Drive not found");
  return data;
}
