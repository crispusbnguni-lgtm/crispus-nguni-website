import { calculate as calculateFormula } from "@/lib/product/formula-registry";

/** Pure, versioned academic computation contracts. These functions never persist results. */
export const ACADEMIC_COMPUTATION_CONTRACT_VERSION = 1 as const;
export const ACADEMIC_NUMERIC_TOLERANCE = 1e-9;
const MAX_ROWS = 10_000;

export type ResultAvailability =
  | "UNCONFIGURED"
  | "NOT_YET_DUE"
  | "PENDING"
  | "MISSING"
  | "AVAILABLE"
  | "DISPUTED"
  | "CORRECTED";
export type VerificationState = "SELF_REPORTED" | "VERIFIED" | "DISPUTED";
export type AcademicOutcome = "UNKNOWN" | "PASS" | "FAIL";
export type AssessmentCategory = "CAT" | "EXAM" | "ASSIGNMENT" | "PRACTICAL" | "ORAL" | "SUPPLEMENTARY" | "OTHER";
export type CalculationView = "OFFICIAL" | "CLEAN_COMPLETED" | "PROJECTED";
export type WeightMethod = "EQUAL" | "CREDIT";
export type RoundingMode = "HALF_UP" | "HALF_EVEN" | "TRUNCATE";

export interface AcademicRoundingRuleV1 {
  mode: RoundingMode;
  decimalPlaces: number;
}

export interface AssessmentInputV1 {
  assessmentId: string;
  courseId: string;
  category: AssessmentCategory;
  maximumMarks: number | null;
  weightPercent: number | null;
  availability: ResultAvailability;
  obtainedMarks: number | null;
  verification: VerificationState;
  outcome: AcademicOutcome;
  attemptId: string;
  correctsResultId?: string | null;
  policyReference?: string | null;
  hypothetical?: boolean;
}

export interface AcademicResultInputV1 {
  resultId: string;
  courseId: string;
  periodId: string;
  availability: ResultAvailability;
  percentage: number | null;
  credits: number | null;
  verification: VerificationState;
  outcome: AcademicOutcome;
  attemptId: string;
  correctsResultId?: string | null;
  policyReference?: string | null;
  hypothetical?: boolean;
}

/** A verified policy is supplied by a future policy service; this module does not create one. */
export interface VerifiedAcademicPolicyV1 {
  contractVersion: 1;
  policyId: string;
  policyVersion: string;
  sourceReference: string;
  verified: true;
  courseWeightMethod: WeightMethod;
  incompleteResults: "UNAVAILABLE" | "EXCLUDE_AS_POLICY";
  confirmedFailureTreatment: "INCLUDE_SCORE" | "UNIT_FAILURE" | "UNSUPPORTED";
  supplementaryTreatment: "REPLACE_ATTEMPT" | "ADD_WEIGHTED_COMPONENT" | "UNSUPPORTED";
  supplementaryAssessmentMaximumPercent: number | "NO_CAP" | null;
  rounding: AcademicRoundingRuleV1;
}

export type ComputationStatus =
  | "OK"
  | "INCOMPLETE"
  | "INVALID_INPUT"
  | "UNAVAILABLE_POLICY"
  | "INSUFFICIENT_DATA"
  | "INFEASIBLE";

export interface ComputationResult<T> {
  contractVersion: 1;
  status: ComputationStatus;
  value?: T;
  provisionalValue?: T;
  reasons: string[];
}

export interface AssessmentAggregateV1 {
  courseId: string;
  view: CalculationView;
  rawPercentage: number;
  displayedPercentage?: number;
  configuredWeightPercent: number;
  remainingWeightPercent: number;
  includedCount: number;
  excludedCount: number;
  excluded: Array<{ assessmentId: string; reason: string }>;
  components: Array<{ assessmentId: string; attemptId: string; category: AssessmentCategory; obtainedMarks: number; maximumMarks: number; weightPercent: number; contribution: number; availability: ResultAvailability; verification: VerificationState; outcome: AcademicOutcome; correctsResultId: string | null }>;
  confirmedFailureCount: number;
  outcome: AcademicOutcome;
  formula: "obtainedMarks / maximumMarks * weightPercent";
  policyReference: string | null;
  hypothetical: boolean;
}

export interface AcademicAverageV1 {
  scope: "COURSE_SET" | "SEMESTER" | "ACADEMIC_YEAR" | "CUMULATIVE";
  view: CalculationView;
  method: WeightMethod;
  average: number;
  denominator: number;
  includedCount: number;
  excludedCount: number;
  includedResultIds: string[];
  includedAttempts: Array<{ resultId: string; attemptId: string; correctsResultId: string | null }>;
  excluded: Array<{ resultId: string; reason: string }>;
  failureCount: number;
  outcome: AcademicOutcome;
  hypothetical: boolean;
  policyReference: string | null;
}

