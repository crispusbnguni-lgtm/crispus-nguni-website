import assert from "node:assert/strict";
import test from "node:test";

const { transitionMediaOperation, transitionMediaDeletion, decideMediaDeletion, isAllowedMediaOperationStateTransition, isAllowedMediaDeletionStateTransition, isMediaOperationTerminal } = await import("../src/lib/media-lifecycle-core.ts");

function op() {
  return { operationId: "op-1", accountId: "acct-1", assetId: "asset-1", candidateObjectKey: "acct-1/new.png", previousObjectKey: "acct-1/old.png", state: "UPLOAD_INITIATED", version: 0 };
}

test("media lifecycle accepts a complete confirmed replacement path", () => {
  let value = op();
  for (const event of ["UPLOAD_CONFIRMED", "METADATA_COMMIT_STARTED", "METADATA_COMMIT_CONFIRMED", "OLD_OBJECT_CLEANUP_REQUIRED", "CLEANUP_STARTED", "CLEANUP_CONFIRMED"]) value = transitionMediaOperation(value, event);
  assert.equal(value.state, "CLEANUP_COMPLETED");
  assert.equal(value.version, 6);
});

test("uncertain upload and metadata outcomes require evidence before resolution", () => {
  let value = transitionMediaOperation(op(), "UPLOAD_UNCERTAIN");
  assert.throws(() => transitionMediaOperation(value, "METADATA_COMMIT_STARTED"), /Invalid/);
  value = transitionMediaOperation(value, "UPLOAD_CONFIRMED");
  value = transitionMediaOperation(value, "METADATA_COMMIT_STARTED");
  value = transitionMediaOperation(value, "METADATA_COMMIT_UNCERTAIN");
  value = transitionMediaOperation(value, "RECONCILIATION_REQUIRED");
  value = transitionMediaOperation(value, "RECONCILIATION_CONFIRMED_COMMITTED");
  assert.equal(value.state, "METADATA_COMMITTED");
});

test("uncertain cleanup can be reconciled or retried without changing metadata truth", () => {
  let value = op();
  for (const event of ["UPLOAD_CONFIRMED", "METADATA_COMMIT_STARTED", "METADATA_COMMIT_CONFIRMED", "OLD_OBJECT_CLEANUP_REQUIRED", "CLEANUP_STARTED", "CLEANUP_UNCERTAIN", "RECONCILIATION_REQUIRED", "CLEANUP_RETRY_REQUIRED"]) value = transitionMediaOperation(value, event);
  assert.equal(value.state, "OLD_OBJECT_CLEANUP_PENDING");
  assert.throws(() => transitionMediaOperation(value, "UPLOAD_CONFIRMED"), /Invalid/);
});

test("operation identity and versions are validated", () => {
  assert.throws(() => transitionMediaOperation({ ...op(), operationId: " " }, "UPLOAD_UNCERTAIN"), /identity/);
  assert.throws(() => transitionMediaOperation({ ...op(), version: -1 }, "UPLOAD_UNCERTAIN"), /version/);
});

test("persistence transition guards admit only state-machine edges and terminal completion", () => {
  assert.equal(isAllowedMediaOperationStateTransition("UPLOAD_INITIATED", "METADATA_COMMITTED"), false);
  assert.equal(isAllowedMediaOperationStateTransition("UPLOAD_INITIATED", "UPLOAD_OUTCOME_UNKNOWN"), true);
  assert.equal(isAllowedMediaDeletionStateTransition("METADATA_DELETE_PENDING", "DELETION_BLOCKED_REFERENCE"), true);
  assert.equal(isAllowedMediaDeletionStateTransition("METADATA_DELETE_PENDING", "DEFINITIVE_DELETION_COMPLETE"), false);
  assert.equal(isMediaOperationTerminal("CLEANUP_COMPLETED", "SUCCEEDED"), true);
  assert.equal(isMediaOperationTerminal("METADATA_COMMIT_UNKNOWN", "SUCCEEDED"), false);
  assert.equal(isMediaOperationTerminal("RECONCILIATION_REQUIRED", "FAILED"), false);
});

