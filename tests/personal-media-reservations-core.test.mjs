import assert from "node:assert/strict";
import test from "node:test";

const {
  createMediaReservation, finalizeMediaReservation, markMediaReservationUnknown,
  releaseMediaReservation, reconcileMediaReservation, recordPersonalMediaOrphan, confirmOrphanDeleted, validateDisjointMediaLedger, resizeMediaReservation,
} = await import("../src/lib/personal-media-reservations-core.ts");
const { PERSONAL_MEDIA_QUOTA_BYTES } = await import("../src/lib/personal-media-quota-core.ts");
const reserve = (db, operationId, bytes) => createMediaReservation(db, "u1", operationId, bytes, `${operationId}.png`);

class MemoryReservations {
  ledgers = new Map();
  locks = new Map();
  ledger(account) { if (!this.ledgers.has(account)) this.ledgers.set(account, { committed: [], reservations: [], orphans: [] }); return this.ledgers.get(account); }
  async withAccountLock(account, work) {
    const before = this.locks.get(account) ?? Promise.resolve();
    let release;
    const current = new Promise((resolve) => { release = resolve; });
    this.locks.set(account, before.then(() => current));
    await before;
    try { return await work(); } finally { release(); }
  }
  async findReservation(account, operationId) { return structuredClone(this.ledger(account).reservations.find((r) => r.operationId === operationId) ?? null); }
  async readLedger(account) { return structuredClone(this.ledger(account)); }
  async insertReservation(value) { this.ledger(value.accountId).reservations.push(structuredClone(value)); }
  async updateReservation(account, operationId, expected, next) {
    const entry = this.ledger(account).reservations.find((r) => r.operationId === operationId);
    if (!entry || entry.state !== expected) return false;
    Object.assign(entry, structuredClone(next)); return true;
  }
  async finalizeReservation(account, operationId, expected, allocation) {
    const ledger = this.ledger(account); const entry = ledger.reservations.find((r) => r.operationId === operationId);
    if (!entry || entry.state !== expected || entry.objectKey !== allocation.objectKey || ledger.committed.some((a) => a.objectKey === allocation.objectKey) || ledger.orphans.some((a) => a.objectKey === allocation.objectKey)) return false;
    ledger.committed.push(structuredClone(allocation)); Object.assign(entry, { state: "FINALIZED", objectKey: allocation.objectKey }); return true;
  }
  async convertReservationToOrphan(account, operationId, expected, orphan) {
    const ledger = this.ledger(account); const entry = ledger.reservations.find((r) => r.operationId === operationId);
    if (!entry || entry.state !== expected || entry.objectKey !== orphan.objectKey || ledger.committed.some((a) => a.objectKey === orphan.objectKey) || ledger.orphans.some((a) => a.objectKey === orphan.objectKey)) return false;
    ledger.orphans.push(structuredClone(orphan)); Object.assign(entry, { state: "FINALIZED", objectKey: orphan.objectKey }); return true;
  }
  async recordOrphan(account, orphan) { if (!this.ledger(account).orphans.some((item) => item.objectKey === orphan.objectKey)) this.ledger(account).orphans.push(structuredClone(orphan)); }
  async removeOrphanAfterConfirmedDeletion(account, objectKey) { const ledger = this.ledger(account); const index = ledger.orphans.findIndex((item) => item.objectKey === objectKey); if (index < 0) return false; ledger.orphans.splice(index, 1); return true; }
}

test("reservation is idempotent by operation and rejects conflicting duplicate amounts", async () => {
  const db = new MemoryReservations();
  const first = await reserve(db, "op1", 100n);
  const duplicate = await reserve(db, "op1", 100n);
  const conflict = await reserve(db, "op1", 101n);
  assert.equal(first.accepted, true); assert.equal(duplicate.accepted && duplicate.duplicate, true);
  assert.deepEqual(conflict, { accepted: false, reason: "OPERATION_CONFLICT" });
});

test("concurrent reservations serialize against the exact cumulative quota", async () => {
  const db = new MemoryReservations();
  const results = await Promise.all([
    reserve(db, "op1", 30_000_000n),
    reserve(db, "op2", 22_428_801n),
  ]);
  assert.equal(results.filter((r) => r.accepted).length, 1);
  assert.equal(results.find((r) => !r.accepted)?.reason, "OVER_CAPACITY");
  assert.equal(PERSONAL_MEDIA_QUOTA_BYTES, 52_428_800n);
});

test("replacement reservation requires physical headroom and gives no old-object credit", async () => {
  const db = new MemoryReservations();
  db.ledger("u1").committed.push({ allocationId: "old", objectKey: "old.png", bytes: PERSONAL_MEDIA_QUOTA_BYTES });
  assert.deepEqual(await reserve(db, "replacement", 1n), { accepted: false, reason: "OVER_CAPACITY" });
});