export interface AcademicTargetV1 {
  currentPerformance: number;
  targetPerformance: number;
  targetGap: number;
  requiredRemainingAverage: number | null;
  minimumAchievable: number;
  maximumAchievable: number;
  remainingCount: number;
  remainingWeight: number;
  targetAlreadyMet: boolean;
  feasible: boolean;
  remainingImprovementRequired: number;
  targetSourceReference: string | null;
  targetPolicyVerified: boolean | null;
}

export interface RequiredMarksV1 {
  requiredPercentageOfRemainingAssessment: number;
  requiredMarks: number;
  feasible: boolean;
  targetAlreadyMet: boolean;
  maximumAchievable: number;
}

export interface RecoveryProjectionV1 {
  scenarioId: string;
  scenarioType: "MAKEUP" | "SUPPLEMENTARY" | "CORRECTION" | "HYPOTHETICAL_IMPROVEMENT";
  treatment: "REPLACE_FOR_PROJECTION" | "ADD_WEIGHTED_ATTEMPT";
  originalAggregate: ComputationResult<AssessmentAggregateV1>;
  projectedAggregate: ComputationResult<AssessmentAggregateV1>;
  assumptions: string[];
  persisted: false;
}

const result = <T>(status: ComputationStatus, reasons: string[] = [], value?: T, provisionalValue?: T): ComputationResult<T> => ({
  contractVersion: 1,
  status,
  reasons,
  ...(value === undefined ? {} : { value }),
  ...(provisionalValue === undefined ? {} : { provisionalValue }),
});
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const id = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 128;
const oneOf = <T extends string>(value: unknown, values: readonly T[]): value is T => typeof value === "string" && values.includes(value as T);
const availabilities: readonly ResultAvailability[] = ["UNCONFIGURED", "NOT_YET_DUE", "PENDING", "MISSING", "AVAILABLE", "DISPUTED", "CORRECTED"];
const verificationStates: readonly VerificationState[] = ["SELF_REPORTED", "VERIFIED", "DISPUTED"];
const outcomes: readonly AcademicOutcome[] = ["UNKNOWN", "PASS", "FAIL"];
const categories: readonly AssessmentCategory[] = ["CAT", "EXAM", "ASSIGNMENT", "PRACTICAL", "ORAL", "SUPPLEMENTARY", "OTHER"];

export function validateRoundingRule(rule: AcademicRoundingRuleV1): string[] {
  if (!rule || !oneOf(rule.mode, ["HALF_UP", "HALF_EVEN", "TRUNCATE"] as const)) return ["Rounding mode is unsupported."];
  if (!Number.isInteger(rule.decimalPlaces) || rule.decimalPlaces < 0 || rule.decimalPlaces > 8) return ["Rounding decimal places must be an integer from 0 to 8."];
  return [];
}

/** Round only at a caller-selected boundary. Inputs use finite JavaScript numbers, not arbitrary precision decimals. */
export function roundAcademicValue(value: number, rule: AcademicRoundingRuleV1): number {
  if (!finite(value) || validateRoundingRule(rule).length) throw new RangeError("A finite value and valid explicit rounding rule are required.");
  const scale = 10 ** rule.decimalPlaces;
  const scaled = Math.abs(value) * scale;
  if (!Number.isFinite(scaled) || scaled > Number.MAX_SAFE_INTEGER) throw new RangeError("Rounded value exceeds the supported numeric range.");
  const lower = Math.floor(scaled);
  const fraction = scaled - lower;
  let rounded: number;
  if (rule.mode === "TRUNCATE") rounded = lower;
  else if (fraction > 0.5 + ACADEMIC_NUMERIC_TOLERANCE) rounded = lower + 1;
  else if (fraction < 0.5 - ACADEMIC_NUMERIC_TOLERANCE) rounded = lower;
  else if (rule.mode === "HALF_UP") rounded = lower + 1;
  else rounded = lower % 2 === 0 ? lower : lower + 1;
  const signed = Math.sign(value) * rounded / scale;
  return Object.is(signed, -0) ? 0 : signed;
}

