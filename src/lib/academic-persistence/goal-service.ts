import { validateOperationIdentity } from "./idempotency.ts";
import { validatePersonalGoal, type PersonalGoalInput } from "./goal-lifecycle.ts";
import { canonicalGoalScopeKey, type GoalScopeReference } from "./goal-scope.ts";
import { persistenceUnavailable, type PersistenceResult } from "./operation-errors.ts";
import type { ImmutableRevision } from "./interfaces.ts";
import type { AcademicActorContext } from "./result-service.ts";

export type GoalAppendCommand = Readonly<{
  scope: GoalScopeReference;
  goalId: string | null;
  expectedRevision: number | null;
  input: unknown;
  idempotencyKey: string;
}>;
export type ValidatedGoalAppend = Readonly<{
  actor: AcademicActorContext;
  scope: GoalScopeReference["scope"];
  scopeKey: string;
  goalId: string | null;
  expectedRevision: number | null;
  nextRevision: number;
  input: PersonalGoalInput;
  idempotencyKey: string;
}>;

/** Must append a revision and update the current head/primary uniqueness atomically. */
export interface AcademicGoalWritePort {
  appendRevision(command: ValidatedGoalAppend): Promise<PersistenceResult<ImmutableRevision<unknown>>>;
}

function readGoalInput(value: unknown): { value?: PersonalGoalInput; issues: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return { issues: ["GOAL_OBJECT_REQUIRED"] };
  const raw = value as Record<string, unknown>;
  const allowed = ["metric", "targetValue", "targetScaleMaximum", "targetLabel", "policyId", "effectiveFrom", "effectiveTo"];
  const issues = Object.keys(raw).some((key) => !allowed.includes(key)) ? ["GOAL_UNSUPPORTED_FIELD"] : [];
  if (typeof raw.metric !== "string" || typeof raw.targetValue !== "string" || typeof raw.effectiveFrom !== "string") issues.push("GOAL_REQUIRED_FIELDS_INVALID");
  for (const key of ["targetScaleMaximum", "targetLabel", "policyId", "effectiveTo"] as const) {
    if (raw[key] !== undefined && raw[key] !== null && typeof raw[key] !== "string") issues.push("GOAL_FIELD_TYPE_INVALID");
  }
  if (issues.length) return { issues };
  return { value: raw as unknown as PersonalGoalInput, issues };
}

export async function appendAcademicGoal(
  actor: AcademicActorContext,
  command: GoalAppendCommand,
  port: AcademicGoalWritePort | null,
): Promise<PersistenceResult<ImmutableRevision<unknown>> | { ok: false; code: "VALIDATION_FAILED"; retryable: false; issues: string[] }> {
  if (!actor.actorUserId || !actor.workspaceId) return { ok: false, code: "FORBIDDEN", retryable: false };
  if (!port) return persistenceUnavailable();
  const issues = validateOperationIdentity({ workspaceId: actor.workspaceId, actorUserId: actor.actorUserId, operationType: "ACADEMIC_GOAL_WRITE", idempotencyKey: command.idempotencyKey });
  const scopeKey = canonicalGoalScopeKey(command.scope);
  if (!scopeKey) issues.push("GOAL_SCOPE_INVALID");
  const parsed = readGoalInput(command.input);
  issues.push(...parsed.issues);
  if (parsed.value) issues.push(...validatePersonalGoal(parsed.value));
  if (command.goalId !== null && (!command.goalId.trim() || command.goalId.length > 180)) issues.push("GOAL_ID_INVALID");
  if (command.expectedRevision !== null && (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 1 || command.expectedRevision >= Number.MAX_SAFE_INTEGER)) issues.push("EXPECTED_REVISION_INVALID");
  if (command.goalId === null && command.expectedRevision !== null) issues.push("GOAL_CREATE_REVISION_MUST_BE_NULL");
  if (command.goalId !== null && command.expectedRevision === null) issues.push("GOAL_UPDATE_REVISION_REQUIRED");
  if (issues.length) return { ok: false, code: "VALIDATION_FAILED", retryable: false, issues: [...new Set(issues)] };
  return port.appendRevision({ actor, scope: command.scope.scope, scopeKey: scopeKey!, goalId: command.goalId, expectedRevision: command.expectedRevision, nextRevision: (command.expectedRevision ?? 0) + 1, input: parsed.value!, idempotencyKey: command.idempotencyKey });
}
