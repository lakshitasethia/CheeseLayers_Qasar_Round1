import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";

/** Invite tracking: every invite with its company, status timeline, response and the drive created from it (if any). */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const { data, error } = await ctx.db.from("invites")
    .select("id, company_id, status, sent_at, clicked_at, responded_at, picked_slot, response, jd_id, drive_id, created_at, companies(name)")
    .order("created_at", { ascending: false });
  if (error) throw new AppError(500, "Could not load invites", error.message);
  const counts = Object.fromEntries(["sent", "clicked", "accepted", "declined"].map((s) => [s, data.filter((i) => i.status === s).length]));
  return ok({ counts, invites: data.map(({ companies, ...i }) => ({ ...i, company: (companies as unknown as { name: string } | null)?.name ?? null })) });
});