export function validateAssessmentInput(input: unknown): string[] {
  if (!input || typeof input !== "object" || Array.isArray(input)) return ["Assessment input must be an object."];
  const item = input as Partial<AssessmentInputV1>;
  const errors: string[] = [];
  if (!id(item.assessmentId) || !id(item.courseId) || !id(item.attemptId)) errors.push("Assessment, course and attempt identities are required.");
  if (!oneOf(item.category, categories)) errors.push("Assessment category is unsupported.");
  if (item.maximumMarks === null) {
    if (item.availability !== "UNCONFIGURED") errors.push("Only an unconfigured assessment may omit its maximum marks.");
  } else if (!finite(item.maximumMarks) || item.maximumMarks <= 0 || item.maximumMarks > 1_000_000) errors.push("Maximum marks must be finite, positive and at most 1,000,000.");
  if (item.weightPercent !== null && (!finite(item.weightPercent) || item.weightPercent < 0 || item.weightPercent > 100)) errors.push("Assessment weight must be null or between 0 and 100 percent.");
  if (!oneOf(item.availability, availabilities)) errors.push("Result availability is unsupported.");
  if (!oneOf(item.verification, verificationStates)) errors.push("Verification state is unsupported.");
  if (!oneOf(item.outcome, outcomes)) errors.push("Academic outcome is unsupported.");
  if (item.availability === "AVAILABLE" || item.availability === "CORRECTED") {
    if (!finite(item.obtainedMarks) || !finite(item.maximumMarks) || item.maximumMarks <= 0 || item.obtainedMarks < 0 || item.obtainedMarks > item.maximumMarks) errors.push("Available marks must be finite and within the inclusive range 0 to maximum marks.");
  } else if (item.obtainedMarks !== null) errors.push("Unavailable, missing or disputed results must not carry numeric marks.");
  if (item.availability === "DISPUTED" && item.verification !== "DISPUTED") errors.push("A disputed result must use the disputed verification state.");
  if (item.verification === "DISPUTED" && item.availability !== "DISPUTED") errors.push("Disputed verification requires disputed result availability.");
  if (item.availability === "CORRECTED" && !id(item.correctsResultId)) errors.push("A corrected result must identify the result it supersedes.");
  if (item.correctsResultId !== undefined && item.correctsResultId !== null && !id(item.correctsResultId)) errors.push("Correction provenance must be a bounded result identity.");
  if (item.policyReference !== undefined && item.policyReference !== null && !id(item.policyReference)) errors.push("Policy reference must be a bounded identity.");
  if (item.hypothetical !== undefined && typeof item.hypothetical !== "boolean") errors.push("Hypothetical marker must be boolean.");
  return errors;
}

function validPolicy(policy: VerifiedAcademicPolicyV1 | undefined): string | null {
  if (!policy || policy.contractVersion !== 1 || policy.verified !== true || !id(policy.policyId) || !id(policy.policyVersion) || !id(policy.sourceReference)) return null;
  if (!oneOf(policy.courseWeightMethod, ["EQUAL", "CREDIT"] as const) || !oneOf(policy.incompleteResults, ["UNAVAILABLE", "EXCLUDE_AS_POLICY"] as const) || !oneOf(policy.confirmedFailureTreatment, ["INCLUDE_SCORE", "UNIT_FAILURE", "UNSUPPORTED"] as const) || !oneOf(policy.supplementaryTreatment, ["REPLACE_ATTEMPT", "ADD_WEIGHTED_COMPONENT", "UNSUPPORTED"] as const)) return null;
  if (policy.supplementaryAssessmentMaximumPercent !== "NO_CAP" && policy.supplementaryAssessmentMaximumPercent !== null && (!finite(policy.supplementaryAssessmentMaximumPercent) || policy.supplementaryAssessmentMaximumPercent < 0 || policy.supplementaryAssessmentMaximumPercent > 100)) return null;
  if (validateRoundingRule(policy.rounding).length) return null;
  return policy.sourceReference;
}

export interface AssessmentCalculationInputV1 {
  contractVersion: 1;
  courseId: string;
  view: CalculationView;
  assessments: AssessmentInputV1[];
  policy?: VerifiedAcademicPolicyV1;
}

