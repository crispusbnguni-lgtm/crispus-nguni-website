import test from "node:test";
import assert from "node:assert/strict";
import { freezeOperationOutcomeReferences, validateOperationOutcomeReferences } from "../../src/lib/academic-persistence/operation-replay.ts";

test("operation outcomes retain a bounded set of immutable references for multi-row actions", () => {
  const refs = [
    { resourceKind: "AcademicGoalRevision", resourceId: "goal-a-rev-3", revision: 3 },
    { resourceKind: "AcademicGoalRevision", resourceId: "goal-b-rev-5", revision: 5 },
  ];
  assert.deepEqual(validateOperationOutcomeReferences(refs), []);
  const frozen = freezeOperationOutcomeReferences(refs);
  assert.equal(Object.isFrozen(frozen), true);
  assert.equal(Object.isFrozen(frozen[0]), true);
  assert.deepEqual(frozen, refs);
});

test("operation outcomes reject oversized, duplicate, mutable-payload and invalid references", () => {
  assert.ok(validateOperationOutcomeReferences([]).includes("OPERATION_OUTCOME_REFERENCE_COUNT_INVALID"));
  assert.ok(validateOperationOutcomeReferences([
    { resourceKind: "AcademicGoalRevision", resourceId: "g", revision: 1, payload: { private: true } },
  ]).includes("OPERATION_OUTCOME_REFERENCE_0_UNSUPPORTED_FIELD"));
  assert.ok(validateOperationOutcomeReferences([
    { resourceKind: "AcademicGoalRevision", resourceId: "g", revision: 1 },
    { resourceKind: "AcademicGoalRevision", resourceId: "g", revision: 2 },
  ]).includes("OPERATION_OUTCOME_REFERENCE_DUPLICATE"));
  assert.throws(() => freezeOperationOutcomeReferences([{ resourceKind: "Unknown", resourceId: "g", revision: 1 }]), /KIND_INVALID/);
});
