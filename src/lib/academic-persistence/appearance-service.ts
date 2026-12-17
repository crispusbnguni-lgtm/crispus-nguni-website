import { validateOperationIdentity } from "./idempotency.ts";
import { validateAppearanceConfiguration, type AppearanceConfigurationV2 } from "../product/appearance-contract.ts";
import { persistenceUnavailable, type PersistenceResult } from "./operation-errors.ts";
import type { ImmutableRevision } from "./interfaces.ts";
import type { AcademicActorContext } from "./result-service.ts";

export type AppearanceSaveCommand = Readonly<{
  scope: "dashboard" | "portfolio";
  expectedRevision: number | null;
  configuration: unknown;
  idempotencyKey: string;
}>;
export type ValidatedAppearanceSave = Readonly<{
  actor: AcademicActorContext;
  scope: AppearanceSaveCommand["scope"];
  expectedRevision: number | null;
  nextRevision: number;
  configuration: AppearanceConfigurationV2;
  idempotencyKey: string;
}>;

/** Must append a version and move the preference head in one idempotent transaction. */
export interface AccountAppearanceWritePort {
  saveOverride(command: ValidatedAppearanceSave): Promise<PersistenceResult<ImmutableRevision<unknown>>>;
}

export async function saveAccountAppearance(
  actor: AcademicActorContext,
  command: AppearanceSaveCommand,
  port: AccountAppearanceWritePort | null,
): Promise<PersistenceResult<ImmutableRevision<unknown>> | { ok: false; code: "VALIDATION_FAILED"; retryable: false; issues: string[] }> {
  if (!actor.actorUserId || !actor.workspaceId) return { ok: false, code: "FORBIDDEN", retryable: false };
  if (!port) return persistenceUnavailable();
  const issues = validateOperationIdentity({ workspaceId: actor.workspaceId, actorUserId: actor.actorUserId, operationType: "APPEARANCE_PREFERENCE_WRITE", idempotencyKey: command.idempotencyKey });
  if (command.expectedRevision !== null && (!Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 1 || command.expectedRevision >= Number.MAX_SAFE_INTEGER)) issues.push("EXPECTED_REVISION_INVALID");
  const validated = validateAppearanceConfiguration(command.configuration);
  if (!validated.ok || !validated.value) issues.push("APPEARANCE_CONFIGURATION_INVALID");
  if (issues.length) return { ok: false, code: "VALIDATION_FAILED", retryable: false, issues: [...new Set(issues)] };
  const config = validated.value!;
  if (config.scope !== undefined && config.scope !== command.scope) issues.push("APPEARANCE_SCOPE_MISMATCH");
  if (issues.length) return { ok: false, code: "VALIDATION_FAILED", retryable: false, issues: [...new Set(issues)] };
  const configuration: AppearanceConfigurationV2 = { ...config, scope: command.scope };
  return port.saveOverride({ actor, scope: command.scope, expectedRevision: command.expectedRevision, nextRevision: (command.expectedRevision ?? 0) + 1, configuration, idempotencyKey: command.idempotencyKey });
}
