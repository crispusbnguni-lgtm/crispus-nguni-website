import test from "node:test";
import assert from "node:assert/strict";
import { finalizePersonalMediaQuota, processCleanupTask, PrismaMediaQuotaPersistence, reconcileUnknownMetadataCommit, reservePersonalMediaQuota, settleUnknownMediaOutcome, validateQuotaLedger, reconcileUploadedMediaByteSize } from "../src/lib/par05a/media-persistence-services.ts";
import { transitionMediaOperation } from "../src/lib/media-lifecycle-core.ts";
import { PrismaMediaLifecyclePersistence } from "../src/lib/par05a/prisma-adapters.ts";

function fakeQuotaStore(initial = {}) {
  const allocations = [...(initial.allocations ?? [])]; const reservations = [...(initial.reservations ?? [])]; let lock = Promise.resolve();
  const tx = {
    lockAccount: async () => {}, allocations: async () => allocations, reservations: async () => reservations,
    reservation: async (ownerAccountId, operationId) => reservations.find((r) => r.ownerAccountId === ownerAccountId && r.operationId === operationId) ?? null,
    createReservation: async (r) => { if (reservations.some((x) => x.ownerAccountId === r.ownerAccountId && x.operationId === r.operationId)) throw new Error("unique"); const x = { ...r, id: `r${reservations.length}` }; reservations.push(x); return x; },
    transitionReservation: async (owner, operation, expected, next) => { const r = reservations.find((x) => x.ownerAccountId === owner && x.operationId === operation); if (!r || r.state !== expected) return false; Object.assign(r, next); return true; },
    createAllocation: async (a) => { if (allocations.some((x) => x.objectKey === a.objectKey)) throw new Error("unique object"); const x = { ...a, id: `a${allocations.length}` }; allocations.push(x); return x; },
    updateAllocationState: async () => false, deleteAllocationAfterConfirmedStorageRemoval: async (key) => { const i = allocations.findIndex((a) => a.objectKey === key); if (i < 0) return false; allocations.splice(i, 1); return true; },
  };
  return { allocations, reservations, withAccountTransaction: async (_owner, work) => { let release; const previous = lock; lock = new Promise((r) => { release = r; }); await previous; try { await tx.lockAccount(); return await work(tx); } finally { release(); } } };
}

test("atomic quota reservations prevent concurrent oversubscription and deduplicate stable operation identity", async () => {
  const store = fakeQuotaStore({ allocations: [{ id: "a", objectKey: "portfolio-media/used", byteSize: 45_000_000n, state: "ACTIVE" }] });
  const [first, second] = await Promise.all([
    reservePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "1", bucketName: "portfolio-media", objectKey: "one", byteSize: 5_000_000n }),
    reservePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "2", bucketName: "portfolio-media", objectKey: "two", byteSize: 5_000_000n }),
  ]);
  assert.equal([first, second].filter((x) => x.accepted).length, 1);
  const accepted = first.accepted ? first : second;
  assert.equal((await reservePersonalMediaQuota(store, { ownerAccountId: "u", operationId: accepted.reservation.operationId, bucketName: "portfolio-media", objectKey: accepted.reservation.objectKey.split("/")[1], byteSize: 5_000_000n })).accepted, true);
  assert.equal(store.reservations.filter((r) => r.state === "HELD").length, 1);
});

test("unknown quota outcomes retain capacity; confirmed absence releases and confirmed unreferenced bytes become orphan allocations", async () => {
  const store = fakeQuotaStore();
  await reservePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", byteSize: 100n });
  assert.equal(await settleUnknownMediaOutcome(store, { ownerAccountId: "u", operationId: "op" }), true);
  assert.equal(store.reservations[0].state, "OUTCOME_UNKNOWN");
  assert.equal(await settleUnknownMediaOutcome(store, { ownerAccountId: "u", operationId: "op", objectPresentUnreferenced: true, bucketName: "b", objectKey: "k", byteSize: 105n }), true);
  assert.equal(store.reservations[0].state, "RELEASED");
  assert.equal(store.allocations[0].state, "ORPHANED");
  assert.equal(validateQuotaLedger(store.allocations, store.reservations), true);
});

