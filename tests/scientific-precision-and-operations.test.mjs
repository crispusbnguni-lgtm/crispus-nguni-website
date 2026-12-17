import test from "node:test";
import assert from "node:assert/strict";
import { evaluateScientificExpression as evaluate } from "../src/lib/product/scientific-expression.ts";

function expectValue(result, expected, tolerance = 1e-12) {
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  if (result.ok) assert.ok(Math.abs(result.value - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${result.value} differs from ${expected}`);
}

test("exact integer, decimal and rational arithmetic reduces and normalizes signs", () => {
  for (const [expression, exact, approximate] of [
    ["1/3+1/6", "1/2", 0.5],
    ["2/4", "1/2", 0.5],
    ["-1/2+3/4", "1/4", 0.25],
    ["0.1+0.2", "3/10", 0.3],
    ["1.25e-1+3/8", "1/2", 0.5],
    ["5!", "120/1", 120],
    ["sqrt(4)", "2/1", 2],
    ["cbrt(-27)", "-3/1", -3],
    ["abs(-2/3)", "2/3", 2 / 3],
  ]) {
    const result = evaluate(expression);
    expectValue(result, approximate);
    if (result.ok) { assert.equal(result.precision, "exact-rational"); assert.equal(`${result.exact.numerator}/${result.exact.denominator}`, exact); }
  }
});

test("exact arithmetic keeps stored rational variables exact within the current session contract", () => {
  const storedHalf = { value: 0.5, exact: { kind: "exact-rational", numerator: "1", denominator: "2" } };
  const result = evaluate("A + 1/3", "DEG", { variables: { A: storedHalf } });
  expectValue(result, 5 / 6);
  if (result.ok) assert.equal(`${result.exact.numerator}/${result.exact.denominator}`, "5/6");
  assert.match(evaluate("B+1").ok ? "" : evaluate("B+1").message, /no stored value/i);
});

test("exact rational limits fall back to a disclosed floating-point result when representable", () => {
  const result = evaluate("170!");
  expectValue(result, 7.257415615307994e306, 1e-12);
  if (result.ok) assert.equal(result.precision, "floating-point");
});

test("numeric results expose exact, approximate and floating representation tags without claiming decimals", () => {
  const integer = evaluate("2+2");
  const fraction = evaluate("1/3");
  const transcendental = evaluate("sqrt(2)");
  const variableFloat = evaluate("sin(30)");
  if (integer.ok) assert.deepEqual(integer.representation, { kind: "exact-integer", value: "4" });
  if (fraction.ok) assert.deepEqual(fraction.representation, { kind: "exact-rational", numerator: "1", denominator: "3" });
  if (transcendental.ok) assert.equal(transcendental.representation.kind, "numerical-approximation");
  if (variableFloat.ok) assert.equal(variableFloat.representation.kind, "numerical-approximation");
  assert.equal(integer.ok && integer.representation.kind === "arbitrary-precision-decimal", false);
});

test("gradian angles, arbitrary-base logs, nth roots, inverse hyperbolics and DMS are bounded", () => {
  expectValue(evaluate("sin(100)", "GRAD"), 1, 1e-12);
  expectValue(evaluate("logbase(81,3)"), 4, 1e-12);
  expectValue(evaluate("nroot(-27,3)"), -3, 1e-12);
  expectValue(evaluate("asinh(0)"), 0);
  expectValue(evaluate("acosh(1)"), 0);
  expectValue(evaluate("atanh(0)"), 0);
  expectValue(evaluate("dms(-30,15,30)"), -(30 + 15 / 60 + 30 / 3600), 1e-12);
  assert.equal(evaluate("logbase(2,1)").ok, false);
  assert.equal(evaluate("nroot(-16,2)").ok, false);
  assert.equal(evaluate("dms(10,60,0)").ok, false);
  assert.equal(evaluate("acosh(0)").ok, false);
  assert.equal(evaluate("atanh(1)").ok, false);
});

test("random functions use an injectable bounded source and return controlled validation errors", () => {
  expectValue(evaluate("rand()", "DEG", { random: () => 0.25 }), 0.25);
  expectValue(evaluate("randint(2,5)", "DEG", { random: () => 0.999999 }), 5);
  assert.equal(evaluate("randint(6,5)", "DEG", { random: () => 0.5 }).ok, false);
  assert.equal(evaluate("rand()", "DEG", { random: () => 1 }).ok, false);
});

test("expression nesting and malicious or unsupported syntax are rejected", () => {
  assert.equal(evaluate("1+" + "(".repeat(65) + "1" + ")".repeat(65)).code, "range");
  for (const expression of ["globalThis.process", "constructor(1)", "import(1)", "1;alert(1)", "window.location"]) assert.equal(evaluate(expression).ok, false, expression);
});