test("finalization atomically converts a reservation into a committed allocation", async () => {
  const db = new MemoryReservations();
  await reserve(db, "op1", 100n);
  assert.equal(await resizeMediaReservation(db, "u1", "op1", 80n), true);
  assert.equal(await finalizeMediaReservation(db, "u1", "op1", { allocationId: "a1", objectKey: "op1.png", bytes: 80n }), true);
  assert.equal(await finalizeMediaReservation(db, "u1", "op1", { allocationId: "a1", objectKey: "op1.png", bytes: 80n }), true);
  assert.equal(db.ledger("u1").reservations[0].state, "FINALIZED");
  assert.equal(db.ledger("u1").committed[0].bytes, 80n);
});

test("actual bytes above reservation are recorded rather than undercounted", async () => {
  const db = new MemoryReservations(); await reserve(db, "op1", 50n);
  assert.equal(await resizeMediaReservation(db, "u1", "op1", 51n), true);
  assert.equal(await finalizeMediaReservation(db, "u1", "op1", { allocationId: "a1", objectKey: "op1.png", bytes: 51n }), true);
  assert.equal(db.ledger("u1").reservations[0].state, "FINALIZED");
  assert.equal(db.ledger("u1").committed[0].bytes, 51n);
});

test("an under-reserved physical object cannot commit metadata above peak quota and remains accountable", async () => {
  const db = new MemoryReservations();
  db.ledger("u1").committed.push({ allocationId: "old", objectKey: "old.png", bytes: PERSONAL_MEDIA_QUOTA_BYTES - 50n });
  await reserve(db, "op1", 50n);
  assert.equal(await resizeMediaReservation(db, "u1", "op1", 51n), false);
  assert.equal(await finalizeMediaReservation(db, "u1", "op1", { allocationId: "a1", objectKey: "op1.png", bytes: 51n }), false);
  assert.equal(await reconcileMediaReservation(db, "u1", "op1", { outcome: "OBJECT_PRESENT_UNREFERENCED", objectKey: "op1.png", bytes: 51n }), true);
  assert.equal(db.ledger("u1").orphans[0].bytes, 51n);
  assert.equal(db.ledger("u1").reservations[0].state, "FINALIZED");
});

test("unknown outcome holds capacity and cannot be released without confirmed absence", async () => {
  const db = new MemoryReservations(); await reserve(db, "op1", 50n);
  assert.equal(await markMediaReservationUnknown(db, "u1", "op1"), true);
  assert.equal(await releaseMediaReservation(db, "u1", "op1", false), false);
  assert.equal((await reserve(db, "op2", PERSONAL_MEDIA_QUOTA_BYTES)).accepted, false);
  assert.equal(await releaseMediaReservation(db, "u1", "op1", true), true);
  assert.equal(await releaseMediaReservation(db, "u1", "op1", true), true);
});

test("invalid sizes and overlapping physical category records fail validation", async () => {
  const db = new MemoryReservations();
  assert.deepEqual(await createMediaReservation(db, "u1", "bad", 0n, "bad.png"), { accepted: false, reason: "INVALID_REQUEST" });
  assert.equal(validateDisjointMediaLedger({ committed: [{ allocationId: "a", objectKey: "same", bytes: 1n }], reservations: [], orphans: [{ objectKey: "same", bytes: 2n }] }), false);
});

test("reconciliation releases absent objects, preserves unknown outcomes, and records known orphans", async () => {
  const db = new MemoryReservations();
  await reserve(db, "absent", 30n);
  await markMediaReservationUnknown(db, "u1", "absent");
  assert.equal(await reconcileMediaReservation(db, "u1", "absent", { outcome: "UNKNOWN" }), false);
  assert.equal(await reconcileMediaReservation(db, "u1", "absent", { outcome: "OBJECT_ABSENT_CONFIRMED" }), true);
  await reserve(db, "orphan", 40n);
  await markMediaReservationUnknown(db, "u1", "orphan");
  assert.equal(await reconcileMediaReservation(db, "u1", "orphan", { outcome: "OBJECT_PRESENT_UNREFERENCED", objectKey: "orphan.png", bytes: 40n }), true);
  assert.equal(db.ledger("u1").orphans[0].bytes, 40n);
  assert.equal(await confirmOrphanDeleted(db, "u1", "orphan.png", false), false);
  assert.equal(await confirmOrphanDeleted(db, "u1", "orphan.png", true), true);
  assert.equal(await recordPersonalMediaOrphan(db, "u1", { objectKey: "legacy-orphan.png", bytes: 25n }, true), true);
  assert.equal(await recordPersonalMediaOrphan(db, "u1", { objectKey: "legacy-orphan.png", bytes: 26n }, true), false);
});