/** Weighted component formula; incomplete weights or unavailable required results are never renormalized. */
export function calculateAssessmentAggregate(input: AssessmentCalculationInputV1): ComputationResult<AssessmentAggregateV1> {
  if (!input || input.contractVersion !== 1 || !id(input.courseId) || !oneOf(input.view, ["OFFICIAL", "CLEAN_COMPLETED", "PROJECTED"] as const) || !Array.isArray(input.assessments) || input.assessments.length === 0 || input.assessments.length > MAX_ROWS) return result("INVALID_INPUT", ["Versioned assessment inputs are required."]);
  if (input.view === "OFFICIAL" && !validPolicy(input.policy)) return result("UNAVAILABLE_POLICY", ["A verified, versioned policy is required for official computation."]);
  if (input.view === "OFFICIAL" && input.assessments.some((assessment) => assessment?.policyReference !== input.policy?.sourceReference)) return result("UNAVAILABLE_POLICY", ["Every official assessment must cite the exact verified policy source."]);
  if (input.view === "OFFICIAL" && input.policy?.confirmedFailureTreatment === "UNSUPPORTED") return result("UNAVAILABLE_POLICY", ["The supplied policy does not define confirmed-failure treatment."]);
  const errors = input.assessments.flatMap((assessment) => validateAssessmentInput(assessment));
  if (errors.length) return result("INVALID_INPUT", [...new Set(errors)]);
  if (input.assessments.some((assessment) => assessment.courseId !== input.courseId)) return result("INVALID_INPUT", ["All assessments must belong to the requested course."]);
  if (new Set(input.assessments.map((assessment) => assessment.assessmentId)).size !== input.assessments.length) return result("INVALID_INPUT", ["Assessment identities must be unique within one calculation."]);
  if (input.view === "PROJECTED" && !input.assessments.some((assessment) => assessment.hypothetical === true)) return result("INVALID_INPUT", ["Projected computation requires at least one explicitly hypothetical assessment."]);
  const excluded: AssessmentAggregateV1["excluded"] = [];
  const components: AssessmentAggregateV1["components"] = [];
  const missingWeight = input.assessments.filter((assessment) => assessment.weightPercent === null);
  if (missingWeight.length) for (const item of missingWeight) excluded.push({ assessmentId: item.assessmentId, reason: "WEIGHT_UNCONFIGURED" });
  const configured = input.assessments.reduce((sum, item) => sum + (item.weightPercent ?? 0), 0);
  if (configured > 100 + ACADEMIC_NUMERIC_TOLERANCE) return result("INVALID_INPUT", ["Configured assessment weights exceed 100 percent; weights are not normalized."]);
  const remainingWeight = Math.max(0, 100 - configured);
  let contribution = 0;
  let availableCount = 0;
  let failures = 0;
  for (const item of input.assessments) {
    if (item.weightPercent === null) continue;
    if (item.availability !== "AVAILABLE" && item.availability !== "CORRECTED") {
      excluded.push({ assessmentId: item.assessmentId, reason: item.availability });
      continue;
    }
    const weightedPart = ((item.obtainedMarks as number) / (item.maximumMarks as number)) * item.weightPercent;
    if (!Number.isFinite(weightedPart)) return result("INVALID_INPUT", ["Assessment contribution exceeds finite numeric range."]);
    contribution += weightedPart;
    components.push({ assessmentId: item.assessmentId, attemptId: item.attemptId, category: item.category, obtainedMarks: item.obtainedMarks as number, maximumMarks: item.maximumMarks as number, weightPercent: item.weightPercent, contribution: weightedPart, availability: item.availability, verification: item.verification, outcome: item.outcome, correctsResultId: item.correctsResultId ?? null });
    availableCount++;
    if (item.outcome === "FAIL") failures++;
  }
  const weightsComplete = Math.abs(configured - 100) <= ACADEMIC_NUMERIC_TOLERANCE && missingWeight.length === 0;
  const resultsComplete = availableCount === input.assessments.length;
  const reasons: string[] = [];
  if (!weightsComplete) reasons.push("ASSESSMENT_WEIGHTS_INCOMPLETE");
  if (!resultsComplete) reasons.push("ASSESSMENT_RESULTS_INCOMPLETE");
  const hasHypothetical = input.assessments.some((assessment) => assessment.hypothetical === true);
  const outcome: AcademicOutcome = input.view === "OFFICIAL" && failures > 0 && input.policy?.confirmedFailureTreatment === "UNIT_FAILURE" ? "FAIL" : "UNKNOWN";
  const aggregate: AssessmentAggregateV1 = {
    courseId: input.courseId,
    view: input.view,
    rawPercentage: contribution,
    ...(input.view === "OFFICIAL" && input.policy ? { displayedPercentage: roundAcademicValue(contribution, input.policy.rounding) } : {}),
    configuredWeightPercent: configured,
    remainingWeightPercent: remainingWeight,
    includedCount: availableCount,
    excludedCount: excluded.length,
    excluded,
    components,
    confirmedFailureCount: failures,
    outcome,
    formula: "obtainedMarks / maximumMarks * weightPercent",
    policyReference: input.view === "OFFICIAL" ? input.policy?.sourceReference ?? null : null,
    hypothetical: hasHypothetical,
  };
  if (!weightsComplete || !resultsComplete) return result("INCOMPLETE", reasons, undefined, aggregate);
  return result("OK", [], aggregate);
}

export interface AcademicAverageInputV1 {
  contractVersion: 1;
  scope: AcademicAverageV1["scope"];
  view: CalculationView;
  method: WeightMethod;
  results: AcademicResultInputV1[];
  policy?: VerifiedAcademicPolicyV1;
  assumptions?: string[];
}

