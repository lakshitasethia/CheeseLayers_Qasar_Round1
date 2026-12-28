// Response shapes of the officer API routes, copied from what each route.ts returns.

// GET /api/officer/overview
export type Overview = {
  college: { name: string; code: string } | null;
  scope: { dept: string | null };
  finalBatch: number;
  counts: {
    students: number | null;
    currentStudents: number | null;
    verifiedSkills: number | null;
    pendingApprovals: number | null;
    pendingAppeals: number | null;
    upcomingDrives: number | null;
  };
};

export type Funnel = { eligible: number; applied: number; shortlisted: number; offers: number };

// GET /api/officer/drives
export type DriveRow = {
  id: string;
  title: string;
  status: string | null;
  drive_date: string | null;
  created_at: string;
  active_rule_id: string | null;
  companies: { id: string; name: string } | null;
  jds: { role: string | null; ctc_lpa: number | null } | null;
  counts: Funnel;
};

// Eligibility rule grammar (src/lib/engines/eligibility.ts)
export type FieldClause = { field: string; op: string; value: number | string | (number | string)[] };
export type SkillClause = { skill: string; state: "verified"; minConfidence?: number };
export type RoleMatchClause = { roleMatch: { jdId?: string; role?: string; minScore: number } };
export type Clause = FieldClause | SkillClause | RoleMatchClause;
export type Rule = { all?: (Clause | Rule)[]; any?: (Clause | Rule)[] };
export type RuleVersion = { id: string; version: number; rule: Rule; created_at: string; created_by: string | null; active: boolean };

export type Applicant = {
  application_id: string;
  student_id: string;
  student: { full_name: string; roll_no: string | null; branch: string | null; batch: number | null; cgpa: number | null } | null;
  stage: string;
  applied_at: string;
  match: { score: number; explanation: string; missing: string[]; unproven: string[] } | null;
  eligibility: { eligible: boolean; rule_version: number; reasons: string[] } | null;
  offer: { application_id: string; ctc_lpa: number | null; accepted: boolean | null } | null;
};

// GET /api/officer/drives/:id
export type DriveDetail = {
  id: string;
  title: string;
  status: string | null;
  drive_date: string | null;
  rounds: { name: string; type?: string; date?: string }[] | null;
  created_at: string;
  active_rule_id: string | null;
  companies: { id: string; name: string; sector: string | null } | null;
  jds: { id: string; role: string | null; ctc_lpa: number | null } | null;
  rule_versions: RuleVersion[];
  counts: Funnel;
  applicants: Applicant[];
};

// POST /api/officer/drives/:id/evaluate
export type Evaluation = {
  ruleVersion: number;
  evaluated: number;
  eligible: number;
  ineligible: number;
  overridesKept: number;
  previousVersion: number | null;
  gained: { student_id: string; name: string | null }[];
  lost: { student_id: string; name: string | null }[];
};

// GET /api/approvals
export type Approval = {
  id: string;
  type: "shortlist" | "risk_flag" | "fairness_review" | "eligibility_override" | "slot_allocation" | string;
  payload: Record<string, unknown>;
  proposed_by: string;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  note: string | null;
  created_at: string;
};

// GET /api/officer/appeals
export type AppealRow = {
  id: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  comment: string | null;
  created_at: string;
  resolved_at: string | null;
  students: { id: string; full_name: string; roll_no: string | null; branch: string | null; batch: number | null; cgpa: number | null } | null;
  decision: { id: string; driveId: string; drive: string | null; ruleVersion: number; reasons: string[] };
};

// GET /api/officer/students
export type StudentRow = {
  id: string;
  full_name: string;
  roll_no: string | null;
  branch: string | null;
  batch: number | null;
  cgpa: number | null;
  active_backlogs: number | null;
  outcome: string | null;
  ctc_lpa: number | null;
  target_role: string | null;
  academics_verified: boolean | null;
  mentor_id: string | null;
  edit_request: { reason: string; requested_at: string } | null;
};
export type StudentPage = { items: StudentRow[]; edit_requests: number; page: number; page_size: number; total: number; pages: number };

// GET /api/officer/attestations
export type Attestation = {
  id: string;
  student_id: string;
  title: string;
  status: string;
  observed_at: string | null;
  meta: { kind?: string; claimed_skills?: string[]; storagePath?: string; ongoing?: boolean; partners?: string[] } | null;
  attested_at: string | null;
  students: { full_name: string; roll_no: string | null; branch: string | null; batch: number | null } | null;
  fileUrls: string[];
};

// GET /api/officer/companies
export type Company = { id: string; name: string; sector: string | null };

