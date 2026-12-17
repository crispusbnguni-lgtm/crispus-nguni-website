import test from "node:test";
import assert from "node:assert/strict";
import { canonicalizeOperationPayload, decideIdempotencyReplay, fingerprintOperationPayload, sameOperationIdentity, validateOperationIdentity } from "../../src/lib/academic-persistence/idempotency.ts";
import { checkExpectedRevision } from "../../src/lib/academic-persistence/revision.ts";
import { persistenceErrorResponse, persistenceUnavailable } from "../../src/lib/academic-persistence/operation-errors.ts";

test("expected revisions implement create and compare-and-set without coercion", () => {
  assert.deepEqual(checkExpectedRevision(null, null), { ok: true, nextRevision: 1 });
  assert.deepEqual(checkExpectedRevision(3, 3), { ok: true, nextRevision: 4 });
  assert.deepEqual(checkExpectedRevision(3, 2), { ok: false, code: "REVISION_CONFLICT" });
  assert.deepEqual(checkExpectedRevision(3, "3"), { ok: false, code: "INVALID_EXPECTED_REVISION" });
});
test("operation identity includes workspace, actor, operation type and bounded key", () => {
  const identity = { workspaceId: "w", actorUserId: "u", operationType: "ACADEMIC_RESULT_WRITE", idempotencyKey: "k1" };
  assert.deepEqual(validateOperationIdentity(identity), []);
  assert.equal(sameOperationIdentity(identity, { ...identity, operationType: "ACADEMIC_GOAL_WRITE" }), false);
  assert.ok(validateOperationIdentity({ ...identity, idempotencyKey: "bad key" }).includes("OPERATION_KEY_INVALID"));
});
test("canonical fingerprints ignore object key order, use keyed HMAC and reject float payloads", () => {
  assert.equal(canonicalizeOperationPayload({ b: 2, a: 1 }), canonicalizeOperationPayload({ a: 1, b: 2 }));
  const secret = new Uint8Array(32).fill(7);
  assert.equal(fingerprintOperationPayload({ a: 1 }, secret), fingerprintOperationPayload({ a: 1 }, secret));
  assert.notEqual(fingerprintOperationPayload({ a: 1 }, secret), fingerprintOperationPayload({ a: 2 }, secret));
  assert.throws(() => fingerprintOperationPayload({ mark: 1.25 }, secret), /SAFE_INTEGERS/);
  assert.throws(() => fingerprintOperationPayload({}, new Uint8Array(8)), /TOO_SHORT/);
});
test("idempotency replay returns the original immutable revision and distinguishes conflict/expiry", () => {
  const stored = { fingerprint: "f", status: "SUCCEEDED", expiresAt: "2026-03-01T00:00:00.000Z", response: { resourceKind: "AcademicResultRecord", resourceId: "r-old", revision: 2 }, failureCode: null };
  assert.deepEqual(decideIdempotencyReplay(stored, "f", "2026-02-01T00:00:00.000Z"), { kind: "REPLAY_SUCCESS", response: stored.response });
  assert.equal(decideIdempotencyReplay(stored, "different", "2026-02-01T00:00:00.000Z").kind, "KEY_REUSED");
  assert.equal(decideIdempotencyReplay(stored, "f", "2026-03-01T00:00:00.000Z").kind, "EXPIRED");
  assert.equal(decideIdempotencyReplay({ ...stored, status: "STARTED" }, "f", "2026-02-01T00:00:00.000Z").kind, "WAIT");
});
test("failure is explicit until a durable repository exists and API errors stay allowlisted", () => {
  assert.deepEqual(persistenceUnavailable(), { ok: false, code: "PERSISTENCE_UNAVAILABLE", retryable: true });
  assert.deepEqual(persistenceErrorResponse("PERSISTENCE_UNAVAILABLE"), { status: 503, body: { success: false, code: "PERSISTENCE_UNAVAILABLE", message: "Saving is not available yet.", retryable: true } });
});