function validateAcademicRecord(item: AcademicResultInputV1): string[] {
  if (!item || typeof item !== "object" || Array.isArray(item)) return ["Each academic result must be an object."];
  const errors: string[] = [];
  if (!id(item.resultId) || !id(item.courseId) || !id(item.periodId) || !id(item.attemptId)) errors.push("Result, course, period and attempt identities are required.");
  if (!oneOf(item.availability, availabilities) || !oneOf(item.verification, verificationStates) || !oneOf(item.outcome, outcomes)) errors.push("Result states are unsupported.");
  if (item.percentage !== null && (!finite(item.percentage) || item.percentage < 0 || item.percentage > 100)) errors.push("Result percentage must be null or from 0 to 100.");
  if (item.credits !== null && (!finite(item.credits) || item.credits <= 0 || item.credits > 1000)) errors.push("Credits must be null or finite, positive and at most 1,000.");
  if ((item.availability === "AVAILABLE" || item.availability === "CORRECTED") !== (item.percentage !== null)) errors.push("Only available numeric results carry a percentage; zero remains a valid numeric result.");
  if (item.availability === "CORRECTED" && !id(item.correctsResultId)) errors.push("Corrected results must identify the superseded result.");
  if (item.availability === "DISPUTED" && item.verification !== "DISPUTED") errors.push("Disputed results require disputed verification.");
  if (item.verification === "DISPUTED" && item.availability !== "DISPUTED") errors.push("Disputed verification requires disputed availability.");
  if (item.hypothetical !== undefined && typeof item.hypothetical !== "boolean") errors.push("Hypothetical marker must be boolean.");
  if (item.policyReference !== undefined && item.policyReference !== null && !id(item.policyReference)) errors.push("Policy reference must be a bounded identity.");
  return errors;
}

/** Reuses the existing generic weighted-mean formula only after academic eligibility and policy checks. */
export function calculateAcademicAverage(input: AcademicAverageInputV1): ComputationResult<AcademicAverageV1> {
  if (!input || input.contractVersion !== 1 || !oneOf(input.scope, ["COURSE_SET", "SEMESTER", "ACADEMIC_YEAR", "CUMULATIVE"] as const) || !oneOf(input.view, ["OFFICIAL", "CLEAN_COMPLETED", "PROJECTED"] as const) || !oneOf(input.method, ["EQUAL", "CREDIT"] as const) || !Array.isArray(input.results) || input.results.length > MAX_ROWS) return result("INVALID_INPUT", ["Versioned academic result inputs are required."]);
  if (input.view === "OFFICIAL" && !validPolicy(input.policy)) return result("UNAVAILABLE_POLICY", ["A verified, versioned policy is required for official computation."]);
  if (input.view === "OFFICIAL" && input.results.some((row) => row?.policyReference !== input.policy?.sourceReference)) return result("UNAVAILABLE_POLICY", ["Every official result must cite the exact verified policy source."]);
  if (input.view === "OFFICIAL" && input.policy?.courseWeightMethod !== input.method) return result("UNAVAILABLE_POLICY", ["The requested average method does not match the supplied verified policy."]);
  if (input.view === "PROJECTED" && (!Array.isArray(input.assumptions) || input.assumptions.length === 0 || input.assumptions.length > 20 || input.assumptions.some((assumption) => typeof assumption !== "string" || assumption.trim().length === 0 || assumption.length > 500) || !input.results.some((row) => row.hypothetical === true))) return result("INVALID_INPUT", ["Projected averages require bounded explicit assumptions and at least one explicitly hypothetical row."]);
  const errors = input.results.flatMap(validateAcademicRecord);
  if (errors.length) return result("INVALID_INPUT", [...new Set(errors)]);
  if (new Set(input.results.map((row) => row.resultId)).size !== input.results.length) return result("INVALID_INPUT", ["Result identities must be unique within one calculation."]);
  const included: AcademicResultInputV1[] = [];
  const excluded: AcademicAverageV1["excluded"] = [];
  for (const row of input.results) {
    if (row.availability === "AVAILABLE" || row.availability === "CORRECTED") included.push(row);
    else excluded.push({ resultId: row.resultId, reason: row.availability });
  }
  if (input.view === "OFFICIAL" && excluded.length && input.policy?.incompleteResults === "UNAVAILABLE") return result("INCOMPLETE", ["The verified policy requires complete results.", ...excluded.map((item) => `${item.resultId}:${item.reason}`)]);
  if (input.view === "OFFICIAL" && input.policy?.confirmedFailureTreatment === "UNSUPPORTED" && included.some((row) => row.outcome === "FAIL")) return result("UNAVAILABLE_POLICY", ["The supplied policy does not define treatment of confirmed failures."]);
  if (included.length === 0) return result("INSUFFICIENT_DATA", ["No eligible completed numeric results are available."]);
  const repeatedCourses = included.map((row) => row.courseId).filter((courseId, index, all) => all.indexOf(courseId) !== index);
  if (repeatedCourses.length) return result("INCOMPLETE", [...new Set(repeatedCourses)].map((courseId) => `${courseId}:MULTIPLE_ATTEMPTS_REQUIRE_EXPLICIT_SELECTION`));
  const missingCredits = input.method === "CREDIT" ? included.filter((row) => row.credits === null) : [];
  if (missingCredits.length) return result("INCOMPLETE", missingCredits.map((row) => `${row.resultId}:CREDIT_UNAVAILABLE`));
  const values = included.map((row) => row.percentage as number);
  const weights = input.method === "EQUAL" ? values.map(() => 1) : included.map((row) => row.credits as number);
  const computed = calculateFormula("math.weighted-mean", { values, weights });
  if (!computed.ok) return result("INVALID_INPUT", [computed.message]);
  const average: AcademicAverageV1 = {
    scope: input.scope,
    view: input.view,
    method: input.method,
    average: computed.value,
    denominator: weights.reduce((sum, weight) => sum + weight, 0),
    includedCount: included.length,
    excludedCount: excluded.length,
    includedResultIds: included.map((row) => row.resultId),
    includedAttempts: included.map((row) => ({ resultId: row.resultId, attemptId: row.attemptId, correctsResultId: row.correctsResultId ?? null })),
    excluded,
    failureCount: included.filter((row) => row.outcome === "FAIL").length,
    outcome: input.view === "OFFICIAL" && input.policy?.confirmedFailureTreatment === "UNIT_FAILURE" && included.some((row) => row.outcome === "FAIL") ? "FAIL" : "UNKNOWN",
    hypothetical: input.view === "PROJECTED",
    policyReference: input.view === "OFFICIAL" ? input.policy?.sourceReference ?? null : null,
  };
  return result("OK", [], average);
}

