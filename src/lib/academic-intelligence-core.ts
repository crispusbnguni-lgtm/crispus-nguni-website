import {
  calculateAcademicAverage,
  calculateAcademicTarget,
  calculateAssessmentAggregate,
  simulateRecovery,
  type AcademicAverageInputV1,
  type AcademicTargetInputV1,
  type AssessmentCalculationInputV1,
  type AcademicResultInputV1,
  type VerifiedAcademicPolicyV1,
  type RecoveryScenarioInputV1,
} from "@/lib/academic-computation";
import {
  validateAcademicGoals,
  validateAcademicResultLedger,
  type AcademicGoalV1,
  type AcademicResultLedgerRecordV1,
} from "@/lib/academic-intelligence-contracts";

export interface AcademicTargetEvaluationV1 {
  goalId: string;
  completedValues: number[];
  completedWeights?: number[];
  remainingCount: number;
  remainingWeight?: number;
  targetPolicyReference?: string;
}
export interface AcademicIntelligenceRequestV1 {
  contractVersion: 1;
  calculation: Omit<AcademicAverageInputV1, "contractVersion" | "results">;
  results: AcademicResultInputV1[];
  assessments: AssessmentCalculationInputV1[];
  recoveryScenarios?: RecoveryScenarioInputV1[];
  goals: AcademicGoalV1[];
  goalEvaluations: AcademicTargetEvaluationV1[];
  ledgerRecords?: AcademicResultLedgerRecordV1[];
  policy?: VerifiedAcademicPolicyV1;
}

export function computeAcademicIntelligence(input: AcademicIntelligenceRequestV1) {
  if (!input || input.contractVersion !== 1) return { ok: false as const, status: 400, code: "INVALID_CONTRACT", errors: ["Academic Intelligence contract version is unsupported."] };
  const ledgerErrors = validateAcademicResultLedger(input.ledgerRecords ?? []);
  const goalErrors = validateAcademicGoals(input.goals);
  if (ledgerErrors.length || goalErrors.length) return { ok: false as const, status: 400, code: "INVALID_INPUT", errors: [...ledgerErrors, ...goalErrors] };
  const average = calculateAcademicAverage({ ...input.calculation, contractVersion: 1, results: input.results, ...(input.policy ? { policy: input.policy } : {}) });
  const assessmentAggregates = input.assessments.map((assessment) => calculateAssessmentAggregate({ ...assessment, contractVersion: 1, ...(input.policy ? { policy: input.policy } : {}) }));
  const recoveryProjections = (input.recoveryScenarios ?? []).map((scenario) => simulateRecovery({ ...scenario, contractVersion: 1, ...(input.policy ? { policy: input.policy } : {}) }));
  const evaluations = input.goalEvaluations.map((target) => {
    const goal = input.goals.find((candidate) => candidate.goalId === target.goalId && candidate.status === "ACTIVE");
    if (!goal) return { goalId: target.goalId, status: "GOAL_UNAVAILABLE" as const, result: { contractVersion: 1 as const, status: "INVALID_INPUT" as const, reasons: ["An active matching goal is required."] } };
    if (goal.metric !== "PERCENTAGE_MEAN" || typeof goal.targetValue !== "number") return { goalId: goal.goalId, status: "UNAVAILABLE_POLICY" as const, result: { contractVersion: 1 as const, status: "UNAVAILABLE_POLICY" as const, reasons: ["This goal metric requires a verified policy calculation not supported by the current deterministic engine."] } };
    const targetInput: AcademicTargetInputV1 = {
      contractVersion: 1, completedValues: target.completedValues,
      ...(target.completedWeights ? { completedWeights: target.completedWeights } : {}), remainingCount: target.remainingCount,
      ...(target.remainingWeight !== undefined ? { remainingWeight: target.remainingWeight } : {}), targetPerformance: goal.targetValue,
      targetSource: target.targetPolicyReference ? { kind: "POLICY_VALUE", sourceReference: target.targetPolicyReference, verified: Boolean(input.policy?.verified && input.policy.sourceReference === target.targetPolicyReference) } : { kind: "USER_PERCENT" },
    };
    const result = calculateAcademicTarget(targetInput);
    return { goalId: goal.goalId, status: result.status === "OK" ? (result.value?.targetAlreadyMet ? "TARGET_ACHIEVED" as const : "TARGET_NOT_YET_ACHIEVED" as const) : result.status, result };
  });
  return { ok: true as const, contractVersion: 1 as const, average, assessments: assessmentAggregates, recoveryProjections, goals: evaluations, persisted: false as const, generatedAt: new Date().toISOString() };
}
