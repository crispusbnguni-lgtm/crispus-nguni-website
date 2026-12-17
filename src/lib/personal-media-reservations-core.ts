import { evaluatePersonalMediaCapacity, PERSONAL_MEDIA_QUOTA_BYTES, type PersonalMediaUsage } from "./personal-media-quota-core.ts";

export type ReservationState = "HELD" | "OUTCOME_UNKNOWN" | "FINALIZED" | "RELEASED";
export type MediaReservation = { accountId: string; operationId: string; bytes: bigint; state: ReservationState; objectKey: string | null };
export type MediaAllocation = { allocationId: string; objectKey: string; bytes: bigint };
export type OrphanAllocation = { objectKey: string; bytes: bigint };
export type AccountMediaLedger = { committed: MediaAllocation[]; reservations: MediaReservation[]; orphans: OrphanAllocation[] };
export type ReservationResult =
  | { accepted: true; reservation: MediaReservation; duplicate: boolean }
  | { accepted: false; reason: "INVALID_REQUEST" | "OVER_CAPACITY" | "OPERATION_CONFLICT" };

/** Persistence must serialize a single account and commit each callback atomically. */
export interface MediaReservationPersistence {
  withAccountLock<T>(accountId: string, work: () => Promise<T>): Promise<T>;
  findReservation(accountId: string, operationId: string): Promise<MediaReservation | null>;
  readLedger(accountId: string): Promise<AccountMediaLedger>;
  insertReservation(reservation: MediaReservation): Promise<void>;
  updateReservation(accountId: string, operationId: string, expected: ReservationState, next: MediaReservation): Promise<boolean>;
  finalizeReservation(accountId: string, operationId: string, expected: ReservationState, allocation: MediaAllocation): Promise<boolean>;
  convertReservationToOrphan(accountId: string, operationId: string, expected: ReservationState, orphan: OrphanAllocation): Promise<boolean>;
  recordOrphan(accountId: string, orphan: OrphanAllocation): Promise<void>;
  removeOrphanAfterConfirmedDeletion(accountId: string, objectKey: string): Promise<boolean>;
}

function activeReservedBytes(ledger: AccountMediaLedger): bigint {
  return ledger.reservations.filter((r) => r.state === "HELD" || r.state === "OUTCOME_UNKNOWN").reduce((sum, r) => sum + r.bytes, 0n);
}

function usageFromLedger(ledger: AccountMediaLedger): PersonalMediaUsage {
  return {
    committedBytes: ledger.committed.reduce((sum, item) => sum + item.bytes, 0n),
    reservedBytes: activeReservedBytes(ledger),
    untrackedBytes: ledger.orphans.reduce((sum, item) => sum + item.bytes, 0n),
  };
}

export async function createMediaReservation(
  persistence: MediaReservationPersistence,
  accountId: string,
  operationId: string,
  bytes: bigint,
  candidateObjectKey: string,
  quotaBytes = PERSONAL_MEDIA_QUOTA_BYTES,
): Promise<ReservationResult> {
  if (!accountId.trim() || !operationId.trim() || !candidateObjectKey.trim() || typeof bytes !== "bigint" || bytes <= 0n) return { accepted: false, reason: "INVALID_REQUEST" };
  return persistence.withAccountLock(accountId, async () => {
    const existing = await persistence.findReservation(accountId, operationId);
    if (existing) return existing.bytes === bytes && existing.objectKey === candidateObjectKey
      ? { accepted: true, reservation: existing, duplicate: true }
      : { accepted: false, reason: "OPERATION_CONFLICT" };
    const ledger = await persistence.readLedger(accountId);
    if (!validateDisjointMediaLedger(ledger)) return { accepted: false, reason: "OVER_CAPACITY" };
    const decision = evaluatePersonalMediaCapacity(usageFromLedger(ledger), bytes, quotaBytes);
    if (!decision.allowed) return { accepted: false, reason: "OVER_CAPACITY" };
    const reservation: MediaReservation = { accountId, operationId, bytes, state: "HELD", objectKey: candidateObjectKey };
    await persistence.insertReservation(reservation);
    return { accepted: true, reservation, duplicate: false };
  });
}

