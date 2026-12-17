import test from "node:test";
import assert from "node:assert/strict";
import { canonicalGoalScopeKey, sameCanonicalGoalScope } from "../../src/lib/academic-persistence/goal-scope.ts";

test("TERM and SEMESTER aliases share the existing term identity", () => {
  const term = { scope: "TERM", academicYearId: "year-1", academicTermId: "term-2" };
  const semester = { scope: "SEMESTER", academicYearId: "year-1", academicTermId: "term-2" };
  assert.equal(canonicalGoalScopeKey(term), "term:term-2");
  assert.equal(canonicalGoalScopeKey(semester), "term:term-2");
  assert.equal(sameCanonicalGoalScope(term, semester), true);
});

test("typed scope keys remain distinct and missing references fail closed", () => {
  assert.equal(canonicalGoalScopeKey({ scope: "COURSE", courseId: "course-1" }), "course:course-1");
  assert.equal(canonicalGoalScopeKey({ scope: "ACADEMIC_YEAR", academicYearId: "year-1" }), "year:year-1");
  assert.equal(canonicalGoalScopeKey({ scope: "CUMULATIVE" }), "cumulative");
  assert.equal(canonicalGoalScopeKey({ scope: "CUSTOM", customScopeKey: "cohort-x" }), "custom:cohort-x");
  assert.equal(canonicalGoalScopeKey({ scope: "TERM" }), null);
  assert.equal(sameCanonicalGoalScope({ scope: "TERM" }, { scope: "SEMESTER" }), false);
});
