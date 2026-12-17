import test from "node:test";
import assert from "node:assert/strict";
import { runUniversalQuestion } from "../src/lib/product/question-solver/solver.ts";

test("Package 02 trigonometry through the universal solver", () => {
  for (const [question, expected] of [
    ["sin(30°)", 0.5], ["cos(60°)", 0.5], ["tan(45°)", 1],
    ["sin(π/2)", 1], ["sin(π/6)", 0.5], ["cos(π)", -1],
    ["sin(√900), degrees", 0.5], ["arcsin(0.5), degrees", 30],
    ["arcsin(0.5), radians", Math.PI / 6], ["arccos(0.5), degrees", 60],
    ["arctan(1), radians", Math.PI / 4], ["sin(100 grad)", 1],
    ["sin(π/2), explicitly in degrees", Math.sin(Math.PI / 2 * Math.PI / 180)],
    ["sin(30), explicitly in radians", Math.sin(30)],
    ["Calculate the sine of 30 degrees", 0.5], ["2sin(15°)cos(15°)", 0.5],
    ["Convert 180° to radians", Math.PI], ["Convert π radians to degrees", 180],
  ]) {
    const result = runUniversalQuestion({ question });
    assert.equal(result.ok, true, question);
    assert.equal(typeof result.answer?.numericValue, "number", question);
    assert.ok(Math.abs(result.answer.numericValue - expected) < 1e-9, question);
  }
  for (const question of ["tan(90°)", "arcsin(2)"]) {
    assert.equal(runUniversalQuestion({ question }).ok, false, question);
  }
});
