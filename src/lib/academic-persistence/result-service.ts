import { canonicalResultIdentityKey, validateResultIdentity, type AcademicResultIdentity } from "./result-identity.ts";
import { validateResultSubmission, type ValidatedResultSubmission } from "./result-input.ts";
import { validateOperationIdentity } from "./idempotency.ts";
import { persistenceUnavailable, type PersistenceResult } from "./operation-errors.ts";
import type { ImmutableRevision } from "./interfaces.ts";

/** Identity is derived from the authenticated server session and existing workspace relation. */
export type AcademicActorContext = Readonly<{ actorUserId: string; workspaceId: string }>;
export type ResultAppendCommand = Readonly<{
  actor: AcademicActorContext;
  identity: Omit<AcademicResultIdentity, "workspaceId">;
  expectedRevision: number | null;
  input: unknown;
  idempotencyKey: string;
}>;
export type ValidatedResultAppend = Readonly<{
  actor: AcademicActorContext;
  identity: AcademicResultIdentity;
  identityKey: string;
  expectedRevision: number | null;
  nextRevision: number;
  value: ValidatedResultSubmission;
  idempotencyKey: string;
}>;

/** Implementations must atomically claim idempotency, check the current head, append and move the head. */
export interface AcademicResultWritePort {
  appendRevision(command: ValidatedResultAppend): Promise<PersistenceResult<ImmutableRevision<unknown>>>;
}

export type ResultServiceFailure = Exclude<PersistenceResult<never>, { ok: true; value: never }> | { ok: false; code: "VALIDATION_FAILED"; retryable: false; issues: string[] };

export async function appendAcademicResult(
  actor: AcademicActorContext,
  command: Omit<ResultAppendCommand, "actor">,
  port: AcademicResultWritePort | null,
): Promise<PersistenceResult<ImmutableRevision<unknown>> | ResultServiceFailure> {
  if (!actor.actorUserId || !actor.workspaceId) return { ok: false, code: "FORBIDDEN", retryable: false };
  if (!port) return persistenceUnavailable();
  const identity: AcademicResultIdentity = { ...command.identity, workspaceId: actor.workspaceId };
  const issues = [...validateResultIdentity(identity)];
  const checked = validateResultSubmission(command.input);
  if (!checked.ok) issues.push(...checked.errors);
  if (command.expectedRevision !== null && checked.ok && (!checked.value.correctionReasonCode || !checked.value.correctionReasonCode.trim())) issues.push("RESULT_CORRECTION_REASON_REQUIRED");
  const operationIssues = validateOperationIdentity({
    workspaceId: actor.workspaceId, actorUserId: actor.actorUserId,
    operationType: "ACADEMIC_RESULT_WRITE", idempotencyKey: command.idempotencyKey,
  });
  issues.push(...operationIssues);
  if (command.expectedRevision !== null && (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 1)) issues.push("EXPECTED_REVISION_INVALID");
  if (issues.length || !checked.ok) return { ok: false, code: "VALIDATION_FAILED", retryable: false, issues: [...new Set(issues)] };
  const currentRevision = command.expectedRevision;
  if (currentRevision !== null && (!Number.isSafeInteger(currentRevision) || currentRevision < 1 || currentRevision >= Number.MAX_SAFE_INTEGER)) return { ok: false, code: "VALIDATION_FAILED", retryable: false, issues: ["EXPECTED_REVISION_INVALID"] };
  const nextRevision = (currentRevision ?? 0) + 1;
  if (!Number.isSafeInteger(nextRevision)) return { ok: false, code: "VALIDATION_FAILED", retryable: false, issues: ["REVISION_OVERFLOW"] };
  return port.appendRevision({
    actor, identity, identityKey: canonicalResultIdentityKey(identity),
    expectedRevision: command.expectedRevision, nextRevision, value: checked.value,
    idempotencyKey: command.idempotencyKey,
  });
}
