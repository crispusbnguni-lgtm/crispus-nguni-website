export const ACADEMIC_INTELLIGENCE_CONTRACT_VERSION = 1 as const;

export type AcademicRecoveryState = "NONE" | "PENDING" | "SUPPLEMENTARY" | "MAKEUP" | "REPEATED" | "DISPUTED" | "CORRECTED";
export type AcademicRecordOrigin = "USER_ENTERED" | "PROFILE_CONFIRMED" | "INSTITUTION_VERIFIED";
export type AcademicLedgerAvailability = "NOT_CONFIGURED" | "NOT_YET_DUE" | "PENDING" | "MISSING" | "AVAILABLE";
export type AcademicVerificationState = "SELF_ENTERED_UNVERIFIED" | "USER_CONFIRMED" | "INSTITUTION_CONFIRMED";
export type AcademicLedgerOutcome = "UNKNOWN" | "PASSED" | "FAILED" | "INCOMPLETE" | "OTHER_SOURCED";
export type AcademicDisputeState = "NONE" | "OPEN" | "RESOLVED";
export type AcademicAttemptType = "ORDINARY" | "REPEAT" | "SUPPLEMENTARY" | "SPECIAL" | "MAKEUP" | "OTHER";

/** Proposed persistent-ledger shape. Runtime validation does not persist it. */
export interface AcademicResultLedgerRecordV1 {
  contractVersion: 1;
  resultId: string;
  workspaceId: string;
  academicProfileId: string;
  institutionAssociationId: string | null;
  programmeAssociationId: string | null;
  academicPeriodId: string;
  courseId: string;
  assessmentId: string;
  category: "CAT" | "EXAM" | "ASSIGNMENT" | "PRACTICAL" | "ORAL" | "SUPPLEMENTARY" | "OTHER";
  maximumMarks: number | null;
  obtainedMarks: number | null;
  weightPercent: number | null;
  credits: number | null;
  availability: AcademicLedgerAvailability;
  verification: AcademicVerificationState;
  outcome: AcademicLedgerOutcome;
  dispute: AcademicDisputeState;
  attemptType: AcademicAttemptType;
  attemptId: string;
  originalResultId: string | null;
  correctsResultId: string | null;
  correctionReasonCode: string | null;
  evidenceReference: string | null;
  sourceReference: string | null;
  recoveryState: AcademicRecoveryState;
  policyId: string | null;
  policyVersion: string | null;
  revision: number;
  origin: AcademicRecordOrigin;
  createdAt: string;
  modifiedAt: string;
}

export type AcademicGoalScope = "COURSE" | "TERM" | "SEMESTER" | "ACADEMIC_YEAR" | "CUMULATIVE" | "CUSTOM";
export type AcademicGoalMetric = "PERCENTAGE_MEAN" | "GPA" | "CGPA" | "CLASSIFICATION" | "CUSTOM";
export type AcademicGoalStatus = "DRAFT" | "ACTIVE" | "ACHIEVED" | "NOT_ACHIEVED" | "PAUSED" | "ARCHIVED";

export interface AcademicGoalV1 {
  contractVersion: 1;
  goalId: string;
  scope: AcademicGoalScope;
  scopeId: string;
  metric: AcademicGoalMetric;
  targetValue: number | string;
  effectiveFrom: string;
  effectiveTo: string | null;
  primary: boolean;
  policyId: string | null;
  policyVersion: string | null;
  revision: number;
  status: AcademicGoalStatus;
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const text = (value: unknown, max = 128): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const nullableText = (value: unknown, max = 128) => value === null || text(value, max);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const values = <T extends string>(value: unknown, allowed: readonly T[]): value is T => typeof value === "string" && allowed.includes(value as T);
const dateOnly = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]) => Object.keys(value).every((key) => allowed.includes(key));
const availability = ["NOT_CONFIGURED", "NOT_YET_DUE", "PENDING", "MISSING", "AVAILABLE"] as const;
const categories = ["CAT", "EXAM", "ASSIGNMENT", "PRACTICAL", "ORAL", "SUPPLEMENTARY", "OTHER"] as const;