// POST /api/officer/market/scan
export type ScanRow = {
  skill: string;
  name: string;
  demandPct: number;
  supplyPct: number;
  gap: number;
  rising: boolean;
  studentsAffected: number;
  criticality: number;
  sources: { jdPct: number | null; adzunaPct: number | null; trendPct: number | null };
};
export type MarketScan = {
  batch: number;
  scope: string;
  cohort: number;
  seasonJds: number;
  adzuna: boolean;
  skills: ScanRow[];
  alerts: number;
  notified: number;
  workshops: { skill: string; title: string; studentsAffected: number; reason: string }[];
  method: string;
};

// GET /api/officer/workshops
export type Workshop = {
  id: string;
  title: string;
  date: string;
  batch: number | null;
  branch: string | null;
  skill: { slug: string; name: string } | null;
  before_pct: number | null;
  after_pct: number | null;
  after_source: "recorded" | "live";
  delta: number | null;
};

// GET /api/officer/paths/summary
export type PathSummary = {
  students: number;
  withPath: number;
  distribution: Record<"0-25" | "25-50" | "50-75" | "75-100" | "completed", number>;
  avgCompletionPct: number;
  stuckSkills: { slug: string; name: string; students: number }[];
};

// GET /api/officer/risk
export type RiskStudent = {
  student_id: string;
  prob_placed: number;
  band: "High" | "Medium" | "Low";
  reasons: string[];
  model_version: string;
  approval_id: string | null;
  notified_at: string | null;
  created_at: string;
  student: { full_name: string; roll_no: string | null; branch: string | null; batch: number | null };
};
export type RiskOverview = {
  batch: number | null;
  forecast: number;
  interval: [number, number];
  model: { version: string; note: string };
  bands: { High: number; Medium: number; Low: number };
  students: RiskStudent[];
};
export type RiskModel = {
  version: string;
  trainedAt: string;
  features: string[];
  coef: number[];
  metrics: {
    accuracy: number;
    auc: number;
    brier: number;
    calibration: { bin: string; n: number; predicted: number; observed: number }[];
    trainRows: number;
    testRows: number;
  };
  note: string;
};

// GET /api/officer/fairness and /fairness/summary
export type FairGroup = {
  group: string;
  n: number;
  selected: number;
  rate: number;
  impactRatio: number | null;
  suppressed: boolean;
  flagged: boolean;
  pValue: number | null;
  note?: string;
};
export type FairStage = {
  stage: string;
  pool: number;
  selected: number;
  consentCoverage: number;
  attributes: { attribute: string; groups: FairGroup[]; worstRatio: number | null; flagged: string[] }[];
};
export type FairnessDrive = { drive: { id: string; title: string | null }; stages: FairStage[]; methodology: string };
export type FairnessSummary = {
  drives: { drive: { id: string; title: string | null; status: string | null; drive_date: string | null }; worstRatio: Record<string, number | null>; flags: number }[];
  flaggedDrives: number;
  methodology: string;
};

// GET /api/officer/companies (full row)
export type CompanyRow = Company & {
  contact_name: string | null;
  contact_email: string | null;
  jds: { id: string; role: string; text: string | null; ctc_lpa: number | null; created_at: string }[];
  summary: {
    drives: number;
    completed: number;
    upcoming: number;
    last_drive_date: string | null;
    hires: number;
    avg_ctc_lpa: number | null;
    max_ctc_lpa: number | null;
  };
};

// POST /api/officer/jds
export type JdExtracted = {
  role: string;
  roleSlug: string | null;
  skills: { slug: string; weight: number; required: boolean }[];
  unmapped: { name: string; importance: string }[];
  min_cgpa: number | null;
  branches: string[] | null;
  max_backlogs: number | null;
  ctc_lpa: number | null;
  location: string | null;
  rounds: string[];
};
export type JdCreated = { jd: { id: string; role: string; extracted: JdExtracted; ctc_lpa: number | null; created_at: string }; suggestedRule: Rule };

// GET /api/officer/jds/:id/batch-match
export type BatchMatch = {
  jd: { id: string; role: string; company: string | null };
  groups: { batch: number | null; branch: string | null; students: number; strongFit: number; avgScore: number; topMissing: { skill: string; students: number }[] }[];
  topStudents: { student: { id: string; full_name: string; roll_no: string | null; branch: string | null; batch: number | null; cgpa: number | null }; match: { score: number } }[];
  note: string;
};

// GET /api/officer/mock/reports/:studentId
export type MockAttempt = {
  id: string;
  role: string;
  status: string;
  aptitude_score: number | null;
  aptitude_max: number | null;
  coding_score: number | null;
  coding_max: number | null;
  interview_score: number | null;
  interview_max: number | null;
  weak_topics: string[] | null;
  completed_at: string | null;
};

// GET /api/audit
export type AuditEntry = {
  id: number;
  actor_id: string | null;
  actor_type: "user" | "agent" | "system" | string;
  actor?: { full_name: string | null; role: string } | null;
  action: string;
  entity: string;
  entity_id: string | null;
  payload: Record<string, unknown> | null;
  prev_hash: string | null;
  hash: string;
  created_at: string;
};