export interface AcademicTargetInputV1 {
  contractVersion: 1;
  completedValues: number[];
  remainingCount: number;
  targetPerformance: number;
  targetSource: { kind: "USER_PERCENT" } | { kind: "POLICY_VALUE"; sourceReference: string; verified: boolean };
  completedWeights?: number[];
  remainingWeight?: number;
  minimumPermitted?: number;
  maximumPermitted?: number;
}

export function calculateAcademicTarget(input: AcademicTargetInputV1): ComputationResult<AcademicTargetV1> {
  if (!input || input.contractVersion !== 1 || !Array.isArray(input.completedValues) || input.completedValues.length > MAX_ROWS || !Number.isInteger(input.remainingCount) || input.remainingCount < 0 || input.remainingCount > MAX_ROWS || !finite(input.targetPerformance) || !input.targetSource || !oneOf(input.targetSource.kind, ["USER_PERCENT", "POLICY_VALUE"] as const) || (input.targetSource.kind === "POLICY_VALUE" && (!id(input.targetSource.sourceReference) || typeof input.targetSource.verified !== "boolean"))) return result("INVALID_INPUT", ["Target inputs and their source are invalid."]);
  const min = input.minimumPermitted ?? 0;
  const max = input.maximumPermitted ?? 100;
  const hasWeights = input.completedWeights !== undefined || input.remainingWeight !== undefined;
  if (!finite(min) || !finite(max) || min < 0 || max <= min || input.targetPerformance < min || input.targetPerformance > max || input.completedValues.some((value) => !finite(value) || value < min || value > max) || (hasWeights && (!Array.isArray(input.completedWeights) || input.completedWeights.length !== input.completedValues.length || input.completedWeights.some((weight) => !finite(weight) || weight <= 0 || weight > 1000) || !finite(input.remainingWeight) || input.remainingWeight < 0 || input.remainingWeight > 10_000 || (input.remainingCount === 0 && input.remainingWeight !== 0) || (input.remainingCount > 0 && input.remainingWeight === 0)))) return result("INVALID_INPUT", ["Target values, source and completed/remaining weights must fit the explicit permitted ranges."]);
  if (input.completedValues.length === 0) return result("INSUFFICIENT_DATA", ["At least one completed numeric result is required."]);
  const completedWeights = input.completedWeights ?? input.completedValues.map(() => 1);
  const remainingWeight = input.remainingWeight ?? input.remainingCount;
  const completedWeight = completedWeights.reduce((sum, weight) => sum + weight, 0);
  if (!Number.isFinite(completedWeight) || completedWeight <= 0 || completedWeight + remainingWeight <= 0) return result("INVALID_INPUT", ["Completed and remaining weight denominator must be positive and finite."]);
  const computedCurrent = calculateFormula("math.weighted-mean", { values: input.completedValues, weights: completedWeights });
  if (!computedCurrent.ok) return result("INVALID_INPUT", [computedCurrent.message]);
  const current = computedCurrent.value;
  const completedSum = current * completedWeight;
  const targetGap = Math.max(0, input.targetPerformance - current);
  const targetAlreadyMet = current + ACADEMIC_NUMERIC_TOLERANCE >= input.targetPerformance;
  const totalWeight = completedWeight + remainingWeight;
  const maximumAchievable = (completedSum + remainingWeight * max) / totalWeight;
  const minimumAchievable = (completedSum + remainingWeight * min) / totalWeight;
  const requiredRaw = remainingWeight === 0 ? (targetAlreadyMet ? 0 : null) : (input.targetPerformance * totalWeight - completedSum) / remainingWeight;
  const required = requiredRaw === null ? null : Math.max(0, requiredRaw);
  const feasible = targetAlreadyMet || (required !== null && required <= max + ACADEMIC_NUMERIC_TOLERANCE && required >= min - ACADEMIC_NUMERIC_TOLERANCE);
  const target: AcademicTargetV1 = {
    currentPerformance: current,
    targetPerformance: input.targetPerformance,
    targetGap,
    requiredRemainingAverage: required,
    minimumAchievable,
    maximumAchievable,
    remainingCount: input.remainingCount,
    remainingWeight,
    targetAlreadyMet,
    feasible,
    remainingImprovementRequired: required === null ? Math.max(0, input.targetPerformance - current) : Math.max(0, required - current),
    targetSourceReference: input.targetSource.kind === "POLICY_VALUE" ? input.targetSource.sourceReference : null,
    targetPolicyVerified: input.targetSource.kind === "POLICY_VALUE" ? input.targetSource.verified : null,
  };
  return feasible ? result("OK", [], target) : result("INFEASIBLE", ["Required remaining performance exceeds the permitted maximum or no remaining results can change the outcome."], target);
}