test("unknown and shared references preserve physical objects", () => {
  assert.equal(decideMediaDeletion("UNKNOWN", "STORAGE_CLEANUP_PENDING"), "REQUIRE_RECONCILIATION");
  assert.equal(decideMediaDeletion("SHARED_REFERENCE", "STORAGE_CLEANUP_PENDING"), "REFUSE_DELETE");
  assert.equal(decideMediaDeletion("UNREFERENCED", "STORAGE_CLEANUP_PENDING"), "CLEANUP_STORAGE");
  assert.equal(decideMediaDeletion("UNREFERENCED", "DEFINITIVE_DELETION_COMPLETE"), "DELETION_COMPLETE");
});

test("deletion lifecycle blocks referenced media and completes only after confirmed physical cleanup", () => {
  assert.equal(transitionMediaDeletion("METADATA_DELETE_PENDING", "REFERENCES_FOUND"), "DELETION_BLOCKED_REFERENCE");
  let state = "DELETION_BLOCKED_REFERENCE";
  state = transitionMediaDeletion(state, "REFERENCES_CONFIRMED_CLEAR");
  state = transitionMediaDeletion(state, "METADATA_DELETE_CONFIRMED");
  state = transitionMediaDeletion(state, "STORAGE_CLEANUP_STARTED");
  state = transitionMediaDeletion(state, "STORAGE_CLEANUP_UNKNOWN");
  assert.equal(state, "CLEANUP_OUTCOME_UNKNOWN");
  state = transitionMediaDeletion(state, "RECONCILIATION_REQUIRED");
  state = transitionMediaDeletion(state, "STORAGE_CLEANUP_CONFIRMED");
  assert.equal(state, "DEFINITIVE_DELETION_COMPLETE");
  assert.throws(() => transitionMediaDeletion(state, "STORAGE_CLEANUP_STARTED"), /Invalid/);
});

test("synthetic lifecycle persistence is idempotent and uses version-conditional transitions", async () => {
  const records = new Map(); const attempts = []; const evidence = []; const cleanups = new Set(); const completions = [];
  const persistence = {
    async createOperation(value) { if (records.has(value.operationId)) return records.get(value.operationId); records.set(value.operationId, value); return value; },
    async findByOperationId(id) { return records.get(id) ?? null; },
    async transitionIfVersion(id, expectedVersion, nextState) { const current = records.get(id); if (!current || current.version !== expectedVersion) return false; records.set(id, { ...current, state: nextState, version: current.version + 1 }); return true; },
    async recordAttempt(...args) { attempts.push(args); },
    async reserveCleanup(_id, key) { if (cleanups.has(key)) return false; cleanups.add(key); return true; },
    async recordReconciliationEvidence(...args) { evidence.push(args); },
    async completeOperation(...args) { completions.push(args); },
  };
  const original = op();
  assert.equal(await persistence.createOperation(original), original);
  assert.equal(await persistence.createOperation({ ...op(), state: "DEFINITIVE_FAILURE" }).then((record) => record.state), "UPLOAD_INITIATED");
  assert.equal(await persistence.transitionIfVersion("op-1", 1, "OBJECT_UPLOADED"), false);
  assert.equal(await persistence.transitionIfVersion("op-1", 0, "OBJECT_UPLOADED"), true);
  await persistence.recordAttempt("op-1", "UPLOAD", "SUCCEEDED");
  await persistence.recordReconciliationEvidence("op-1", { observed: "synthetic" });
  assert.equal(await persistence.reserveCleanup("op-1", "acct-1/old.png"), true);
  assert.equal(await persistence.reserveCleanup("op-2", "acct-1/old.png"), false);
  await persistence.completeOperation("op-1", "SUCCEEDED");
  assert.equal(attempts.length, 1); assert.equal(evidence.length, 1); assert.deepEqual(completions, [["op-1", "SUCCEEDED"]]);
});
