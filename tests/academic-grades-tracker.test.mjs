import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/academic-computation") return { url: new URL("../src/lib/academic-computation.ts", import.meta.url).href, shortCircuit: true };
  if (specifier === "@/lib/product/formula-registry") return { url: new URL("../src/lib/product/formula-registry.ts", import.meta.url).href, shortCircuit: true };
  if (specifier === "@/lib/academic-grades-tracker-core") return { url: new URL("../src/lib/academic-grades-tracker-core.ts", import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
} });

const tracker = await import("../src/lib/academic-grades-tracker-core.ts");
const course = { id: "course-a", name: "Biology", code: "BIO1", academicYearId: "year-a", credits: 3, terms: [{ term: { id: "term-a", name: "Semester 1" } }] };
const assessment = (overrides = {}) => ({ assessmentId: "a1", courseId: "course-a", termId: "term-a", title: "CAT 1", category: "CAT", maximumMarks: 30, weightPercent: 30, availability: "AVAILABLE", obtainedMarks: 0, outcome: "UNKNOWN", attemptType: "ORDINARY", attemptId: "attempt-1", correctsResultId: null, ...overrides });
const goal = (overrides = {}) => ({ goalId: "g1", scope: "COURSE", scopeId: "course-a", metric: "PERCENTAGE_MEAN", targetValue: 70, effectiveFrom: "2026-01-01", effectiveTo: null, primary: true, policyId: null, policyVersion: null, revision: 0, status: "ACTIVE", ...overrides });

test("accepts genuine zero but rejects missing results carrying marks", () => {
  assert.deepEqual(tracker.validateTrackerAssessment(assessment({ obtainedMarks: 0 })), []);
  assert.ok(tracker.validateTrackerAssessment(assessment({ availability: "MISSING", obtainedMarks: 0 })).length > 0);
});

test("keeps pending, missing, and disputed rows out of clean numeric aggregation", () => {
  for (const availability of ["PENDING", "MISSING", "DISPUTED"]) {
    const row = assessment({ availability, obtainedMarks: availability === "DISPUTED" ? 12 : null });
    const aggregate = tracker.getCourseAggregate("course-a", [row]);
    assert.equal(aggregate?.status, "INCOMPLETE");
    assert.equal(aggregate?.provisionalValue?.includedCount, 0);
  }
});

test("does not renormalize a partial weight or permit course assessment weights above 100", () => {
  const partial = tracker.getCourseAggregate("course-a", [assessment()]);
  assert.equal(partial?.status, "INCOMPLETE");
  assert.equal(partial?.provisionalValue?.rawPercentage, 0);
  assert.ok(tracker.validateTrackerAssessment(assessment({ weightPercent: 100.1 })).length > 0);
});

test("a correction supersedes the prior row in the effective course total", () => {
  const original = assessment({ assessmentId: "original", obtainedMarks: 9 });
  const other = assessment({ assessmentId: "exam", category: "EXAM", title: "Exam", maximumMarks: 70, weightPercent: 70, obtainedMarks: 56, attemptId: "attempt-exam" });
  const corrected = assessment({ assessmentId: "corrected", availability: "CORRECTED", obtainedMarks: 15, correctsResultId: "original", attemptId: "attempt-correction" });
  assert.deepEqual(tracker.getEffectiveTrackerAssessments([original, other, corrected]).map((item) => item.assessmentId), ["exam", "corrected"]);
  const result = tracker.getCourseAggregate("course-a", [original, other, corrected]);
  assert.equal(result?.status, "OK");
  assert.equal(result?.value?.rawPercentage, 71);
});

test("computes equal and credit-weighted clean means from complete course totals", () => {
  const courses = [course, { ...course, id: "course-b", name: "Chemistry", code: "CHEM", credits: 1 }];
  const rows = [
    assessment({ assessmentId: "bio-cat", obtainedMarks: 24 }),
    assessment({ assessmentId: "bio-exam", category: "EXAM", title: "Exam", maximumMarks: 70, weightPercent: 70, obtainedMarks: 56, attemptId: "bio-exam" }),
    assessment({ assessmentId: "chem-cat", courseId: "course-b", obtainedMarks: 15 }),
    assessment({ assessmentId: "chem-exam", courseId: "course-b", category: "EXAM", title: "Exam", maximumMarks: 70, weightPercent: 70, obtainedMarks: 35, attemptId: "chem-exam" }),
  ];
  const means = tracker.getPortfolioAverages(courses, rows, "year-a");
  assert.equal(means.cleanEqual.value?.average, 65);
  assert.equal(means.cleanCredit.value?.average, 72.5);
  assert.equal(means.official.status, "UNAVAILABLE_POLICY");
});

test("personal target math respects completed-weight denominator and feasibility", () => {
  const feasible = tracker.calculatePersonalPercentageGoal(16, 20, 75);
  assert.equal(feasible?.value?.currentPerformance, 80);
  assert.equal(feasible?.value?.targetAlreadyMet, true);
  const infeasible = tracker.calculatePersonalPercentageGoal(10, 80, 90);
  assert.equal(infeasible?.status, "INFEASIBLE");
});

test("allows a personal classification label without claiming an official threshold", () => {
  assert.deepEqual(tracker.validateTrackerGoal([], goal({ metric: "CLASSIFICATION", targetValue: "First Class Honours" })), []);
});

test("enforces one active primary target per scope and accepts dated non-primary targets", () => {
  const active = goal();
  assert.ok(tracker.validateTrackerGoal([active], goal({ goalId: "g2" })).some((message) => message.includes("one active primary")));
  assert.deepEqual(tracker.validateTrackerGoal([active], goal({ goalId: "g2", primary: false, effectiveFrom: "2027-01-01", effectiveTo: "2027-06-30" })), []);
});

test("rejects invalid scales, dates, and target boundaries", () => {
  assert.ok(tracker.validateTrackerAssessment(assessment({ obtainedMarks: 31 })).length > 0);
  assert.ok(tracker.validateTrackerGoal([], goal({ targetValue: 100.1 })).length > 0);
  assert.ok(tracker.validateTrackerGoal([], goal({ effectiveFrom: "2027-02-01", effectiveTo: "2027-01-01" })).length > 0);
});
