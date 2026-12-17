import test from "node:test";
import assert from "node:assert/strict";
import { validateCorrectionAppend, validateCorrectionChain } from "../../src/lib/academic-persistence/correction-chain.ts";

const identity = { workspaceId: "w", academicYearId: "y", academicTermId: "t", courseId: "c", assessmentKey: "cat-1", attemptKey: "ordinary" };
const r1 = { id: "r1", identity, revision: 1, supersedesId: null };
const r2 = { id: "r2", identity, revision: 2, supersedesId: "r1" };

test("valid correction chain has a single monotonic head", () => assert.deepEqual(validateCorrectionChain([r1, r2], { id: "r2", revision: 2 }), []));
test("correction append requires same complete identity and expected head", () => {
  assert.deepEqual(validateCorrectionAppend(r1, r2, 1, "CORRECTION"), []);
  assert.ok(validateCorrectionAppend(r1, { ...r2, identity: { ...identity, attemptKey: "repeat" } }, 1, "CORRECTION").includes("APPEND_IDENTITY_MISMATCH"));
  assert.ok(validateCorrectionAppend(r1, r2, 0, "CORRECTION").includes("APPEND_REVISION_CONFLICT"));
  assert.ok(validateCorrectionAppend(r1, r2, 1).includes("APPEND_CORRECTION_REASON_REQUIRED"));
});
test("chain rejects a fork, skipped predecessor and incorrect head", () => {
  assert.ok(validateCorrectionChain([r1, r2, { ...r2, id: "r3" }], { id: "r3", revision: 2 }).includes("CHAIN_INVALID_OR_DUPLICATE_REVISION"));
  assert.ok(validateCorrectionChain([r1, { ...r2, revision: 3 }], { id: "r2", revision: 3 }).includes("CHAIN_INVALID_PREDECESSOR"));
  assert.ok(validateCorrectionChain([r1, r2], { id: "r1", revision: 1 }).includes("CHAIN_HEAD_MISMATCH"));
});
