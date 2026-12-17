import type { AcademicResultIdentity } from "./result-identity.ts";
import type { PersistenceResult } from "./operation-errors.ts";

export type ExpectedRevision = number | null;
export type ImmutableRevision<T> = { id: string; revision: number; value: T };
export type AcademicResultWrite = { identity: AcademicResultIdentity; expectedRevision: ExpectedRevision; input: unknown; idempotencyKey: string };
export type AcademicGoalWrite = { goalId: string | null; expectedRevision: ExpectedRevision; input: unknown; idempotencyKey: string };
export type AppearancePreferenceWrite = { scope: "dashboard" | "portfolio"; expectedRevision: ExpectedRevision; configuration: unknown; idempotencyKey: string };

/** Contract only. No production repository is registered until an approved schema/API exists. */
export interface AcademicPersistenceRepository {
  appendResult(write: AcademicResultWrite): Promise<PersistenceResult<ImmutableRevision<unknown>>>;
  appendGoalRevision(write: AcademicGoalWrite): Promise<PersistenceResult<ImmutableRevision<unknown>>>;
  saveAppearance(write: AppearancePreferenceWrite): Promise<PersistenceResult<ImmutableRevision<unknown>>>;
}

/** Explicit fail-closed behavior used until durable persistence is separately implemented. */
export function unavailableAcademicPersistence(): AcademicPersistenceRepository {
  const unavailable = async (): Promise<PersistenceResult<never>> => ({ ok: false, code: "PERSISTENCE_UNAVAILABLE", retryable: true });
  return { appendResult: unavailable, appendGoalRevision: unavailable, saveAppearance: unavailable };
}
