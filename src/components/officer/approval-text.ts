// Plain-language titles and one-line summaries for AI proposals in the approval queue.
import type { Approval } from "./types";

export type Lookups = { drives: Map<string, string>; companies: Map<string, string> } | null;

const str = (v: unknown) => (typeof v === "string" ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

const DATE_TIME = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const TYPE_LABEL: Record<string, string> = {
  shortlist: "Shortlist",
  risk_flag: "At-risk students",
  fairness_review: "Fairness check",
  eligibility_override: "Eligibility exception",
  slot_allocation: "Interview slot",
};

/** What the proposal is about, e.g. "Shortlist for Frappe – Backend Developer". */
export function approvalTitle(a: Approval, lk: Lookups): string {
  const p = a.payload;
  const drive = str(p.drive) ?? (str(p.drive_id) && lk?.drives.get(String(p.drive_id))) ?? null;
  switch (a.type) {
    case "shortlist":
      return `Shortlist for ${drive ?? "a drive"}`;
    case "risk_flag":
      return `Students at risk in the ${p.batch ?? ""} batch`.replace("  ", " ");
    case "fairness_review":
      return `Fairness check on ${drive ?? "a drive"}`;
    case "eligibility_override":
      return `Eligibility exception for ${drive ?? "a drive"}`;
    case "slot_allocation": {
      const company = str(p.company_id) ? lk?.companies.get(String(p.company_id)) : null;
      return `Interview slot${company ? ` for ${company}` : ""}`;
    }
    default:
      return TYPE_LABEL[a.type] ?? a.type.replace(/_/g, " ");
  }
}

/** One line on what approving would do. */
export function approvalSummary(a: Approval): string {
  const p = a.payload;
  switch (a.type) {
    case "shortlist": {
      const n = arr(p.students).length;
      const warn = arr((p.warnings as { noLongerEligible?: unknown[] } | undefined)?.noLongerEligible).length;
      return `${n} student${n === 1 ? "" : "s"} proposed${p.applicants ? ` from ${p.applicants} applicants` : ""}${warn ? `, ${warn} no longer eligible` : ""}`;
    }
    case "risk_flag": {
      const n = arr(p.highRisk).length;
      return `${n} student${n === 1 ? "" : "s"} flagged high risk out of ${p.students ?? "?"}`;
    }
    case "fairness_review": {
      const n = arr(p.newFlags).length || arr(p.flags).length;
      return `${n} group${n === 1 ? "" : "s"} selected at a noticeably lower rate`;
    }
    case "eligibility_override":
      return str(p.reason) ?? "A coordinator asked for an exception";
    case "slot_allocation":
      return [str(p.slot) ? DATE_TIME.format(new Date(String(p.slot))) : null, str(p.venue)].filter(Boolean).join(", ");
    default:
      return "";
  }
}
