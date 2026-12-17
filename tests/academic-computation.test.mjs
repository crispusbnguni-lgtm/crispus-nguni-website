import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/product/formula-registry") return { url: new URL("../src/lib/product/formula-registry.ts", import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
} });

const engine = await import("../src/lib/academic-computation.ts");
const policy = {
  contractVersion: 1,
  policyId: "synthetic-policy",
  policyVersion: "v1",
  sourceReference: "synthetic-source-v1",
  verified: true,
  courseWeightMethod: "EQUAL",
  incompleteResults: "UNAVAILABLE",
  confirmedFailureTreatment: "INCLUDE_SCORE",
  supplementaryTreatment: "REPLACE_ATTEMPT",
  supplementaryAssessmentMaximumPercent: "NO_CAP",
  rounding: { mode: "HALF_UP", decimalPlaces: 2 },
};
const assessment = (assessmentId, obtainedMarks, maximumMarks, weightPercent, overrides = {}) => ({
  assessmentId,
  courseId: "course-1",
  category: assessmentId.toLowerCase().includes("exam") ? "EXAM" : "CAT",
  maximumMarks,
  weightPercent,
  availability: obtainedMarks === null ? "MISSING" : "AVAILABLE",
  obtainedMarks,
  verification: "SELF_REPORTED",
  outcome: "UNKNOWN",
  attemptId: `${assessmentId}-attempt-1`,
  ...overrides,
});
const resultRow = (resultId, percentage, credits = 1, overrides = {}) => ({
  resultId,
  courseId: `course-${resultId}`,
  periodId: "period-1",
  availability: percentage === null ? "MISSING" : "AVAILABLE",
  percentage,
  credits,
  verification: "SELF_REPORTED",
  outcome: "UNKNOWN",
  attemptId: `${resultId}-attempt-1`,
  ...overrides,
});

test("Fixture A: weighted CAT and examination use the specified contribution formula", () => {
  const computed = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [assessment("cat-1", 18, 30, 30), assessment("exam-1", 56, 70, 70)] });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.rawPercentage, 74);
  assert.equal(computed.value.configuredWeightPercent, 100);
  assert.equal(computed.value.formula, "obtainedMarks / maximumMarks * weightPercent");
});

test("Fixture B: 30 completed units at 72 and 10 remaining require 84 for a 75 target", () => {
  const computed = engine.calculateAcademicTarget({ contractVersion: 1, completedValues: new Array(30).fill(72), remainingCount: 10, targetPerformance: 75, targetSource: { kind: "USER_PERCENT" } });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.currentPerformance, 72);
  assert.equal(computed.value.requiredRemainingAverage, 84);
  assert.equal(computed.value.maximumAchievable, 79);
});

test("Fixture C: a completed numeric zero remains available and counts as a result", () => {
  const zero = resultRow("zero", 0, 1, { outcome: "FAIL" });
  const computed = engine.calculateAcademicAverage({ contractVersion: 1, scope: "SEMESTER", view: "CLEAN_COMPLETED", method: "EQUAL", results: [zero, resultRow("pass", 80)] });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.average, 40);
  assert.equal(computed.value.includedCount, 2);
  assert.equal(computed.value.failureCount, 1);
});

test("Fixture D: missing or pending assessments are not coerced to numeric zero", () => {
  const rows = [assessment("cat-1", 18, 30, 30), assessment("exam-1", null, 70, 70, { availability: "PENDING" })];
  const computed = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: rows });
  assert.equal(computed.status, "INCOMPLETE");
  assert.equal(computed.value, undefined);
  assert.equal(computed.provisionalValue.rawPercentage, 18);
  assert.equal(computed.provisionalValue.excluded[0].reason, "PENDING");
});

test("Fixture E: official policy is required and explicit failure treatment is preserved", () => {
  const failed = assessment("exam-1", 20, 100, 100, { outcome: "FAIL", policyReference: policy.sourceReference });
  const noPolicy = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "OFFICIAL", assessments: [failed] });
  assert.equal(noPolicy.status, "UNAVAILABLE_POLICY");
  const official = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "OFFICIAL", policy, assessments: [failed] });
  assert.equal(official.status, "OK");
  assert.equal(official.value.rawPercentage, 20);
  assert.equal(official.value.outcome, "UNKNOWN");
  assert.equal(official.value.confirmedFailureCount, 1);
  assert.equal(official.value.policyReference, policy.sourceReference);
  const unitFailurePolicy = { ...policy, confirmedFailureTreatment: "UNIT_FAILURE" };
  const officialAverage = engine.calculateAcademicAverage({ contractVersion: 1, scope: "ACADEMIC_YEAR", view: "OFFICIAL", method: "EQUAL", policy: unitFailurePolicy, results: [resultRow("failed", 20, 1, { outcome: "FAIL", policyReference: policy.sourceReference })] });
  assert.equal(officialAverage.value.failureCount, 1);
  assert.equal(officialAverage.value.outcome, "FAIL");
});