test("finalization requires confirmed metadata and physical removal needs storage and reference evidence", async () => {
  const store = fakeQuotaStore();
  await reservePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", byteSize: 10n });
  assert.equal(await finalizePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", actualByteSize: 11n, metadataCommitConfirmed: false }), false);
  assert.equal(await finalizePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", actualByteSize: 11n, metadataCommitConfirmed: true }), false);
  assert.equal((await reconcileUploadedMediaByteSize(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", actualByteSize: 11n, objectPresenceConfirmed: true })).state, "RESERVATION_ADJUSTED");
  assert.equal(await finalizePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", actualByteSize: 11n, metadataCommitConfirmed: true }), true);
  assert.equal(store.allocations[0].byteSize, 11n);
  assert.equal(validateQuotaLedger(store.allocations, store.reservations), true);
  assert.equal(await settleUnknownMediaOutcome(store, { ownerAccountId: "u", operationId: "op", confirmedAbsent: true }), false);
});

test("actual upload bytes above quota become an accounted orphan and cannot finalize metadata", async () => {
  const store = fakeQuotaStore({ allocations: [{ id: "a", objectKey: "b/used", byteSize: 52_428_750n, state: "ACTIVE" }] });
  await reservePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", byteSize: 50n });
  const result = await reconcileUploadedMediaByteSize(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", actualByteSize: 51n, objectPresenceConfirmed: true });
  assert.deepEqual(result, { ok: false, state: "ORPHAN_RECORDED" });
  assert.equal(store.allocations[1].state, "ORPHANED");
  assert.equal(store.allocations[1].byteSize, 51n);
  assert.equal(await finalizePersonalMediaQuota(store, { ownerAccountId: "u", operationId: "op", bucketName: "b", objectKey: "k", actualByteSize: 51n, metadataCommitConfirmed: true }), false);
});

test("cleanup preserves referenced and unknown objects, retries definite failures, and is idempotent for absent objects", async () => {
  const base = { id: "t", operationId: "op", bucketName: "b", objectKey: "k", state: "PENDING", attemptCount: 1, nextAttemptAt: null, reservedAt: null, completedAt: null };
  const calls = []; const repo = { createTaskIfAbsent: async () => base, claimDueTask: async () => true, recordAttempt: async (_id, outcome) => { calls.push(outcome); return true; }, references: async () => "CLEAR", recordOutcome: async (_id, outcome) => { calls.push(outcome); return true; } };
  assert.equal(await processCleanupTask({ repository: { ...repo, references: async () => "REFERENCED" }, storage: { remove: async () => { throw Error("must not run"); } }, task: base, now: new Date(), claimUntil: new Date(Date.now() + 1000) }), "PRESERVED_REFERENCED");
  assert.ok(calls.includes("RETRY"));
  assert.equal(await processCleanupTask({ repository: repo, storage: { remove: async () => "ALREADY_ABSENT" }, task: base, now: new Date(), claimUntil: new Date(Date.now() + 1000) }), "COMPLETED");
  assert.ok(calls.includes("COMPLETED"));
});

test("Prisma adapter uses a serializable transaction and transaction-scoped advisory account lock", async () => {
  const captured = { isolation: null, query: null, value: null };
  const delegate = { findMany: async () => [], findUnique: async () => null, create: async () => ({ id: "x" }), updateMany: async () => ({ count: 1 }), deleteMany: async () => ({ count: 1 }) };
  const prisma = { $transaction: async (work, options) => { captured.isolation = options.isolationLevel; return work({ $queryRawUnsafe: async (q, v) => { captured.query = q; captured.value = v; }, personalMediaAllocation: delegate, mediaQuotaReservation: delegate }); } };
  const adapter = new PrismaMediaQuotaPersistence(prisma);
  await adapter.withAccountTransaction("account-1", async (tx) => tx.lockAccount("account-1"));
  assert.equal(captured.isolation, "Serializable");
  assert.match(captured.query, /pg_advisory_xact_lock/);
  assert.equal(captured.value, "crispus-media-quota:account-1");
});

test("durable lifecycle core uses transition events and represents cleanup-not-required", () => {
  const base = { operationId: "op", accountId: "user", assetId: "asset", candidateObjectKey: "candidate", previousObjectKey: null, state: "METADATA_COMMITTED", version: 4 };
  const done = transitionMediaOperation(base, "CLEANUP_NOT_REQUIRED");
  assert.equal(done.state, "CLEANUP_COMPLETED");
  assert.equal(done.version, 5);
  assert.throws(() => transitionMediaOperation(base, "CLEANUP_CONFIRMED"));
});

test("Prisma lifecycle adapter enforces operation identity, legal transitions, old-object-only cleanup and terminal completion", async () => {
  const operations = new Map(); const cleanup = new Set();
  const lifecycleDelegate = {
    async create({ data }) { if (operations.has(data.operationId)) { const error = new Error("duplicate"); error.code = "P2002"; throw error; } operations.set(data.operationId, { ...data }); return { ...data }; },
    async findUnique({ where }) { return [...operations.values()].find((item) => item.operationId === where.operationId) ?? null; },
    async updateMany({ where, data }) { const row = [...operations.values()].find((item) => item.operationId === where.operationId); if (!row || row.version !== where.version) return { count: 0 }; Object.assign(row, { state: data.state, version: row.version + 1 }); return { count: 1 }; },
  };
  const prisma = { $transaction: async (work) => work({
    mediaLifecycleOperation: lifecycleDelegate,
    mediaLifecycleAttempt: { async findMany() { return []; }, async create() { return {}; } },
    storageCleanupTask: { async create({ data }) { const key = `${data.operationId}:${data.objectKey}`; if (cleanup.has(key)) { const error = new Error("duplicate"); error.code = "P2002"; throw error; } cleanup.add(key); return data; } },
    mediaLifecycleEvidence: { async create() { return {}; } },
    auditLog: {}, user: {},
    async $queryRawUnsafe() { return []; },
  }) };
  const persistence = new PrismaMediaLifecyclePersistence(prisma);
  const base = { id: "op-row", version: 0, operationId: "op-1", ownerAccountId: "u1", operationType: "REPLACE", subjectType: "WorkspaceMedia", subjectId: "asset-1", bucketName: "private", candidateObjectKey: "new.png", previousObjectKey: "old.png", state: "UPLOAD_INITIATED" };
  await persistence.createOperation(base);
  await assert.rejects(persistence.createOperation({ ...base, subjectId: "other-asset" }), /identity conflict/);
  assert.equal(await persistence.transitionIfVersion("op-1", 0, "METADATA_COMMITTED"), false);
  assert.equal(await persistence.transitionIfVersion("op-1", 0, "OBJECT_UPLOADED"), true);
  assert.equal(await persistence.reserveCleanup("op-1", "new.png"), false);
  assert.equal(await persistence.reserveCleanup("op-1", "old.png"), false);
  await assert.rejects(persistence.completeOperation("op-1", "SUCCEEDED"), /terminal state/);
  const transitions = ["METADATA_COMMIT_PENDING", "METADATA_COMMITTED", "OLD_OBJECT_CLEANUP_PENDING"];
  let version = 1;
  for (const state of transitions) { assert.equal(await persistence.transitionIfVersion("op-1", version, state), true); version += 1; }
  assert.equal(await persistence.reserveCleanup("op-1", "new.png"), false);
  assert.equal(await persistence.reserveCleanup("op-1", "old.png"), true);
  for (const state of ["CLEANUP_ATTEMPTED", "CLEANUP_COMPLETED"]) { assert.equal(await persistence.transitionIfVersion("op-1", version, state), true); version += 1; }
  await persistence.completeOperation("op-1", "SUCCEEDED");
  const terminal = await persistence.findByOperationId("op-1");
  await persistence.completeOperation("op-1", "SUCCEEDED");
  assert.equal((await persistence.findByOperationId("op-1")).version, terminal.version);
});

test("unknown metadata commits reconcile only positive persistence evidence and never infer absence from one read", async () => {
  const row = { id: "background-1" };
  assert.deepEqual(await reconcileUnknownMetadataCommit(async () => row), { outcome: "COMMITTED", record: row });
  assert.deepEqual(await reconcileUnknownMetadataCommit(async () => null), { outcome: "UNKNOWN" });
  assert.deepEqual(await reconcileUnknownMetadataCommit(async () => { throw new Error("database unavailable"); }), { outcome: "UNKNOWN" });
});