export function validateAcademicResultLedgerRecord(input: unknown): string[] {
  if (!object(input)) return ["Result record must be an object."];
  const errors: string[] = [];
  if (!onlyKeys(input, ["contractVersion", "resultId", "workspaceId", "academicProfileId", "institutionAssociationId", "programmeAssociationId", "academicPeriodId", "courseId", "assessmentId", "category", "maximumMarks", "obtainedMarks", "weightPercent", "credits", "availability", "verification", "outcome", "dispute", "attemptType", "attemptId", "originalResultId", "correctsResultId", "correctionReasonCode", "evidenceReference", "sourceReference", "recoveryState", "policyId", "policyVersion", "revision", "origin", "createdAt", "modifiedAt"])) errors.push("Result record contains unsupported fields.");
  for (const key of ["resultId", "workspaceId", "academicProfileId", "academicPeriodId", "courseId", "assessmentId", "attemptId"] as const) if (!text(input[key])) errors.push(`${key} is required.`);
  for (const key of ["institutionAssociationId", "programmeAssociationId", "originalResultId", "correctsResultId", "correctionReasonCode", "evidenceReference", "sourceReference", "policyId", "policyVersion"] as const) if (!nullableText(input[key], key.includes("Reference") ? 512 : 128)) errors.push(`${key} must be a bounded identifier or null.`);
  if (input.contractVersion !== 1) errors.push("Result contract version is unsupported.");
  if (!values(input.category, categories)) errors.push("Assessment category is unsupported.");
  if (!values(input.availability, availability)) errors.push("Result availability is unsupported.");
  if (!values(input.verification, ["SELF_ENTERED_UNVERIFIED", "USER_CONFIRMED", "INSTITUTION_CONFIRMED"] as const)) errors.push("Verification state is unsupported.");
  if (!values(input.outcome, ["UNKNOWN", "PASSED", "FAILED", "INCOMPLETE", "OTHER_SOURCED"] as const)) errors.push("Academic outcome is unsupported.");
  if (!values(input.dispute, ["NONE", "OPEN", "RESOLVED"] as const)) errors.push("Dispute state is unsupported.");
  if (!values(input.attemptType, ["ORDINARY", "REPEAT", "SUPPLEMENTARY", "SPECIAL", "MAKEUP", "OTHER"] as const)) errors.push("Attempt type is unsupported.");
  if (!values(input.recoveryState, ["NONE", "PENDING", "SUPPLEMENTARY", "MAKEUP", "REPEATED", "DISPUTED", "CORRECTED"] as const)) errors.push("Recovery state is unsupported.");
  if (!values(input.origin, ["USER_ENTERED", "PROFILE_CONFIRMED", "INSTITUTION_VERIFIED"] as const)) errors.push("Record origin is unsupported.");
  if (input.maximumMarks !== null && (!finite(input.maximumMarks) || input.maximumMarks <= 0 || input.maximumMarks > 1_000_000)) errors.push("Maximum marks must be null or finite and positive.");
  if (input.obtainedMarks !== null && (!finite(input.obtainedMarks) || input.obtainedMarks < 0 || !finite(input.maximumMarks) || input.obtainedMarks > input.maximumMarks)) errors.push("Obtained marks must be null or within the maximum marks.");
  if (input.weightPercent !== null && (!finite(input.weightPercent) || input.weightPercent < 0 || input.weightPercent > 100)) errors.push("Weight must be null or from 0 to 100.");
  if (input.credits !== null && (!finite(input.credits) || input.credits <= 0 || input.credits > 1000)) errors.push("Credits must be null or positive.");
  if (input.availability === "AVAILABLE") {
    if (input.obtainedMarks === null || input.maximumMarks === null) errors.push("Available results require numeric marks and a maximum.");
  } else if (input.obtainedMarks !== null) errors.push("Unavailable results cannot carry numeric marks.");
  if (input.dispute === "OPEN" && input.availability !== "AVAILABLE") errors.push("Only an available result can be actively disputed.");
  if (input.availability === "NOT_CONFIGURED" && input.maximumMarks !== null) errors.push("Unconfigured assessments cannot claim a marks scale.");
  if (input.recoveryState === "CORRECTED" && (!text(input.correctsResultId) || !text(input.correctionReasonCode) || !text(input.sourceReference, 512))) errors.push("Corrected results require the superseded result, a reason code, and source provenance.");
  if ((input.recoveryState === "SUPPLEMENTARY" && input.attemptType !== "SUPPLEMENTARY") || (input.recoveryState === "MAKEUP" && input.attemptType !== "MAKEUP") || (input.recoveryState === "REPEATED" && input.attemptType !== "REPEAT")) errors.push("Recovery state and attempt type must agree.");
  if (input.verification === "INSTITUTION_CONFIRMED" && (input.origin !== "INSTITUTION_VERIFIED" || !text(input.sourceReference, 512))) errors.push("Institution-confirmed verification requires institution-verified provenance and a source reference.");
  if (!Number.isSafeInteger(input.revision) || (input.revision as number) < 0) errors.push("Revision must be a non-negative safe integer.");
  for (const key of ["createdAt", "modifiedAt"] as const) if (typeof input[key] !== "string" || !Number.isFinite(Date.parse(input[key] as string))) errors.push(`${key} must be a valid timestamp.`);
  return errors;
}

