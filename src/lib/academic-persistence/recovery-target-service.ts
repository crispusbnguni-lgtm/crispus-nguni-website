import {
  calculateAcademicTarget,
  simulateRecovery,
  type AcademicTargetInputV1,
  type RecoveryScenarioInputV1,
} from "../academic-computation.ts";

export type RecoveryTargetInput = Readonly<{
  scenario: RecoveryScenarioInputV1;
  targetPerformance: number;
}>;

/** Compare one course's clean and hypothetical outcomes against a personal percentage target. */
export function projectRecoveryTarget(input: RecoveryTargetInput) {
  const recovery = simulateRecovery(input.scenario);
  const projection = recovery.value;
  if (!projection) return { recovery, cleanTarget: null, projectedTarget: null, persisted: false as const };

  const compare = (aggregate: typeof projection.originalAggregate) => {
    if (aggregate.status !== "OK" || !aggregate.value || aggregate.value.remainingWeightPercent > 0) return null;
    const target: AcademicTargetInputV1 = {
      contractVersion: 1,
      completedValues: [aggregate.value.rawPercentage],
      remainingCount: 0,
      targetPerformance: input.targetPerformance,
      targetSource: { kind: "USER_PERCENT" },
    };
    return calculateAcademicTarget(target);
  };

  return {
    recovery,
    cleanTarget: compare(projection.originalAggregate),
    projectedTarget: compare(projection.projectedAggregate),
    persisted: false as const,
  };
}
