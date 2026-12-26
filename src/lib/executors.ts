// Approval executor registry: what runs when an officer approves a proposal of each type.
// A Record over every ApprovalType, so a new type can't be forgotten; null = nothing to execute yet.
import type { ApprovalExecutor, ApprovalType } from "@/lib/approvals";
import { executeShortlist } from "@/lib/agents/shortlist";
import { executeSlotAllocation } from "@/lib/invites";
import { executeEligibilityOverride } from "@/lib/eligibility";
import { executeProfileEdit } from "@/lib/edit-access";
import { executeFairnessReview } from "@/lib/fairness";
import { executeRiskFlag } from "@/lib/risk";

export const approvalExecutors: Record<ApprovalType, ApprovalExecutor | null> = {
  shortlist: executeShortlist,
  eligibility_override: executeEligibilityOverride,
  risk_flag: executeRiskFlag,
  slot_allocation: executeSlotAllocation,
  fairness_review: executeFairnessReview,
  profile_edit: executeProfileEdit,
};
