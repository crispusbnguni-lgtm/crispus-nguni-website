import { parseExactDecimal } from "./decimal-input.ts";

export type GoalMetric = "PERCENTAGE_MEAN" | "GPA" | "CGPA" | "CLASSIFICATION" | "CUSTOM";
export type GoalStatus = "DRAFT" | "ACTIVE" | "ACHIEVED" | "NOT_ACHIEVED" | "PAUSED" | "ARCHIVED";
export type GoalScope = "COURSE" | "TERM" | "SEMESTER" | "ACADEMIC_YEAR" | "CUMULATIVE" | "CUSTOM";
export type PersonalGoalInput = { metric: GoalMetric; targetValue: string; targetScaleMaximum?: string | null; targetLabel?: string | null; policyId?: string | null; effectiveFrom: string; effectiveTo?: string | null };

const isoDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
const transitions: Record<GoalStatus, readonly GoalStatus[]> = {
  DRAFT: ["ACTIVE", "ARCHIVED"], ACTIVE: ["PAUSED", "ACHIEVED", "NOT_ACHIEVED", "ARCHIVED"],
  PAUSED: ["ACTIVE", "ARCHIVED"], ACHIEVED: ["ARCHIVED"], NOT_ACHIEVED: ["ARCHIVED"], ARCHIVED: [],
};

export function validatePersonalGoal(input: PersonalGoalInput): string[] {
  const errors: string[] = [];
  if (!["PERCENTAGE_MEAN", "GPA", "CGPA", "CLASSIFICATION", "CUSTOM"].includes(input.metric)) errors.push("GOAL_METRIC_INVALID");
  if (!isoDate(input.effectiveFrom) || (input.effectiveTo != null && !isoDate(input.effectiveTo)) || (input.effectiveTo && input.effectiveFrom > input.effectiveTo)) errors.push("GOAL_DATE_INVALID");
  if (input.policyId != null && (!input.policyId.trim() || input.policyId.length > 160)) errors.push("GOAL_POLICY_REFERENCE_INVALID");
  if (input.metric === "PERCENTAGE_MEAN") {
    const value = parseExactDecimal(input.targetValue, { precision: 12, scale: 6, minimum: "0", maximum: "100" });
    if (!value.ok) errors.push("GOAL_PERCENTAGE_INVALID");
  } else if (input.metric === "GPA" || input.metric === "CGPA") {
    const maximum = parseExactDecimal(input.targetScaleMaximum, { precision: 12, scale: 6, minimum: "0.000001" });
    const value = parseExactDecimal(input.targetValue, { precision: 12, scale: 6, minimum: "0" });
    if (!maximum.ok || !value.ok || (maximum.ok && value.ok && value.value.unscaled > maximum.value.unscaled)) errors.push("GOAL_SCALE_VALUE_INVALID");
  } else if (typeof input.targetValue !== "string" || !input.targetValue.trim() || input.targetValue.length > 160) errors.push("GOAL_LABEL_REQUIRED");
  if (["CLASSIFICATION", "CUSTOM"].includes(input.metric) && (!input.targetLabel || !input.targetLabel.trim() || input.targetLabel.length > 160)) errors.push("GOAL_LABEL_REQUIRED");
  // Personal goals are valid without an institutional policy. A policyId is provenance only;
  // official evaluation is a separate server-authorized operation.
  return [...new Set(errors)];
}

export function canTransitionGoal(from: GoalStatus, to: GoalStatus): boolean { return transitions[from]?.includes(to) ?? false; }

export type GoalHeadSnapshot = { workspaceId: string; goalId: string; revision: number; scope: GoalScope; scopeKey: string; status: GoalStatus; isPrimary: boolean };
export function validatePrimaryGoalTransfer(from: GoalHeadSnapshot, to: GoalHeadSnapshot, expectedFromRevision: number, expectedToRevision: number): string[] {
  const errors: string[] = [];
  if (from.workspaceId !== to.workspaceId || from.scope !== to.scope || from.scopeKey !== to.scopeKey) errors.push("GOAL_PRIMARY_SCOPE_MISMATCH");
  if (from.goalId === to.goalId || from.status !== "ACTIVE" || !from.isPrimary || to.status !== "ACTIVE") errors.push("GOAL_PRIMARY_STATE_INVALID");
  if (from.revision !== expectedFromRevision || to.revision !== expectedToRevision) errors.push("GOAL_PRIMARY_REVISION_CONFLICT");
  return errors;
}