export function validateAcademicResultLedger(records: unknown): string[] {
  if (!Array.isArray(records) || records.length > 10_000) return ["Result records must be an array of at most 10,000 entries."];
  const errors = records.flatMap((record, index) => validateAcademicResultLedgerRecord(record).map((error) => `records[${index}]: ${error}`));
  const ids = records.map((record) => object(record) ? record.resultId : undefined);
  if (new Set(ids).size !== ids.length) errors.push("Result identities must be unique within the supplied ledger.");
  return errors;
}

export function validateAcademicLedgerContext(records: readonly AcademicResultLedgerRecordV1[], workspaceId: string, academicProfileId: string | null): string[] {
  if (!text(workspaceId)) return ["Authenticated workspace context is required."];
  if (records.some((record) => record.workspaceId !== workspaceId || (academicProfileId !== null && record.academicProfileId !== academicProfileId))) return ["Academic result context does not match the authenticated workspace and profile."];
  return [];
}

const availabilityTransitions: Record<AcademicLedgerAvailability, readonly AcademicLedgerAvailability[]> = {
  NOT_CONFIGURED: ["NOT_YET_DUE", "PENDING", "MISSING", "AVAILABLE"],
  NOT_YET_DUE: ["PENDING", "MISSING", "AVAILABLE"],
  PENDING: ["MISSING", "AVAILABLE"],
  MISSING: ["AVAILABLE"],
  AVAILABLE: [],
};
export function canTransitionAcademicAvailability(from: AcademicLedgerAvailability, to: AcademicLedgerAvailability) {
  return from === to || availabilityTransitions[from].includes(to);
}
export function canTransitionAcademicVerification(from: AcademicVerificationState, to: AcademicVerificationState, institutionVerifierAuthorized = false) {
  if (from === to) return true;
  if (from === "SELF_ENTERED_UNVERIFIED" && to === "USER_CONFIRMED") return true;
  return to === "INSTITUTION_CONFIRMED" && (from === "SELF_ENTERED_UNVERIFIED" || from === "USER_CONFIRMED") && institutionVerifierAuthorized;
}
export function canAppendAcademicCorrection(currentRevision: number, expectedRevision: number, hasSourceAndReason: boolean, hasPredecessor: boolean) {
  return Number.isSafeInteger(currentRevision) && currentRevision >= 0 && expectedRevision === currentRevision && hasSourceAndReason && hasPredecessor;
}
export function canTransitionAcademicDispute(from: AcademicDisputeState, to: AcademicDisputeState) {
  const allowed: Record<AcademicDisputeState, readonly AcademicDisputeState[]> = { NONE: ["OPEN"], OPEN: ["RESOLVED"], RESOLVED: [] };
  return from === to || allowed[from].includes(to);
}