test("Fixture F: recovery replacement is hypothetical and leaves original records unchanged", () => {
  const originals = [assessment("cat-1", 12, 30, 30), assessment("exam-1", 40, 70, 70)];
  const before = structuredClone(originals);
  const projection = engine.simulateRecovery({ contractVersion: 1, scenarioId: "scenario-1", scenarioType: "MAKEUP", treatment: "REPLACE_FOR_PROJECTION", courseId: "course-1", assessments: originals, assessmentId: "exam-1", hypotheticalObtainedMarks: 63, attemptId: "attempt-2" });
  assert.equal(projection.status, "OK");
  assert.equal(projection.value.persisted, false);
  assert.equal(projection.value.originalAggregate.value.rawPercentage, 52);
  assert.equal(projection.value.projectedAggregate.value.rawPercentage, 75);
  assert.equal(projection.value.projectedAggregate.value.hypothetical, true);
  assert.deepEqual(originals, before);
  assert.equal(originals[1].attemptId, "exam-1-attempt-1");
});

test("supplementary scenarios require an explicit added weight and stay hypothetical", () => {
  const originals = [assessment("cat-1", 18, 30, 30)];
  const before = structuredClone(originals);
  const supplementaryPolicy = { ...policy, supplementaryTreatment: "ADD_WEIGHTED_COMPONENT" };
  const projection = engine.simulateRecovery({ contractVersion: 1, scenarioId: "scenario-supp", scenarioType: "SUPPLEMENTARY", treatment: "ADD_WEIGHTED_ATTEMPT", courseId: "course-1", assessments: originals, assessmentId: "supp-1", hypotheticalObtainedMarks: 56, hypotheticalMaximumMarks: 70, hypotheticalWeightPercent: 70, attemptId: "supp-attempt", policy: supplementaryPolicy });
  assert.equal(projection.status, "OK");
  assert.equal(projection.value.projectedAggregate.value.rawPercentage, 74);
  assert.equal(projection.value.projectedAggregate.value.hypothetical, true);
  assert.deepEqual(originals, before);
  assert.match(projection.value.assumptions.join(" "), /verified policy synthetic-source-v1/);
  const capped = engine.simulateRecovery({ contractVersion: 1, scenarioId: "scenario-supp-cap", scenarioType: "SUPPLEMENTARY", treatment: "ADD_WEIGHTED_ATTEMPT", courseId: "course-1", assessments: originals, assessmentId: "supp-cap", hypotheticalObtainedMarks: 56, hypotheticalMaximumMarks: 70, hypotheticalWeightPercent: 70, attemptId: "supp-attempt-cap", policy: { ...supplementaryPolicy, supplementaryAssessmentMaximumPercent: 50 } });
  assert.equal(capped.value.projectedAggregate.value.rawPercentage, 53);
  const unavailable = engine.simulateRecovery({ contractVersion: 1, scenarioId: "scenario-supp-unknown", scenarioType: "SUPPLEMENTARY", treatment: "ADD_WEIGHTED_ATTEMPT", courseId: "course-1", assessments: originals, assessmentId: "supp-unknown", hypotheticalObtainedMarks: 56, hypotheticalMaximumMarks: 70, hypotheticalWeightPercent: 70, attemptId: "supp-attempt-unknown" });
  assert.equal(unavailable.status, "UNAVAILABLE_POLICY");
});

test("Fixture G: credit weighted mean reuses the registered generic weighted-mean formula", () => {
  const computed = engine.calculateAcademicAverage({ contractVersion: 1, scope: "CUMULATIVE", view: "CLEAN_COMPLETED", method: "CREDIT", results: [resultRow("three-credit", 80, 3), resultRow("one-credit", 90, 1)] });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.average, 82.5);
  assert.equal(computed.value.denominator, 4);
});

test("Fixture H: official classification or average abstains without an applicable verified policy", () => {
  const computed = engine.calculateAcademicAverage({ contractVersion: 1, scope: "SEMESTER", view: "OFFICIAL", method: "EQUAL", results: [resultRow("r1", 78)] });
  assert.equal(computed.status, "UNAVAILABLE_POLICY");
  assert.match(computed.reasons[0], /verified, versioned policy/);
});