/** Finalize only after both upload and authoritative metadata commit are confirmed. */
export async function finalizeMediaReservation(
  persistence: MediaReservationPersistence,
  accountId: string,
  operationId: string,
  allocation: MediaAllocation,
): Promise<boolean> {
  if (!allocation.objectKey.trim() || !allocation.allocationId.trim() || allocation.bytes <= 0n) return false;
  return persistence.withAccountLock(accountId, async () => {
    const current = await persistence.findReservation(accountId, operationId);
    if (!current) return false;
    if (current.state === "FINALIZED") {
      const ledger = await persistence.readLedger(accountId);
      return ledger.committed.some((item) => item.allocationId === allocation.allocationId && item.objectKey === allocation.objectKey && item.bytes === allocation.bytes);
    }
    if (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN") return false;
    if (current.objectKey !== null && current.objectKey !== allocation.objectKey) return false;
    // The actual physical byte count must be reconciled before metadata commit.
    if (current.bytes !== allocation.bytes) return false;
    return persistence.finalizeReservation(accountId, operationId, current.state, allocation);
  });
}

/**
 * Reconcile actual uploaded bytes before metadata commit. If the physical peak
 * would exceed quota, keep the reservation held so the caller can record the
 * known unreferenced object as an orphan; do not delete or release it here.
 */
export async function resizeMediaReservation(
  persistence: MediaReservationPersistence,
  accountId: string,
  operationId: string,
  actualBytes: bigint,
  quotaBytes = PERSONAL_MEDIA_QUOTA_BYTES,
): Promise<boolean> {
  if (!accountId.trim() || !operationId.trim() || typeof actualBytes !== "bigint" || actualBytes <= 0n) return false;
  return persistence.withAccountLock(accountId, async () => {
    const current = await persistence.findReservation(accountId, operationId);
    if (!current || (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN")) return false;
    if (actualBytes === current.bytes) return true;
    const ledger = await persistence.readLedger(accountId);
    if (!validateDisjointMediaLedger(ledger)) return false;
    const withoutCurrent = {
      ...ledger,
      reservations: ledger.reservations.filter((item) => item.operationId !== operationId),
    };
    const capacity = evaluatePersonalMediaCapacity(usageFromLedger(withoutCurrent), actualBytes, quotaBytes);
    if (!capacity.allowed) return false;
    return persistence.updateReservation(accountId, operationId, current.state, { ...current, bytes: actualBytes });
  });
}

/** A timeout preserves capacity until reconciliation establishes the physical outcome. */
export async function markMediaReservationUnknown(persistence: MediaReservationPersistence, accountId: string, operationId: string): Promise<boolean> {
  return persistence.withAccountLock(accountId, async () => {
    const current = await persistence.findReservation(accountId, operationId);
    if (!current) return false;
    if (current.state === "OUTCOME_UNKNOWN") return true;
    if (current.state !== "HELD") return false;
    return persistence.updateReservation(accountId, operationId, "HELD", { ...current, state: "OUTCOME_UNKNOWN" });
  });
}

/** Release only after provider absence is authoritatively confirmed. */
export async function releaseMediaReservation(persistence: MediaReservationPersistence, accountId: string, operationId: string, absenceConfirmed: boolean): Promise<boolean> {
  if (!absenceConfirmed) return false;
  return persistence.withAccountLock(accountId, async () => {
    const current = await persistence.findReservation(accountId, operationId);
    if (!current) return false;
    if (current.state === "RELEASED") return true;
    if (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN") return false;
    return persistence.updateReservation(accountId, operationId, current.state, { ...current, state: "RELEASED" });
  });
}

export async function reconcileMediaReservation(
  persistence: MediaReservationPersistence,
  accountId: string,
  operationId: string,
  evidence:
    | { outcome: "UNKNOWN" }
    | { outcome: "OBJECT_ABSENT_CONFIRMED" }
    | { outcome: "METADATA_COMMITTED"; allocation: MediaAllocation }
    | { outcome: "OBJECT_PRESENT_UNREFERENCED"; objectKey: string; bytes: bigint },
): Promise<boolean> {
  if (evidence.outcome === "UNKNOWN") return false;
  if (evidence.outcome === "OBJECT_ABSENT_CONFIRMED") return releaseMediaReservation(persistence, accountId, operationId, true);
  if (evidence.outcome === "METADATA_COMMITTED") return finalizeMediaReservation(persistence, accountId, operationId, evidence.allocation);
  return persistence.withAccountLock(accountId, async () => {
    const current = await persistence.findReservation(accountId, operationId);
    if (!current || (current.state !== "HELD" && current.state !== "OUTCOME_UNKNOWN")) return false;
    if (!evidence.objectKey.trim() || evidence.bytes <= 0n || (current.objectKey !== null && evidence.objectKey !== current.objectKey)) return false;
    return persistence.convertReservationToOrphan(accountId, operationId, current.state, { objectKey: evidence.objectKey, bytes: evidence.bytes });
  });
}

/** Physical deletion confirmation is required before removing an orphan from accounting. */
export async function recordPersonalMediaOrphan(persistence: MediaReservationPersistence, accountId: string, orphan: OrphanAllocation, objectPresenceConfirmed: boolean): Promise<boolean> {
  if (!accountId.trim() || !objectPresenceConfirmed || !orphan.objectKey.trim() || orphan.bytes <= 0n) return false;
  return persistence.withAccountLock(accountId, async () => {
    const ledger = await persistence.readLedger(accountId);
    const existing = [...ledger.committed, ...ledger.orphans].find((item) => item.objectKey === orphan.objectKey);
    if (existing) return existing.bytes === orphan.bytes;
    const reservation = ledger.reservations.find((item) => item.objectKey === orphan.objectKey && (item.state === "HELD" || item.state === "OUTCOME_UNKNOWN"));
    if (reservation) return persistence.convertReservationToOrphan(accountId, reservation.operationId, reservation.state, orphan);
    await persistence.recordOrphan(accountId, orphan);
    return true;
  });
}

export async function confirmOrphanDeleted(persistence: MediaReservationPersistence, accountId: string, objectKey: string, deletionConfirmed: boolean): Promise<boolean> {
  if (!deletionConfirmed || !accountId.trim() || !objectKey.trim()) return false;
  return persistence.withAccountLock(accountId, () => persistence.removeOrphanAfterConfirmedDeletion(accountId, objectKey));
}

export function validateDisjointMediaLedger(ledger: AccountMediaLedger): boolean {
  const keys = new Set<string>();
  for (const allocation of ledger.committed) {
    if (!allocation.objectKey || allocation.bytes <= 0n || keys.has(allocation.objectKey)) return false;
    keys.add(allocation.objectKey);
  }
  for (const orphan of ledger.orphans) {
    if (!orphan.objectKey || orphan.bytes <= 0n || keys.has(orphan.objectKey)) return false;
    keys.add(orphan.objectKey);
  }
  const ops = new Set<string>();
  const reservedKeys = new Set<string>();
  for (const reservation of ledger.reservations) {
    if (!reservation.operationId || reservation.bytes <= 0n || ops.has(reservation.operationId)) return false;
    ops.add(reservation.operationId);
    if (reservation.state === "FINALIZED" && (!reservation.objectKey || !keys.has(reservation.objectKey))) return false;
    if ((reservation.state === "HELD" || reservation.state === "OUTCOME_UNKNOWN") && reservation.objectKey) {
      if (keys.has(reservation.objectKey) || reservedKeys.has(reservation.objectKey)) return false;
      reservedKeys.add(reservation.objectKey);
    }
  }
  return true;
}