export function validateAcademicGoal(input: unknown): string[] {
  if (!object(input)) return ["Goal must be an object."];
  const errors: string[] = [];
  if (!onlyKeys(input, ["contractVersion", "goalId", "scope", "scopeId", "metric", "targetValue", "effectiveFrom", "effectiveTo", "primary", "policyId", "policyVersion", "revision", "status"])) errors.push("Goal contains unsupported fields.");
  if (input.contractVersion !== 1 || !text(input.goalId) || !text(input.scopeId)) errors.push("Goal version and identities are required.");
  if (!values(input.scope, ["COURSE", "TERM", "SEMESTER", "ACADEMIC_YEAR", "CUMULATIVE", "CUSTOM"] as const)) errors.push("Goal scope is unsupported.");
  if (!values(input.metric, ["PERCENTAGE_MEAN", "GPA", "CGPA", "CLASSIFICATION", "CUSTOM"] as const)) errors.push("Goal metric is unsupported.");
  if (input.metric === "PERCENTAGE_MEAN") {
    if (!finite(input.targetValue) || input.targetValue < 0 || input.targetValue > 100) errors.push("Percentage targets must be from 0 to 100.");
  } else if (!(typeof input.targetValue === "string" && text(input.targetValue, 100)) && !finite(input.targetValue)) errors.push("Target value must be a bounded label or finite number.");
  for (const key of ["effectiveFrom", "effectiveTo"] as const) if (input[key] !== null && !dateOnly(input[key])) errors.push(`${key} must be a valid date or null.`);
  if (typeof input.effectiveFrom === "string" && typeof input.effectiveTo === "string" && input.effectiveTo < input.effectiveFrom) errors.push("Goal end date must not precede its start date.");
  if (typeof input.primary !== "boolean") errors.push("Primary must be boolean.");
  if (!nullableText(input.policyId) || !nullableText(input.policyVersion)) errors.push("Policy references must be bounded identifiers or null.");
  if ((input.metric === "GPA" || input.metric === "CGPA" || input.metric === "CLASSIFICATION") && (!text(input.policyId) || !text(input.policyVersion))) errors.push("Policy-based goals require an explicit policy id and version.");
  if (!Number.isSafeInteger(input.revision) || (input.revision as number) < 0) errors.push("Goal revision must be a non-negative safe integer.");
  if (!values(input.status, ["DRAFT", "ACTIVE", "ACHIEVED", "NOT_ACHIEVED", "PAUSED", "ARCHIVED"] as const)) errors.push("Goal lifecycle status is unsupported.");
  return errors;
}

export function validateAcademicGoals(goals: unknown): string[] {
  if (!Array.isArray(goals) || goals.length > 1_000) return ["Goals must be an array of at most 1,000 entries."];
  const errors = goals.flatMap((goal, index) => validateAcademicGoal(goal).map((error) => `goals[${index}]: ${error}`));
  const ids = goals.map((goal) => object(goal) ? goal.goalId : undefined);
  if (new Set(ids).size !== ids.length) errors.push("Goal identities must be unique.");
  const activePrimary = goals.filter((goal) => object(goal) && goal.primary === true && goal.status === "ACTIVE");
  const scopes = activePrimary.map((goal) => `${goal.scope}:${goal.scopeId}`);
  if (new Set(scopes).size !== scopes.length) errors.push("Only one active primary goal is allowed per scope.");
  return errors;
}

const transitions: Record<AcademicGoalStatus, readonly AcademicGoalStatus[]> = {
  DRAFT: ["ACTIVE", "ARCHIVED"], ACTIVE: ["ACHIEVED", "NOT_ACHIEVED", "PAUSED", "ARCHIVED"],
  ACHIEVED: ["ACTIVE", "ARCHIVED"], NOT_ACHIEVED: ["ACTIVE", "ARCHIVED"], PAUSED: ["ACTIVE", "ARCHIVED"], ARCHIVED: [],
};
export function canTransitionAcademicGoal(from: AcademicGoalStatus, to: AcademicGoalStatus) { return from === to || transitions[from].includes(to); }