test("Fixture I: incomplete or invalid configured assessment weights are not normalized", () => {
  const incomplete = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [assessment("cat-1", 18, 30, 30), assessment("exam-1", 56, 70, 50)] });
  assert.equal(incomplete.status, "INCOMPLETE");
  assert.equal(incomplete.provisionalValue.configuredWeightPercent, 80);
  assert.equal(incomplete.provisionalValue.remainingWeightPercent, 20);
  const excessive = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [assessment("cat-1", 18, 30, 60), assessment("exam-1", 56, 70, 50)] });
  assert.equal(excessive.status, "INVALID_INPUT");
  assert.match(excessive.reasons[0], /not normalized/);
});

test("Fixture J: invalid marks, non-finite numbers, maxima and credits are rejected", () => {
  for (const invalid of [assessment("a", -1, 20, 100), assessment("a", 21, 20, 100), assessment("a", Infinity, 20, 100), assessment("a", 1, 0, 100)]) {
    assert.equal(engine.validateAssessmentInput(invalid).length > 0, true);
  }
  const badCredit = engine.calculateAcademicAverage({ contractVersion: 1, scope: "SEMESTER", view: "CLEAN_COMPLETED", method: "CREDIT", results: [resultRow("r1", 50, 0)] });
  assert.equal(badCredit.status, "INVALID_INPUT");
  assert.equal(engine.validateAssessmentInput(null).length > 0, true);
});

test("Fixture K: target beyond achievable range is explicitly infeasible", () => {
  const computed = engine.calculateAcademicTarget({ contractVersion: 1, completedValues: [80], remainingCount: 1, targetPerformance: 95, targetSource: { kind: "USER_PERCENT" } });
  assert.equal(computed.status, "INFEASIBLE");
  assert.equal(computed.value.maximumAchievable, 90);
  assert.equal(computed.value.feasible, false);
});

test("Fixture L: an already satisfied target requires no additional minimum contribution", () => {
  const computed = engine.calculateAcademicTarget({ contractVersion: 1, completedValues: [80, 90], remainingCount: 2, targetPerformance: 75, targetSource: { kind: "USER_PERCENT" } });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.targetAlreadyMet, true);
  assert.equal(computed.value.requiredRemainingAverage, 65);
  assert.equal(computed.value.remainingImprovementRequired, 0);
  const noRemaining = engine.calculateAcademicTarget({ contractVersion: 1, completedValues: [70], remainingCount: 0, targetPerformance: 70, targetSource: { kind: "USER_PERCENT" } });
  assert.equal(noRemaining.value.feasible, true);
  assert.equal(noRemaining.value.requiredRemainingAverage, 0);
});

test("targets accept an explicitly referenced policy target and credit weighting", () => {
  const computed = engine.calculateAcademicTarget({ contractVersion: 1, completedValues: [80, 90], completedWeights: [3, 1], remainingCount: 1, remainingWeight: 2, targetPerformance: 80, targetSource: { kind: "POLICY_VALUE", sourceReference: "synthetic-policy-v1", verified: true } });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.currentPerformance, 82.5);
  assert.equal(computed.value.requiredRemainingAverage, 75);
  assert.equal(computed.value.targetSourceReference, "synthetic-policy-v1");
  assert.equal(computed.value.targetPolicyVerified, true);
  const unverified = engine.calculateAcademicTarget({ contractVersion: 1, completedValues: [80], remainingCount: 1, targetPerformance: 70, targetSource: { kind: "POLICY_VALUE", sourceReference: "user-entered-policy", verified: false } });
  assert.equal(unverified.value.targetPolicyVerified, false);
  assert.equal(engine.calculateAcademicTarget({ contractVersion: 1, completedValues: [80], remainingCount: 1, targetPerformance: 75 }).status, "INVALID_INPUT");
});

test("Fixture M: corrections and attempts retain independent identities", () => {
  const corrected = resultRow("r-new", 75, 2, { availability: "CORRECTED", correctsResultId: "r-old", attemptId: "attempt-2" });
  const average = engine.calculateAcademicAverage({ contractVersion: 1, scope: "COURSE_SET", view: "CLEAN_COMPLETED", method: "EQUAL", results: [corrected] });
  assert.equal(average.status, "OK");
  assert.deepEqual(average.value.includedResultIds, ["r-new"]);
  assert.deepEqual(average.value.includedAttempts, [{ resultId: "r-new", attemptId: "attempt-2", correctsResultId: "r-old" }]);
  assert.equal(corrected.correctsResultId, "r-old");
  assert.equal(corrected.attemptId, "attempt-2");
});

