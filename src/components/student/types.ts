// Response shapes of the student API routes. Engine types are imported (type-only) from the backend so they
// can't drift; route-level shapes below copy what each route.ts returns.
import type { SyncSummary } from "@/lib/connectors/sync";
import type { Match, PriorityItem } from "@/lib/engines/matching";
import type { CodingProblemResult, InterviewResult, MockReport } from "@/lib/engines/mock";
import type { TestResult } from "@/lib/judge0";
import type { SkillView } from "@/lib/skill-views";

export type { CodingProblemResult, InterviewResult, Match, MockReport, PriorityItem, SkillView, SyncSummary, TestResult };
export type SkillState = SkillView["state"];

// GET /api/me
export type Source = {
  id: string; type: string; handle: string | null; consent_on: boolean; owner_verified: boolean;
  last_synced: string | null; consent_granted_at: string | null; revoked_at: string | null;
};
export type Student = {
  id: string; college_id: string; roll_no: string | null; full_name: string; dob: string | null; branch: string | null; batch: number | null;
  cgpa: number | null; active_backlogs: number; past_backlogs: number; pct_10: number | null; pct_12: number | null;
  gender: string | null; category: string | null; fairness_consent: boolean; target_role: string | null; outcome: string | null;
  ctc_lpa: number | null; is_minor: boolean | null;
};
export type Me = {
  profile: { id: string; role: string; college_id: string | null; university_id: string | null; dept: string | null; full_name: string | null; email: string | null };
  role: string;
  college: { id: string; name: string; code: string; tier: string | null } | null;
  university: { id: string; name: string } | null;
  student?: Student | null;
  sources?: Source[];
  counts: { unreadNotifications: number; skills?: { claimed: number; verified: number; expired: number }; applications?: number | null };
};

// GET /api/me/notifications
export type Notification = { id: string; title: string; body: string | null; link: string | null; read: boolean; created_at: string };

// GET /api/students/me/skills and /skills/[slug]
export type SkillGroups = {
  counts: { verified: number; expired: number; claimed: number; expiringSoon: number };
  groups: { category: string; skills: SkillView[] }[];
};
export type SkillHistory = { from_state: string | null; to_state: string; reason: string | null; evidence_id: string | null; created_at: string };
export type SkillDetail = SkillView & { history: SkillHistory[] };

// GET /api/students/me/drives
export type Appeal = { id: string; decision_id: string; status: string; comment: string | null; created_at: string; resolved_at: string | null };
export type Offer = { id: string; application_id: string; ctc_lpa: number; accepted: boolean | null; created_at: string };
export type Drive = {
  id: string; title: string; driveDate: string | null; status: string; rounds: { name: string; type?: string }[] | null;
  company: { id: string; name: string } | null;
  jd: { role: string | null; ctc_lpa: number | null } | null;
  decision: {
    id: string; eligible: boolean; ruleVersion: number; decidedAt: string; reasons: string[];
    viaOverride: boolean; overrideSource?: "appeal" | "exception" | null; overrideComment: string | null; appeal: Appeal | null;
  } | null;
  application: {
    id: string; drive_id: string; stage: string; stage_history: { stage: string; at: string }[] | null; created_at: string; offer: Offer | null;
  } | null;
};

// GET /api/students/me/priority-skills, /gap, /targets
export type Priority = { role: string; label: string; items: PriorityItem[] };
export type Gap = Match & { role: string; label: string };
export type Target = {
  tier: number; company: { id: string; name: string }; drive: { id: string; title: string; date: string | null; status: string | null };
  role: string; why: string; match: Match;
};

// GET /api/students/me/evidence
export type Evidence = {
  id: string; type: string; title: string | null; url: string | null; observed_at: string | null; status: string; created_at: string;
  meta: Record<string, unknown>;
};

// GET /api/students/me/privacy
export type Privacy = {
  sources: Omit<Source, "id">[];
  shareConsents: { companyId: string; company: string | null; granted: boolean; updatedAt: string }[];
  profileViews: { company: string | null; viewedAt: string }[];
  whatWeStore: { category: string; data: string; why: string }[];
};

// Mock drive
export type MockSummary = {
  id: string; role: string | null; status: string | null; aptitude_score: number | null; aptitude_max: number | null;
  coding_score: number | null; coding_max: number | null; interview_score: number | null; interview_max: number | null;
  weak_topics: string[]; started_at: string | null; completed_at: string | null;
};
export type AptitudeItem = { id: string; ref: string; topic: string; subtopic?: string; difficulty?: number; question: string; options: string[] };
export type CodingItem = {
  id: string; ref: string; topic: string; title: string; statement: string; inputFormat?: string; outputFormat?: string; constraints?: string;
  tags?: string[]; difficulty?: number; marks?: number; sampleTests: { stdin: string; stdout: string }[];
};
export type InterviewItem = { id: string; ref: string; topic: string; role?: string; question: string };
export type MockQuestions = {
  aptitude: AptitudeItem[]; coding: CodingItem[]; interview: InterviewItem[]; limits: { aptitudeMinutes: number; codingMinutes: number };
};
export type MockState = {
  aptitude?: { startedAt: string; result?: { score: number; max: number; byTopic: Record<string, number>; late: boolean; submittedAt: string } };
  coding?: { startedAt: string; problems: Record<string, CodingProblemResult> };
  interview?: { answers: Record<string, InterviewResult> };
};
type AttemptBase = MockSummary & { college_id: string; student_id: string; created_at: string };
export type InProgressAttempt = AttemptBase & { status: "in_progress"; report: { state: MockState }; questions: MockQuestions; switches: number };
export type CompletedAttempt = AttemptBase & { report: (Partial<MockReport> & { summary?: string; evidenceId?: string }) | null };
export type Attempt = InProgressAttempt | CompletedAttempt;

// Skill quiz
export type QuizStart = { attempt: { id: string; skill_slug: string; started_at: string }; minutes: number; seconds_left: number; switches: number; generated: number; questions: AptitudeItem[] }; // generated = questions newly created by the LLM for this start
export type QuizResult = {
  skill: string; score: number; max: number; pct: number; passed: boolean; evidenceId: string | null; skillsChanged: number;
  perQuestion: { id: string; correct: boolean }[];
};
