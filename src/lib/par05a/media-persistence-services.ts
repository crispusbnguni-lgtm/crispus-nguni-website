import { evaluatePersonalMediaCapacity, PERSONAL_MEDIA_QUOTA_BYTES, type PersonalMediaUsage } from "../personal-media-quota-core.ts";
import type { MediaDeletionOperationState, MediaLifecyclePersistence, MediaOperationState } from "../media-lifecycle-core.ts";

export type QuotaAllocation = { id: string; objectKey: string; byteSize: bigint; state: "ACTIVE" | "ORPHANED" | "CLEANUP_PENDING" };
export type QuotaReservation = { id: string; ownerAccountId: string; operationId: string; objectKey: string | null; byteSize: bigint; state: "HELD" | "OUTCOME_UNKNOWN" | "FINALIZED" | "RELEASED" };
export interface MediaQuotaTransaction {
  lockAccount(accountId: string): Promise<void>;
  allocations(accountId: string): Promise<QuotaAllocation[]>;
  reservations(accountId: string): Promise<QuotaReservation[]>;
  reservation(accountId: string, operationId: string): Promise<QuotaReservation | null>;
  createReservation(input: Omit<QuotaReservation, "id">): Promise<QuotaReservation>;
  transitionReservation(accountId: string, operationId: string, expected: QuotaReservation["state"], next: QuotaReservation): Promise<boolean>;
  createAllocation(input: Omit<QuotaAllocation, "id">): Promise<QuotaAllocation>;
  updateAllocationState(objectKey: string, expected: QuotaAllocation["state"], next: QuotaAllocation["state"]): Promise<boolean>;
  deleteAllocationAfterConfirmedStorageRemoval(objectKey: string): Promise<boolean>;
}
export interface MediaQuotaPersistence { withAccountTransaction<T>(accountId: string, work: (tx: MediaQuotaTransaction) => Promise<T>): Promise<T> }

function sumUsage(allocations: QuotaAllocation[], reservations: QuotaReservation[]): PersonalMediaUsage {
  return {
    committedBytes: allocations.filter((a) => a.state === "ACTIVE").reduce((s, a) => s + a.byteSize, 0n),
    untrackedBytes: allocations.filter((a) => a.state !== "ACTIVE").reduce((s, a) => s + a.byteSize, 0n),
    reservedBytes: reservations.filter((r) => r.state === "HELD" || r.state === "OUTCOME_UNKNOWN").reduce((s, r) => s + r.byteSize, 0n),
  };
}

export type QuotaReservationResult = { accepted: true; reservation: QuotaReservation; duplicate: boolean; usage: PersonalMediaUsage } | { accepted: false; code: "INVALID" | "CONFLICT" | "OVER_CAPACITY" | "PERSISTENCE_CONFLICT" };

/** An absent or unreadable row cannot prove a transaction did not commit later. */
export async function reconcileUnknownMetadataCommit<T>(readPersistedRecord: () => Promise<T | null>): Promise<{ outcome: "COMMITTED"; record: T } | { outcome: "UNKNOWN" }> {
  try {
    const record = await readPersistedRecord();
    return record === null ? { outcome: "UNKNOWN" } : { outcome: "COMMITTED", record };
  } catch {
    return { outcome: "UNKNOWN" };
  }
}

export async function reservePersonalMediaQuota(persistence: MediaQuotaPersistence, input: { ownerAccountId: string; operationId: string; bucketName: string; objectKey: string; byteSize: bigint }): Promise<QuotaReservationResult> {
  if (![input.ownerAccountId, input.operationId, input.bucketName, input.objectKey].every((v) => v.trim()) || input.byteSize <= 0n) return { accepted: false, code: "INVALID" };
  const canonicalKey = `${input.bucketName}/${input.objectKey}`;
  return persistence.withAccountTransaction(input.ownerAccountId, async (tx) => {
    await tx.lockAccount(input.ownerAccountId);
    const current = await tx.reservation(input.ownerAccountId, input.operationId);
    if (current) return current.objectKey === canonicalKey && current.byteSize === input.byteSize
      ? { accepted: true, reservation: current, duplicate: true, usage: sumUsage(await tx.allocations(input.ownerAccountId), await tx.reservations(input.ownerAccountId)) }
      : { accepted: false, code: "CONFLICT" };
    const [allocations, reservations] = await Promise.all([tx.allocations(input.ownerAccountId), tx.reservations(input.ownerAccountId)]);
    const usage = sumUsage(allocations, reservations);
    if (!validateQuotaLedger(allocations, reservations)) return { accepted: false, code: "OVER_CAPACITY" };
    const capacity = evaluatePersonalMediaCapacity(usage, input.byteSize, PERSONAL_MEDIA_QUOTA_BYTES);
    if (!capacity.allowed) return { accepted: false, code: "OVER_CAPACITY" };
    const reservation = await tx.createReservation({ ownerAccountId: input.ownerAccountId, operationId: input.operationId, objectKey: canonicalKey, byteSize: input.byteSize, state: "HELD" });
    return { accepted: true, reservation, duplicate: false, usage };
  });
}