test("multiple completed attempts for the same course require explicit selection", () => {
  const computed = engine.calculateAcademicAverage({ contractVersion: 1, scope: "CUMULATIVE", view: "CLEAN_COMPLETED", method: "EQUAL", results: [resultRow("first", 50, 1, { courseId: "course-repeat", attemptId: "attempt-1" }), resultRow("repeat", 80, 1, { courseId: "course-repeat", attemptId: "attempt-2" })] });
  assert.equal(computed.status, "INCOMPLETE");
  assert.match(computed.reasons[0], /MULTIPLE_ATTEMPTS_REQUIRE_EXPLICIT_SELECTION/);
});

test("Fixture N: empty academic result sets return an explicit insufficient-data state", () => {
  const computed = engine.calculateAcademicAverage({ contractVersion: 1, scope: "COURSE_SET", view: "CLEAN_COMPLETED", method: "EQUAL", results: [] });
  assert.equal(computed.status, "INSUFFICIENT_DATA");
  const assessments = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [] });
  assert.equal(assessments.status, "INVALID_INPUT");
  const unconfigured = { assessmentId: "not-configured", courseId: "course-1", category: "OTHER", maximumMarks: null, weightPercent: null, availability: "UNCONFIGURED", obtainedMarks: null, verification: "SELF_REPORTED", outcome: "UNKNOWN", attemptId: "attempt-none" };
  assert.deepEqual(engine.validateAssessmentInput(unconfigured), []);
  assert.equal(engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [unconfigured] }).status, "INCOMPLETE");
});

test("Fixture O: rounding rules are explicit, bounded and deterministic", () => {
  assert.equal(engine.roundAcademicValue(74.125, { mode: "HALF_UP", decimalPlaces: 2 }), 74.13);
  assert.equal(engine.roundAcademicValue(74.125, { mode: "HALF_EVEN", decimalPlaces: 2 }), 74.12);
  assert.equal(engine.roundAcademicValue(74.129, { mode: "TRUNCATE", decimalPlaces: 2 }), 74.12);
  assert.throws(() => engine.roundAcademicValue(1, { mode: "HALF_UP", decimalPlaces: 9 }), RangeError);
});

test("remaining assessment marks require complete explicit weights and report feasibility", () => {
  const required = engine.calculateRequiredRemainingMarks({ contractVersion: 1, currentContribution: 18, completedWeightPercent: 30, remainingWeightPercent: 70, targetPercent: 75, maximumMarks: 70 });
  assert.equal(required.status, "OK");
  assert.equal(required.value.requiredPercentageOfRemainingAssessment, 570 / 7);
  assert.equal(required.value.requiredMarks, 57);
  const impossible = engine.calculateRequiredRemainingMarks({ contractVersion: 1, currentContribution: 10, completedWeightPercent: 30, remainingWeightPercent: 70, targetPercent: 90, maximumMarks: 70 });
  assert.equal(impossible.status, "INFEASIBLE");
  const incomplete = engine.calculateRequiredRemainingMarks({ contractVersion: 1, currentContribution: 18, completedWeightPercent: 30, remainingWeightPercent: 60, targetPercent: 75, maximumMarks: 70 });
  assert.equal(incomplete.status, "INCOMPLETE");
});

test("projected average requires explicit hypothetical inputs and never claims official status", () => {
  const computed = engine.calculateAcademicAverage({ contractVersion: 1, scope: "SEMESTER", view: "PROJECTED", method: "EQUAL", assumptions: ["next unit score is hypothetical"], results: [resultRow("actual", 70), resultRow("hypothetical", 90, 1, { hypothetical: true })] });
  assert.equal(computed.status, "OK");
  assert.equal(computed.value.average, 80);
  assert.equal(computed.value.hypothetical, true);
  assert.equal(computed.value.policyReference, null);
  assert.equal(engine.calculateAcademicAverage({ contractVersion: 1, scope: "SEMESTER", view: "PROJECTED", method: "EQUAL", results: [resultRow("r1", 90)] }).status, "INVALID_INPUT");
});

test("bounded validation rejects duplicate identities and cross-course assessment rows", () => {
  const duplicate = assessment("same", 5, 10, 50);
  const invalid = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [duplicate, { ...duplicate }] });
  assert.equal(invalid.status, "INVALID_INPUT");
  const foreign = engine.calculateAssessmentAggregate({ contractVersion: 1, courseId: "course-1", view: "CLEAN_COMPLETED", assessments: [assessment("a", 5, 10, 100, { courseId: "course-2" })] });
  assert.equal(foreign.status, "INVALID_INPUT");
});
