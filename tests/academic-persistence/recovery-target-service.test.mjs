import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/product/formula-registry") {
      return { url: new URL("../../src/lib/product/formula-registry.ts", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { projectRecoveryTarget } = await import("../../src/lib/academic-persistence/recovery-target-service.ts");

const assessment = Object.freeze({
  assessmentId: "exam-1",
  courseId: "course-1",
  category: "EXAM",
  maximumMarks: 100,
  weightPercent: 100,
  availability: "AVAILABLE",
  obtainedMarks: 40,
  verification: "SELF_REPORTED",
  outcome: "FAIL",
  attemptId: "attempt-1",
});

const scenario = {
  contractVersion: 1,
  scenarioId: "makeup-1",
  scenarioType: "MAKEUP",
  treatment: "REPLACE_FOR_PROJECTION",
  courseId: "course-1",
  assessments: Object.freeze([assessment]),
  assessmentId: "exam-1",
  hypotheticalObtainedMarks: 70,
  attemptId: "attempt-2",
};

test("compares a clean outcome with a hypothetical recovery without changing the original", () => {
  const result = projectRecoveryTarget({ scenario, targetPerformance: 60 });
  assert.equal(result.cleanTarget.value.targetGap, 20);
  assert.equal(result.projectedTarget.value.currentPerformance, 70);
  assert.equal(result.projectedTarget.value.targetAlreadyMet, true);
  assert.equal(result.persisted, false);
  assert.equal(assessment.obtainedMarks, 40);
  assert.equal(result.recovery.value.projectedAggregate.value.view, "PROJECTED");
});

test("does not fill a missing mark with zero when comparing the baseline", () => {
  const examinations = [{ ...assessment, availability: "MISSING", obtainedMarks: null, outcome: "UNKNOWN" }];
  const result = projectRecoveryTarget({ scenario: { ...scenario, assessments: examinations }, targetPerformance: 60 });
  assert.equal(result.cleanTarget, null);
  assert.equal(result.projectedTarget.value.currentPerformance, 70);
});

test("surfaces supplementary policy abstention without a target result", () => {
  const result = projectRecoveryTarget({ scenario: { ...scenario, scenarioType: "SUPPLEMENTARY" }, targetPerformance: 60 });
  assert.equal(result.recovery.status, "UNAVAILABLE_POLICY");
  assert.equal(result.projectedTarget, null);
});
