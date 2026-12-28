import { z } from "zod";

/** Query for the resume routes: ?jd_id (tailor to a JD), ?include_contact=true (adds the email). */
export const ResumeQuery = z.object({
  jd_id: z.uuid().optional(),
  include_contact: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
}).strict();

export const resumeOpts = (req: Request) => {
  const q = ResumeQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  return { jdId: q.jd_id, includeContact: q.include_contact };
};
