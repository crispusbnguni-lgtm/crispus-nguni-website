import test from "node:test";
import assert from "node:assert/strict";
import { runUniversalQuestion } from "../src/lib/product/question-solver/solver.ts";

const solve = (question) => runUniversalQuestion({ question });

test("quadratic inequality boundaries retain strictness and coefficient sign", () => {
  for (const [question, expected] of [
    ["Solve x^2 <= 0", "x = 0"],
    ["Solve x^2 < 0", "No real solution"],
    ["Solve -x^2 > -4", "-2 < x < 2"],
  ]) assert.equal(solve(question).answer?.text, expected, question);
});

test("symbolic and complex routes preserve mathematical results", () => {
  for (const [question, pattern] of [
    ["Solve x^2+1=0 over complex numbers", /x = i.*x = −i/],
    ["Solve ln(x)=0 over real numbers", /x = 1/],
    ["Solve |x-2|=3", /x = 5.*x = -1/],
    ["Factor x^3-1", /x - 1/],
    ["Rationalize 1/sqrt(2)", /sqrt\(2\)\/2/],
    ["Simplify (x^2-1)/(x-1)", /x - 1 != 0/],
    ["Solve (x^2-1)/(x-1) = 2", /No solution/],
    ["Solve (x-1)/(x-1) = 1", /x - 1 != 0/],
    ["Solve 1/(x-1) = 2", /x = 3\/2/],
    ["Multiply matrices [[1,2],[3,4]] and [[2,0],[1,2]]", /\[4, 4; 10, 8\]/],
  ]) {
    const result = solve(question);
    assert.ok(result.answer, question);
    assert.match(result.answer.text, pattern, question);
  }
});

test("tangent and normal lines use the derivative at the supplied point", () => {
  for (const [question, expected] of [
    ["Find the tangent line to y = x^2 at x = 3", "y - (9) = (6)(x - (3))"],
    ["Find the normal line to y = x^2 at x = 2", "y - (4) = (-1/4)(x - (2))"],
    ["Find the normal line to y = x^2 at x = 0", "x = 0"],
  ]) {
    const result = solve(question);
    assert.equal(result.answer?.text, expected, question);
    assert.equal(result.verification?.verified, true, question);
  }
});

test("explicit textbook data sets use the existing statistics formulas", () => {
  for (const [question, expected] of [
    ["Find the mean of {4, 8, 6, 10, 12}.", 8],
    ["Find the median of {3, 9, 1, 7, 5}.", 5],
    ["Find the sample variance of [2, 4, 6].", 4],
    ["Find the population variance of {2, 4, 6}.", 8 / 3],
  ]) {
    const result = solve(question);
    assert.equal(result.verification?.verified, true, question);
    assert.ok(Math.abs(result.answer.numericValue - expected) < 1e-10, question);
  }
});

test("explicit numeric methods use independent inverse checks", () => {
  for (const [question, expected] of [
    ["Evaluate the real cube root of -64.", -4],
    ["Evaluate log base 2 of 32.", 5],
    ["Evaluate the binomial coefficient C(7, 3).", 35],
    ["Evaluate the permutation 6P2.", 30],
    ["Find the perimeter of a rectangle with sides 12 and 5 using P = 2(12 + 5).", 34],
  ]) {
    const result = solve(question);
    assert.equal(result.verification?.verified, true, question);
    assert.ok(Math.abs(result.answer.numericValue - expected) < 1e-10, question);
  }
});

test("distribution parameters and sampling categories are checked", () => {
  const cases = [
    ["A bag contains 3 red and 4 blue balls. Two balls are selected without replacement. What is the probability both are red?", 1 / 7],
    ["A bag contains 1 red and 4 blue balls. Two balls are selected without replacement. What is the probability both are red?", 0],
    ["Binomial probability of exactly 3 successes in 10 independent trials with success probability 0.2", 0.201326592],
    ["Poisson probability of exactly 2 events with mean 3", Math.exp(-3) * 9 / 2],
  ];
  for (const [question, expected] of cases) {
    const result = solve(question);
    assert.equal(typeof result.answer?.numericValue, "number", question);
    assert.ok(Math.abs(result.answer.numericValue - expected) < 1e-10, question);
  }
  assert.equal(solve("A bag contains 3 red and 4 blue balls. Two balls are selected without replacement. What is the probability both are green?").answer, undefined);
});

test("trigonometric equations enumerate closed intervals and periodic families", () => {
  for (const [question, expected] of [
    ["Solve sin(x) = 0.5 on [0, 360] degrees", "x = 30°; x = 150°"],
    ["Solve cos(x) = 0 on [0, 180] degrees", "x = 90°"],
    ["Solve sin(x) = 0 on [0, 360] degrees", "x = 0°; x = 180°; x = 360°"],
    ["Solve tan(x) = 1", "x = 45° + k·180°, k ∈ ℤ"],
    ["Solve sin(x) = 2", "No real solution"],
  ]) {
    const result = solve(question);
    assert.equal(result.answer?.text, expected, question);
    assert.equal(result.verification?.verified, true, question);
  }
  assert.match(solve("Solve cos(x) = 0 on [0, 2*pi] radians").answer?.text ?? "", /1.57079632679.*4.71238898038/);
  assert.equal(solve("Solve sin(x) = 0.5 on (0, 360) degrees").status, "needs-clarification");
});
