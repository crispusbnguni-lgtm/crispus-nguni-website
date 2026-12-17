import test from "node:test";
import assert from "node:assert/strict";
import { calculate, COMPUTATION_DESTINATIONS, FORMULAS } from "../src/lib/product/formula-registry.ts";
import { focusEndAt, focusPhaseMinutes, formatFocusTime, nextFocusPhase, remainingFocusSeconds } from "../src/lib/product/learning-tools.ts";

test("every admitted formula has provenance and passes its independently stated reference vectors", () => {
  assert.equal(FORMULAS.length, 67);
  assert.equal(new Set(FORMULAS.map((formula) => formula.id)).size, FORMULAS.length);
  assert.equal(FORMULAS.reduce((count, formula) => count + formula.referenceVectors.length, 0), 128);
  for (const formula of FORMULAS) {
    assert.ok(formula.version > 0, formula.id);
    assert.ok(formula.definition.length > 0, formula.id);
    assert.ok(formula.provenance.length > 0, formula.id);
    assert.ok(formula.referenceVectors.length > 0, formula.id);
    for (const vector of formula.referenceVectors) {
      const result = calculate(formula.id, vector.inputs);
      assert.equal(result.ok, true, `${formula.id}: ${JSON.stringify(vector.inputs)}`);
      if (result.ok) assert.ok(Math.abs(result.value - vector.expected) <= 1e-11 * Math.max(1, Math.abs(vector.expected)), `${formula.id}: ${result.value} != ${vector.expected}`);
    }
  }
});

test("twelve calculation destinations are explicit and unsupported ones have no false formula mapping", () => {
  assert.equal(COMPUTATION_DESTINATIONS.length, 12);
  const unavailable = COMPUTATION_DESTINATIONS.filter(({ domains }) => domains.length === 0);
  assert.deepEqual(unavailable.map(({ id }) => id), ["actuarial", "kenyan-statutory", "research-tools"]);
});

test("formula input validation rejects missing, non-finite, out-of-range and non-integer input", () => {
  assert.equal(calculate("physics.average-speed", { distance: 5, time: 0 }).ok, false);
  assert.equal(calculate("math.percentage-of", { value: Number.POSITIVE_INFINITY, percentage: 3 }).ok, false);
  assert.equal(calculate("finance.compound-total", { principal: 1, annualRatePercent: 2, periodsPerYear: 1.5, years: 1 }).ok, false);
  assert.equal(calculate("stats.sample-variance", { values: [2] }).ok, false);
  assert.equal(calculate("not.admitted", {}).ok, false);
});

test("calculation engine catches overflow and bounds list input size", () => {
  assert.equal(calculate("geometry.rectangle-area", { length: 1e308, width: 1e308 }).code, "calculation-overflow");
  assert.equal(calculate("stats.range", { values: new Array(10_001).fill(1) }).code, "invalid-input");
  assert.equal(calculate("math.ratio", { numerator: 1, denominator: 0 }).code, "invalid-input");
  assert.equal(calculate("math.permutations", { n: 171, r: 2 }).code, "invalid-input");
  assert.equal(calculate("math.weighted-mean", { values: [1, 2], weights: [1] }).ok, false);
  assert.equal(calculate("stats.pearson-correlation", { x: [1, 1], y: [2, 3] }).ok, false);
});

test("focus timer reconciles against elapsed time and validates duration", () => {
  assert.equal(focusEndAt(25, 1000), 1_501_000);
  assert.equal(remainingFocusSeconds(10_000, 8_500), 2);
  assert.equal(remainingFocusSeconds(10_000, 10_001), 0);
  assert.equal(formatFocusTime(3599), "59:59");
  assert.equal(focusPhaseMinutes("focus", 25, 5), 25);
  assert.equal(focusPhaseMinutes("break", 25, 5), 5);
  assert.equal(nextFocusPhase("focus"), "break");
  assert.equal(nextFocusPhase("break"), "focus");
  assert.throws(() => focusEndAt(0, 1000), RangeError);
  assert.throws(() => focusPhaseMinutes("break", 25, 61), RangeError);
  assert.throws(() => formatFocusTime(-1), RangeError);
});