export type UploadedByteReconciliation =
  | { ok: true; state: "RESERVATION_ADJUSTED"; reservation: QuotaReservation }
  | { ok: false; state: "ORPHAN_RECORDED" }
  | { ok: false; state: "INVALID" | "NOT_FOUND" | "PERSISTENCE_CONFLICT" };

/**
 * Reconcile authoritative physical bytes before committing media metadata.
 * When a successful upload exceeds remaining peak quota, atomically turn the
 * held reservation into an orphan allocation so the object remains accounted.
 */
export async function reconcileUploadedMediaByteSize(
  persistence: MediaQuotaPersistence,
  input: { ownerAccountId: string; operationId: string; bucketName: string; objectKey: string; actualByteSize: bigint; objectPresenceConfirmed: boolean },
): Promise<UploadedByteReconciliation> {
  if (![input.ownerAccountId, input.operationId, input.bucketName, input.objectKey].every((value) => value.trim()) || input.actualByteSize <= 0n || !input.objectPresenceConfirmed) return { ok: false, state: "INVALID" };
  const canonicalKey = `${input.bucketName}/${input.objectKey}`;
  return persistence.withAccountTransaction(input.ownerAccountId, async (tx) => {
    await tx.lockAccount(input.ownerAccountId);
    const current = await tx.reservation(input.ownerAccountId, input.operationId);
    if (!current || current.objectKey !== canonicalKey || (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN")) return { ok: false, state: "NOT_FOUND" };
    const [allocations, reservations] = await Promise.all([tx.allocations(input.ownerAccountId), tx.reservations(input.ownerAccountId)]);
    if (!validateQuotaLedger(allocations, reservations)) return { ok: false, state: "PERSISTENCE_CONFLICT" };
    const withoutCurrent = reservations.filter((reservation) => reservation.operationId !== input.operationId);
    const capacity = evaluatePersonalMediaCapacity(sumUsage(allocations, withoutCurrent), input.actualByteSize, PERSONAL_MEDIA_QUOTA_BYTES);
    if (capacity.allowed) {
      const adjusted = { ...current, byteSize: input.actualByteSize };
      if (!(await tx.transitionReservation(input.ownerAccountId, input.operationId, current.state, adjusted))) return { ok: false, state: "PERSISTENCE_CONFLICT" };
      return { ok: true, state: "RESERVATION_ADJUSTED", reservation: adjusted };
    }
    const released = { ...current, state: "RELEASED" as const };
    if (!(await tx.transitionReservation(input.ownerAccountId, input.operationId, current.state, released))) return { ok: false, state: "PERSISTENCE_CONFLICT" };
    await tx.createAllocation({ objectKey: canonicalKey, byteSize: input.actualByteSize, state: "ORPHANED" });
    return { ok: false, state: "ORPHAN_RECORDED" };
  });
}

/** Finalize after authoritative media metadata commit; physical deletion never credits early. */
export async function finalizePersonalMediaQuota(persistence: MediaQuotaPersistence, input: { ownerAccountId: string; operationId: string; bucketName: string; objectKey: string; actualByteSize: bigint; metadataCommitConfirmed: boolean }): Promise<boolean> {
  if (!input.metadataCommitConfirmed || input.actualByteSize <= 0n) return false;
  const canonicalKey = `${input.bucketName}/${input.objectKey}`;
  return persistence.withAccountTransaction(input.ownerAccountId, async (tx) => {
    await tx.lockAccount(input.ownerAccountId);
    const current = await tx.reservation(input.ownerAccountId, input.operationId);
    if (!current || current.objectKey !== canonicalKey || (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN")) return false;
    if (current.byteSize !== input.actualByteSize) return false;
    const changed = await tx.transitionReservation(input.ownerAccountId, input.operationId, current.state, { ...current, state: "FINALIZED" });
    if (!changed) return false;
    await tx.createAllocation({ objectKey: canonicalKey, byteSize: input.actualByteSize, state: "ACTIVE" });
    return true;
  });
}

export async function settleUnknownMediaOutcome(persistence: MediaQuotaPersistence, input: { ownerAccountId: string; operationId: string; confirmedAbsent?: boolean; objectPresentUnreferenced?: boolean; bucketName?: string; objectKey?: string; byteSize?: bigint }): Promise<boolean> {
  return persistence.withAccountTransaction(input.ownerAccountId, async (tx) => {
    await tx.lockAccount(input.ownerAccountId);
    const current = await tx.reservation(input.ownerAccountId, input.operationId);
    if (!current) return false;
    if (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN") return false;
    if (input.confirmedAbsent) return tx.transitionReservation(input.ownerAccountId, input.operationId, current.state, { ...current, state: "RELEASED" });
    if (input.objectPresentUnreferenced) {
      if (!input.bucketName || !input.objectKey || !input.byteSize || input.byteSize <= 0n || current.objectKey !== `${input.bucketName}/${input.objectKey}`) return false;
      const changed = await tx.transitionReservation(input.ownerAccountId, input.operationId, current.state, { ...current, state: "RELEASED" });
      if (!changed) return false;
      await tx.createAllocation({ objectKey: current.objectKey, byteSize: input.byteSize, state: "ORPHANED" });
      return true;
    }
    if (current.state === "OUTCOME_UNKNOWN") return true;
    if (current.state !== "HELD") return false;
    return tx.transitionReservation(input.ownerAccountId, input.operationId, "HELD", { ...current, state: "OUTCOME_UNKNOWN" });
  });
}

export async function removePersonalMediaAllocationAfterStorageConfirmation(persistence: MediaQuotaPersistence, input: { ownerAccountId: string; bucketName: string; objectKey: string; storageRemovalConfirmed: boolean; referencesRevalidatedClear: boolean }): Promise<boolean> {
  if (!input.storageRemovalConfirmed || !input.referencesRevalidatedClear) return false;
  return persistence.withAccountTransaction(input.ownerAccountId, async (tx) => {
    await tx.lockAccount(input.ownerAccountId);
    return tx.deleteAllocationAfterConfirmedStorageRemoval(`${input.bucketName}/${input.objectKey}`);
  });
}

export function validateQuotaLedger(allocations: QuotaAllocation[], reservations: QuotaReservation[]): boolean {
  const keys = new Set<string>();
  for (const allocation of allocations) {
    if (!allocation.objectKey || allocation.byteSize <= 0n || keys.has(allocation.objectKey)) return false;
    keys.add(allocation.objectKey);
  }
  const operationIds = new Set<string>();
  for (const reservation of reservations) {
    if (!reservation.operationId || reservation.byteSize <= 0n || operationIds.has(reservation.operationId)) return false;
    operationIds.add(reservation.operationId);
    if ((reservation.state === "HELD" || reservation.state === "OUTCOME_UNKNOWN") && (!reservation.objectKey || keys.has(reservation.objectKey))) return false;
    if (reservation.state === "FINALIZED" && (!reservation.objectKey || !keys.has(reservation.objectKey))) return false;
  }
  return true;
}

export type CleanupTask = { id: string; operationId: string; bucketName: string; objectKey: string; state: "PENDING" | "RETRY" | "OUTCOME_UNKNOWN" | "COMPLETED" | "ABANDONED"; attemptCount: number; nextAttemptAt: Date | null; reservedAt: Date | null; completedAt: Date | null };
export interface MediaCleanupRepository {
  createTaskIfAbsent(task: Omit<CleanupTask, "id">): Promise<CleanupTask>;
  claimDueTask(taskId: string, expectedState: "PENDING" | "RETRY", claimUntil: Date, now: Date): Promise<boolean>;
  recordAttempt(taskId: string, outcome: "STARTED" | "SUCCEEDED" | "FAILED" | "UNKNOWN", at: Date, errorClass?: string): Promise<boolean>;
  references(task: CleanupTask): Promise<"CLEAR" | "REFERENCED" | "UNKNOWN">;
  recordOutcome(taskId: string, outcome: "COMPLETED" | "RETRY" | "OUTCOME_UNKNOWN" | "ABANDONED", nextAttemptAt: Date | null, at: Date): Promise<boolean>;
}
export type CleanupStorage = { remove(bucketName: string, objectKey: string): Promise<"REMOVED" | "ALREADY_ABSENT" | "UNKNOWN" | "FAILED"> };
export async function processCleanupTask(input: { repository: MediaCleanupRepository; storage: CleanupStorage; task: CleanupTask; now: Date; claimUntil: Date }): Promise<"SKIPPED" | "COMPLETED" | "RETRY" | "UNKNOWN" | "PRESERVED_REFERENCED" | "PRESERVED_UNCERTAIN"> {
  if (input.task.state === "COMPLETED" || input.task.state === "ABANDONED" || input.task.state === "OUTCOME_UNKNOWN") return "SKIPPED";
  if (!(await input.repository.claimDueTask(input.task.id, input.task.state as "PENDING" | "RETRY", input.claimUntil, input.now))) return "SKIPPED";
  if (!(await input.repository.recordAttempt(input.task.id, "STARTED", input.now))) return "PRESERVED_UNCERTAIN";
  const refs = await input.repository.references(input.task);
  if (refs === "REFERENCED") {
    const saved = await input.repository.recordOutcome(input.task.id, "RETRY", new Date(input.now.getTime() + retryDelayMs(input.task.attemptCount + 1)), input.now);
    return saved ? "PRESERVED_REFERENCED" : "PRESERVED_UNCERTAIN";
  }
  if (refs === "UNKNOWN") { await input.repository.recordOutcome(input.task.id, "OUTCOME_UNKNOWN", null, input.now); return "PRESERVED_UNCERTAIN"; }
  const result = await input.storage.remove(input.task.bucketName, input.task.objectKey);
  if (result === "REMOVED" || result === "ALREADY_ABSENT") {
    const audit = await input.repository.recordAttempt(input.task.id, "SUCCEEDED", input.now);
    const complete = audit && await input.repository.recordOutcome(input.task.id, "COMPLETED", null, input.now);
    return complete ? "COMPLETED" : "UNKNOWN";
  }
  const outcome = result === "UNKNOWN" ? "OUTCOME_UNKNOWN" : "RETRY";
  const attemptSaved = await input.repository.recordAttempt(input.task.id, result === "UNKNOWN" ? "UNKNOWN" : "FAILED", input.now, result === "FAILED" ? "STORAGE_REMOVE_FAILED" : undefined);
  const outcomeSaved = attemptSaved && await input.repository.recordOutcome(input.task.id, outcome, result === "FAILED" ? new Date(input.now.getTime() + retryDelayMs(input.task.attemptCount + 1)) : null, input.now);
  return !outcomeSaved || outcome === "OUTCOME_UNKNOWN" ? "UNKNOWN" : "RETRY";
}
export function retryDelayMs(attempt: number): number {
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new RangeError("Attempt must be a positive integer.");
  return Math.min(24 * 60 * 60_000, 30_000 * 2 ** Math.min(attempt - 1, 11));
}

/** Minimal structural Prisma surface. No generated client or DB connection is imported. */
type ModelDelegate = {
  findMany(args: unknown): Promise<unknown[]>; findUnique(args: unknown): Promise<unknown | null>; create(args: unknown): Promise<unknown>;
  updateMany(args: unknown): Promise<{ count: number }>; deleteMany(args: unknown): Promise<{ count: number }>;
};
type PrismaQuotaTxClient = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
  personalMediaAllocation: ModelDelegate; mediaQuotaReservation: ModelDelegate;
};
export type PrismaQuotaClient = { $transaction<T>(work: (tx: PrismaQuotaTxClient) => Promise<T>, options: { isolationLevel: "Serializable" }): Promise<T> };

/**
 * Prisma-compatible PostgreSQL adapter for the additive candidate schema.
 * All writes run under SERIALIZABLE plus a transaction-scoped account advisory
 * lock. Candidate tables must exist before this adapter can be activated.
 */
export class PrismaMediaQuotaPersistence implements MediaQuotaPersistence {
  private readonly prisma: PrismaQuotaClient;
  constructor(prisma: PrismaQuotaClient) { this.prisma = prisma; }
  withAccountTransaction<T>(accountId: string, work: (tx: MediaQuotaTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (client) => work({
      lockAccount: async (id) => { await client.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `crispus-media-quota:${id}`); },
      allocations: async (id) => (await client.personalMediaAllocation.findMany({ where: { ownerUserId: id, state: { in: ["ACTIVE", "ORPHANED", "CLEANUP_PENDING"] } } })).map((r) => {
        const x = r as { id: string; bucketName: string; objectKey: string; byteSize: bigint; state: QuotaAllocation["state"] };
        return { id: x.id, objectKey: `${x.bucketName}/${x.objectKey}`, byteSize: x.byteSize, state: x.state };
      }),
      reservations: async (id) => (await client.mediaQuotaReservation.findMany({ where: { ownerUserId: id } })).map((r) => {
        const x = r as { id: string; ownerUserId: string; operationId: string; objectKey: string | null; byteSize: bigint; state: QuotaReservation["state"] };
        return { id: x.id, ownerAccountId: x.ownerUserId, operationId: x.operationId, objectKey: x.objectKey, byteSize: x.byteSize, state: x.state };
      }),
      reservation: async (id, operationId) => {
        const raw = await client.mediaQuotaReservation.findUnique({ where: { ownerUserId_operationId: { ownerUserId: id, operationId } } });
        if (!raw) return null; const x = raw as { id: string; ownerUserId: string; operationId: string; objectKey: string | null; byteSize: bigint; state: QuotaReservation["state"] };
        return { id: x.id, ownerAccountId: x.ownerUserId, operationId: x.operationId, objectKey: x.objectKey, byteSize: x.byteSize, state: x.state };
      },
      createReservation: async (input) => {
        const raw = await client.mediaQuotaReservation.create({ data: { ownerUserId: input.ownerAccountId, operationId: input.operationId, objectKey: input.objectKey, byteSize: input.byteSize, state: input.state } }) as { id: string };
        return { ...input, id: raw.id };
      },
      transitionReservation: async (id, operationId, expected, next) => (await client.mediaQuotaReservation.updateMany({ where: { ownerUserId: id, operationId, state: expected }, data: { state: next.state, byteSize: next.byteSize, objectKey: next.objectKey } })).count === 1,
      createAllocation: async (input) => {
        const slash = input.objectKey.indexOf("/"); if (slash <= 0) throw new Error("Allocation key must include bucket and object key.");
        const raw = await client.personalMediaAllocation.create({ data: { ownerUserId: accountId, bucketName: input.objectKey.slice(0, slash), objectKey: input.objectKey.slice(slash + 1), byteSize: input.byteSize, category: "PERSONAL_USER_MEDIA", state: input.state } }) as { id: string };
        return { ...input, id: raw.id };
      },
      updateAllocationState: async (key, expected, next) => { const slash = key.indexOf("/"); return (await client.personalMediaAllocation.updateMany({ where: { ownerUserId: accountId, bucketName: key.slice(0, slash), objectKey: key.slice(slash + 1), state: expected }, data: { state: next } })).count === 1; },
      deleteAllocationAfterConfirmedStorageRemoval: async (key) => { const slash = key.indexOf("/"); return (await client.personalMediaAllocation.deleteMany({ where: { ownerUserId: accountId, bucketName: key.slice(0, slash), objectKey: key.slice(slash + 1), state: { in: ["ORPHANED", "CLEANUP_PENDING", "ACTIVE"] } } })).count === 1; },
    }), { isolationLevel: "Serializable" });
  }
}

export type DurableMediaOperationInput = { operationId: string; ownerAccountId: string | null; operationType: "UPLOAD" | "REPLACE" | "DELETE"; subjectType: string; subjectId: string; bucketName: string; candidateObjectKey: string; previousObjectKey: string | null; state: MediaOperationState | MediaDeletionOperationState };
export function validateDurableMediaOperation(input: DurableMediaOperationInput): boolean {
  return [input.operationId, input.subjectType, input.subjectId, input.bucketName, input.candidateObjectKey].every((s) => typeof s === "string" && s.trim().length > 0) &&
    (input.ownerAccountId === null || input.ownerAccountId.trim().length > 0) && (input.previousObjectKey === null || input.previousObjectKey.trim().length > 0);
}

export type DurableMediaLifecycleRepository = MediaLifecyclePersistence<DurableMediaOperationInput, { observedAt: string; evidenceType: string; referenceState?: string }>;
