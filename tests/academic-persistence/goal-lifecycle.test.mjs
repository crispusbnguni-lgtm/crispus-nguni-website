import test from "node:test";
import assert from "node:assert/strict";
import { canTransitionGoal, validatePersonalGoal, validatePrimaryGoalTransfer } from "../../src/lib/academic-persistence/goal-lifecycle.ts";
import { personalGoalCanBeEvaluatedWithoutPolicy } from "../../src/lib/academic-persistence/policy-applicability.ts";

const base = { metric: "PERCENTAGE_MEAN", targetValue: "75.000000", effectiveFrom: "2026-01-01", effectiveTo: null };
test("policy-neutral personal percent, GPA and classification targets validate", () => {
  assert.deepEqual(validatePersonalGoal(base), []);
  assert.deepEqual(validatePersonalGoal({ ...base, metric: "GPA", targetValue: "3.50", targetScaleMaximum: "4.00" }), []);
  assert.deepEqual(validatePersonalGoal({ ...base, metric: "CLASSIFICATION", targetValue: "First Class", targetLabel: "First Class" }), []);
  assert.equal(personalGoalCanBeEvaluatedWithoutPolicy("CLASSIFICATION", null), true);
});
test("GPA value must fit its explicitly declared user scale and labels are required", () => {
  assert.ok(validatePersonalGoal({ ...base, metric: "GPA", targetValue: "4.1", targetScaleMaximum: "4.0" }).includes("GOAL_SCALE_VALUE_INVALID"));
  assert.ok(validatePersonalGoal({ ...base, metric: "CUSTOM", targetValue: "" }).includes("GOAL_LABEL_REQUIRED"));
  assert.ok(validatePersonalGoal({ ...base, metric: "PERCENTAGE_MEAN", targetValue: "100.000001" }).includes("GOAL_PERCENTAGE_INVALID"));
});
test("calendar dates and lifecycle transitions are explicit", () => {
  assert.ok(validatePersonalGoal({ ...base, effectiveFrom: "2026-02-30" }).includes("GOAL_DATE_INVALID"));
  assert.equal(canTransitionGoal("DRAFT", "ACTIVE"), true);
  assert.equal(canTransitionGoal("ARCHIVED", "ACTIVE"), false);
  assert.equal(canTransitionGoal("ACHIEVED", "ACTIVE"), false);
});
test("primary transfer requires same workspace scope and both expected revisions", () => {
  const from = { workspaceId: "w", goalId: "old", revision: 2, scope: "TERM", scopeKey: "t1", status: "ACTIVE", isPrimary: true };
  const to = { ...from, goalId: "new", revision: 4, isPrimary: false };
  assert.deepEqual(validatePrimaryGoalTransfer(from, to, 2, 4), []);
  assert.ok(validatePrimaryGoalTransfer(from, { ...to, scopeKey: "t2" }, 2, 4).includes("GOAL_PRIMARY_SCOPE_MISMATCH"));
  assert.ok(validatePrimaryGoalTransfer(from, to, 1, 4).includes("GOAL_PRIMARY_REVISION_CONFLICT"));
});
