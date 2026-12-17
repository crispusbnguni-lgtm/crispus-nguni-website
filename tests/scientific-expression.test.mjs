import test from "node:test";
import assert from "node:assert/strict";
import { evaluateScientificExpression as evaluate } from "../src/lib/product/scientific-expression.ts";

const closeTo = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} differs from ${expected}`);

test("expression precedence, parentheses, unary signs and right-associative powers are correct", () => {
  for (const [expression, expected] of [["2 + 3*4", 14], ["(12 + 8) ÷ 4", 5], ["2^3^2", 512], ["-2^2", -4], ["(-2)^2", 4], ["2^-2", 0.25], ["2(3+4)", 14]]) {
    const result = evaluate(expression);
    assert.equal(result.ok, true, expression);
    if (result.ok) closeTo(result.value, expected);
  }
});

test("fraction arithmetic, roots, percent, factorial and scientific notation work", () => {
  for (const [expression, expected] of [["3/4 + 1/4", 1], ["sqrt(81)", 9], ["cbrt(-27)", -3], ["25% * 80", 20], ["5!", 120], ["0!", 1], ["1.2e3 + 5e-1", 1200.5]]) {
    const result = evaluate(expression);
    assert.equal(result.ok, true, expression);
    if (result.ok) closeTo(result.value, expected);
  }
});

test("degree/radian trigonometry and inverse functions honor the selected angle mode", () => {
  const degree = evaluate("sin(30) + cos(60)", "DEG");
  const radian = evaluate("sin(pi/6) + cos(pi/3)", "RAD");
  const inverse = evaluate("asin(0.5)", "DEG");
  assert.equal(degree.ok, true);
  assert.equal(radian.ok, true);
  assert.equal(inverse.ok, true);
  if (degree.ok) closeTo(degree.value, 1);
  if (radian.ok) closeTo(radian.value, 1);
  if (inverse.ok) closeTo(inverse.value, 30);
});

test("constants, logarithms and exponential operations return independently known values", () => {
  const result = evaluate("ln(e) + log(100) + exp(0) + abs(-3) + 2π");
  assert.equal(result.ok, true);
  if (result.ok) closeTo(result.value, 1 + 2 + 1 + 3 + 2 * Math.PI);
});

test("permutations and combinations are bounded and return exact results when representable", () => {
  const permutation = evaluate("npr(10,4)");
  const combination = evaluate("ncr(10,4)");
  assert.equal(permutation.ok, true);
  assert.equal(permutation.value, 5040);
  assert.equal(permutation.exact?.numerator, "5040");
  assert.equal(combination.ok, true);
  assert.equal(combination.value, 210);
  assert.equal(combination.exact?.numerator, "210");
  for (const expression of ["npr(4,5)", "ncr(-1,0)", "npr(171,1)", "ncr(5,2.5)"]) {
    assert.equal(evaluate(expression).ok, false, expression);
  }
});

test("invalid syntax, domains, division by zero, factorial bounds and resource limits fail safely", () => {
  assert.equal(evaluate("1/0").code, "division-by-zero");
  assert.equal(evaluate("sqrt(-1)").code, "domain");
  assert.equal(evaluate("log(0)").code, "domain");
  assert.equal(evaluate("asin(2)").code, "domain");
  assert.equal(evaluate("tan(90)").code, "domain");
  assert.equal(evaluate("2+(").ok, false);
  assert.equal(evaluate("unknown(2)").ok, false);
  assert.equal(evaluate("5.5!").ok, false);
  assert.equal(evaluate("171!").code, "domain");
  assert.equal(evaluate("1".repeat(257)).code, "range");
  assert.equal(evaluate(" ").code, "empty");
});