export interface RequiredMarksInputV1 {
  contractVersion: 1;
  currentContribution: number;
  completedWeightPercent: number;
  remainingWeightPercent: number;
  targetPercent: number;
  maximumMarks: number;
}

export function calculateRequiredRemainingMarks(input: RequiredMarksInputV1): ComputationResult<RequiredMarksV1> {
  if (!input || input.contractVersion !== 1 || ![input.currentContribution, input.completedWeightPercent, input.remainingWeightPercent, input.targetPercent, input.maximumMarks].every(finite) || input.currentContribution < 0 || input.currentContribution > 100 || input.completedWeightPercent < 0 || input.remainingWeightPercent <= 0 || input.completedWeightPercent + input.remainingWeightPercent > 100 + ACADEMIC_NUMERIC_TOLERANCE || input.targetPercent < 0 || input.targetPercent > 100 || input.maximumMarks <= 0) return result("INVALID_INPUT", ["Remaining assessment inputs are invalid or have no positive remaining weight."]);
  const targetAlreadyMet = input.currentContribution + ACADEMIC_NUMERIC_TOLERANCE >= input.targetPercent;
  if (Math.abs(input.completedWeightPercent + input.remainingWeightPercent - 100) > ACADEMIC_NUMERIC_TOLERANCE) return result("INCOMPLETE", ["Configured and remaining assessment weights must total exactly 100 percent; no normalization is applied."]);
  const requiredPct = targetAlreadyMet ? 0 : (input.targetPercent - input.currentContribution) / input.remainingWeightPercent * 100;
  const requiredMarks = requiredPct / 100 * input.maximumMarks;
  const maximumAchievable = input.currentContribution + input.remainingWeightPercent;
  const value = { requiredPercentageOfRemainingAssessment: requiredPct, requiredMarks, feasible: requiredMarks <= input.maximumMarks + ACADEMIC_NUMERIC_TOLERANCE, targetAlreadyMet, maximumAchievable };
  return value.feasible ? result("OK", [], value) : result("INFEASIBLE", ["Required remaining marks exceed the assessment maximum."], value);
}

export interface RecoveryScenarioInputV1 {
  contractVersion: 1;
  scenarioId: string;
  scenarioType: RecoveryProjectionV1["scenarioType"];
  treatment: RecoveryProjectionV1["treatment"];
  courseId: string;
  assessments: AssessmentInputV1[];
  assessmentId: string;
  hypotheticalObtainedMarks: number;
  hypotheticalMaximumMarks?: number;
  hypotheticalWeightPercent?: number;
  attemptId: string;
  policy?: VerifiedAcademicPolicyV1;
}

