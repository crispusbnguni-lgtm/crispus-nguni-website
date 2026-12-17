import test from "node:test";
import assert from "node:assert/strict";
import { runUniversalQuestion } from "../src/lib/product/question-solver/solver.ts";

test("natural assignments route through the substitution engine", () => {
  for (const [question, expected] of [
    ["Evaluate x × y where x = 4 and y = 5", 20],
    ["Evaluate 3x + 2y where x = 4 and y = 5", 22],
    ["Evaluate x² + y² where x = 3 and y = 4", 25],
    ["Evaluate a(b + c) where a = 2, b = 3 and c = 4", 14],
  ]) {
    const result = runUniversalQuestion({ question });
    assert.equal(result.ok, true, question);
    assert.equal(result.answer?.numericValue, expected, question);
  }
});