/** A scenario copies inputs and never changes the source array or persists a result. */
export function simulateRecovery(input: RecoveryScenarioInputV1): ComputationResult<RecoveryProjectionV1> {
  if (!input || input.contractVersion !== 1 || !id(input.scenarioId) || !id(input.courseId) || !id(input.assessmentId) || !id(input.attemptId) || !oneOf(input.scenarioType, ["MAKEUP", "SUPPLEMENTARY", "CORRECTION", "HYPOTHETICAL_IMPROVEMENT"] as const) || !oneOf(input.treatment, ["REPLACE_FOR_PROJECTION", "ADD_WEIGHTED_ATTEMPT"] as const) || !finite(input.hypotheticalObtainedMarks) || !Array.isArray(input.assessments)) return result("INVALID_INPUT", ["Recovery scenario inputs are invalid."]);
  const recoveryPolicyRef = input.scenarioType === "SUPPLEMENTARY" ? validPolicy(input.policy) : null;
  if (input.scenarioType === "SUPPLEMENTARY" && !recoveryPolicyRef) return result("UNAVAILABLE_POLICY", ["A verified policy specifying supplementary treatment and cap is required."]);
  if (input.scenarioType === "SUPPLEMENTARY" && (input.policy?.supplementaryTreatment === "UNSUPPORTED" || input.policy?.supplementaryAssessmentMaximumPercent === null)) return result("UNAVAILABLE_POLICY", ["The supplied policy does not define supplementary treatment or an explicit cap/no-cap rule."]);
  if (input.scenarioType === "SUPPLEMENTARY" && ((input.treatment === "REPLACE_FOR_PROJECTION" && input.policy?.supplementaryTreatment !== "REPLACE_ATTEMPT") || (input.treatment === "ADD_WEIGHTED_ATTEMPT" && input.policy?.supplementaryTreatment !== "ADD_WEIGHTED_COMPONENT"))) return result("UNAVAILABLE_POLICY", ["The requested supplementary scenario does not match its verified policy treatment."]);
  const original = calculateAssessmentAggregate({ contractVersion: 1, courseId: input.courseId, view: "CLEAN_COMPLETED", assessments: input.assessments });
  let projected: AssessmentInputV1[];
  if (input.treatment === "REPLACE_FOR_PROJECTION") {
    const index = input.assessments.findIndex((item) => item.assessmentId === input.assessmentId && item.courseId === input.courseId);
    if (index < 0) return result("INVALID_INPUT", ["Projection replacement must identify an existing assessment."]);
    const existing = input.assessments[index];
    const maximum = input.hypotheticalMaximumMarks ?? existing.maximumMarks;
    if (!finite(maximum) || maximum <= 0 || input.hypotheticalObtainedMarks < 0 || input.hypotheticalObtainedMarks > maximum) return result("INVALID_INPUT", ["Hypothetical marks must fit the explicitly selected maximum."]);
    const cap = input.scenarioType === "SUPPLEMENTARY" && typeof input.policy?.supplementaryAssessmentMaximumPercent === "number" ? input.policy.supplementaryAssessmentMaximumPercent : null;
    const cappedMarks = cap === null ? input.hypotheticalObtainedMarks : Math.min(input.hypotheticalObtainedMarks, maximum * cap / 100);
    projected = input.assessments.map((item, rowIndex) => rowIndex === index ? { ...item, maximumMarks: maximum, obtainedMarks: cappedMarks, availability: "AVAILABLE", verification: "SELF_REPORTED", outcome: "UNKNOWN", attemptId: input.attemptId, hypothetical: true } : { ...item });
  } else {
    if (input.assessments.some((item) => item.assessmentId === input.assessmentId)) return result("INVALID_INPUT", ["Supplementary projection identity must not collide with an existing assessment."]);
    const maximum = input.hypotheticalMaximumMarks;
    const weight = input.hypotheticalWeightPercent;
    if (!finite(maximum) || maximum <= 0 || !finite(weight) || weight < 0 || weight > 100 || input.hypotheticalObtainedMarks < 0 || input.hypotheticalObtainedMarks > maximum) return result("INVALID_INPUT", ["An additional attempt requires explicit valid maximum marks and weight."]);
    const cap = input.scenarioType === "SUPPLEMENTARY" && typeof input.policy?.supplementaryAssessmentMaximumPercent === "number" ? input.policy.supplementaryAssessmentMaximumPercent : null;
    const cappedMarks = cap === null ? input.hypotheticalObtainedMarks : Math.min(input.hypotheticalObtainedMarks, maximum * cap / 100);
    projected = [...input.assessments.map((item) => ({ ...item })), { assessmentId: input.assessmentId, courseId: input.courseId, category: "SUPPLEMENTARY", maximumMarks: maximum, weightPercent: weight, availability: "AVAILABLE", obtainedMarks: cappedMarks, verification: "SELF_REPORTED", outcome: "UNKNOWN", attemptId: input.attemptId, hypothetical: true }];
  }
  const projectedAggregate = calculateAssessmentAggregate({ contractVersion: 1, courseId: input.courseId, view: "PROJECTED", assessments: projected });
  const projection: RecoveryProjectionV1 = {
    scenarioId: input.scenarioId,
    scenarioType: input.scenarioType,
    treatment: input.treatment,
    originalAggregate: original,
    projectedAggregate,
    assumptions: ["Scenario inputs are hypothetical and do not modify actual records.", input.treatment === "REPLACE_FOR_PROJECTION" ? "The selected result is replaced only inside this in-memory projection." : "The additional attempt is included only with the explicitly supplied assessment weight.", ...(recoveryPolicyRef ? [`Supplementary treatment follows verified policy ${recoveryPolicyRef}.`] : []), ...(input.scenarioType === "SUPPLEMENTARY" && typeof input.policy?.supplementaryAssessmentMaximumPercent === "number" ? [`Projected supplementary assessment is capped at ${input.policy.supplementaryAssessmentMaximumPercent} percent of its maximum.`] : [])],
    persisted: false,
  };
  return result("OK", [], projection);
}
