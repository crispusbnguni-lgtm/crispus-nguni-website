import test from "node:test";
import assert from "node:assert/strict";
import { CALCULATOR_CONTROL_KEYS, CALCULATOR_KEYPAD, calculatorKeyAccessibleName, consumeKeyLayer, resolveCalculatorKey, transitionKeyLayer } from "../src/lib/product/calculator-keypad.ts";
import { evaluateScientificExpression } from "../src/lib/product/scientific-expression.ts";

const byId = (id) => CALCULATOR_KEYPAD.find((key) => key.id === id);
const controlById = (id) => CALCULATOR_CONTROL_KEYS.find((key) => key.id === id);

test("keypad definitions have stable unique identities and every visible secondary maps to an operation", () => {
  const all = [...CALCULATOR_KEYPAD, ...CALCULATOR_CONTROL_KEYS];
  assert.equal(new Set(all.map((key) => key.id)).size, all.length);
  for (const key of all) {
    assert.ok(key.primary, `primary operation missing for ${key.id}`);
    for (const secondary of [key.shift, key.alpha]) {
      if (!secondary) continue;
      assert.ok(secondary.label.trim(), `secondary label missing for ${key.id}`);
      assert.ok(secondary.operation, `secondary operation missing for ${key.id}/${secondary.label}`);
      if (secondary.operation.kind === "unavailable") assert.ok(secondary.operation.reason.trim());
    }
    if (key.modeLabel) {
      assert.ok(key.modeOperation, `mode-specific function missing status for ${key.id}`);
      if (key.modeOperation.kind === "unavailable") {
        assert.ok(key.modeOperation.reason.trim(), `unavailable mode operation needs a reason for ${key.id}`);
        assert.match(calculatorKeyAccessibleName(key, "base"), /Mode .*unavailable/);
      } else {
        assert.doesNotMatch(calculatorKeyAccessibleName(key, "base"), /Mode .*unavailable/, `${key.id} mode operation is functional and must not be marked unavailable`);
      }
    }
  }
});

test("SHIFT and ALPHA resolve to distinct one-shot actions and can be canceled", () => {
  const sin = byId("sin");
  assert.equal(resolveCalculatorKey(sin, "base").operation.expression, "sin()");
  assert.equal(resolveCalculatorKey(sin, "shift").operation.expression, "asin()");
  assert.equal(resolveCalculatorKey(sin, "alpha").operation.expression, "D");
  assert.equal(resolveCalculatorKey(byId("negative"), "alpha").operation.expression, "A");
  assert.equal(resolveCalculatorKey(byId("exponent"), "shift").operation.expression, "π");
  assert.equal(resolveCalculatorKey(byId("exponent"), "alpha").operation.expression, "e");
  assert.equal(resolveCalculatorKey(controlById("cursor-left"), "shift").operation.expression, "dms(,,)");
  assert.equal(resolveCalculatorKey(controlById("cursor-left"), "alpha").operation.expression, "B");
  assert.equal(transitionKeyLayer("base", "shift"), "shift");
  assert.equal(transitionKeyLayer("shift", "shift"), "base");
  assert.equal(transitionKeyLayer("shift", "alpha"), "alpha");
  assert.equal(consumeKeyLayer(), "base");
  assert.match(calculatorKeyAccessibleName(sin, "shift"), /SHIFT sin⁻¹/);
  assert.match(calculatorKeyAccessibleName(byId("calc"), "shift"), /SHIFT SOLVE/);
  assert.equal(byId("calc").shift.operation.kind, "open-workbench");
  assert.equal(byId("calc").shift.operation.panel, "solve");
  assert.match(calculatorKeyAccessibleName(byId("integral"), "base"), /unavailable/);
});

test("available colored labels insert/evaluate real math; unsupported labels have no fake result", () => {
  const fixtures = [
    [byId("sin").shift.operation.expression.replace("()", "(0.5)"), {}, 30],
    [byId("common-log").shift.operation.expression.replace("()", "3"), {}, 1000],
    [`5${byId("reciprocal").shift.operation.expression}`, {}, 120],
    [byId("power").shift.operation.expression.replace("nroot(,)", "nroot(27,3)"), {}, 3],
    [byId("fraction").primary.expression.replace("()/()", "1/2"), {}, 0.5],
    [resolveCalculatorKey(CALCULATOR_CONTROL_KEYS.find((key) => key.id === "cursor-left"), "shift").operation.expression.replace("dms(,,)", "dms(12,30,0)"), {}, 12.5],
    [byId("decimal").shift.operation.expression, { random: () => 0.25 }, 0.25],
    [byId("decimal").alpha.operation.expression.replace("randint(,)", "randint(1,6)"), { random: () => 0.5 }, 4],
    [byId("multiply").shift.operation.expression.replace("npr(,)", "npr(10,4)"), {}, 5040],
    [byId("divide").shift.operation.expression.replace("ncr(,)", "ncr(10,4)"), {}, 210],
    [byId("eng").primaryLabel, {}, null],
  ];
  for (const [expression, options, expected] of fixtures) {
    if (expected === null) continue;
    const result = evaluateScientificExpression(expression, "DEG", options);
    assert.equal(result.ok, true, expression);
    assert.ok(Math.abs(result.value - expected) < 1e-12, `${expression}: ${result.value}`);
  }
  assert.equal(byId("calc").shift.operation.kind, "open-workbench");
  assert.equal(byId("integral").primary.kind, "unavailable");
  assert.equal(byId("power").modeOperation.kind, "unavailable");
  assert.equal(byId("s-d").primary.kind, "toggle-exact");
  assert.equal(byId("s-d").shift.operation.kind, "toggle-fraction-format");
  assert.equal(byId("fraction").shift.operation.kind, "toggle-fraction-format");
  assert.equal(byId("eng").primary.kind, "engineering-step");
  assert.equal(byId("eng").shift.operation.kind, "engineering-step");
});

test("Round 02 keypad labels resolve to functional workbench, complex, angle, rounding and session operations", () => {
  assert.deepEqual(byId("negative").shift.operation, { kind: "insert", expression: "∠" });
  assert.deepEqual(byId("eng").alpha.operation, { kind: "insert", expression: "i" });
  assert.deepEqual(byId("calc").alpha.operation, { kind: "insert", expression: "=" });
  assert.deepEqual(byId("seven").shift.operation, { kind: "open-workbench", panel: "constants" });
  assert.deepEqual(byId("eight").shift.operation, { kind: "open-workbench", panel: "conversions" });
  assert.equal(byId("nine").shift.operation.kind, "clear-session");
  assert.equal(byId("zero").shift.operation.kind, "round-answer");
  assert.equal(byId("ans").shift.operation.kind, "angle-convert");
  assert.equal(byId("add").shift.operation.panel, "complex");
  assert.equal(byId("add").shift.operation.seedFromExpression, true);
  assert.equal(byId("subtract").shift.operation.panel, "complex");
  assert.equal(byId("four").modeOperation.panel, "matrix");
  assert.equal(byId("five").modeOperation.panel, "vector");
  assert.equal(byId("two").modeOperation.panel, "complex");
  for (const id of ["square", "power", "common-log", "natural-log"]) assert.equal(byId(id).modeOperation.kind, "unavailable");
  for (const id of ["integral", "log-base", "ac", "delete", "one", "three"]) {
    const key = byId(id);
    const operations = [key.primary, key.shift?.operation, key.alpha?.operation, key.modeOperation].filter(Boolean);
    for (const operation of operations) {
      if (operation.kind === "unavailable") assert.ok(operation.reason.trim(), `${id} unavailable operation must explain why`);
    }
  }
});

test("uppercase ALPHA E is a variable while lowercase e remains Euler's constant", () => {
  const eVariable = evaluateScientificExpression("E+1", "DEG", { variables: { E: { value: 2, exact: null } } });
  const constant = evaluateScientificExpression("e", "DEG", { variables: { E: { value: 2, exact: null } } });
  assert.equal(eVariable.ok, true);
  assert.equal(eVariable.value, 3);
  assert.equal(constant.ok, true);
  assert.ok(Math.abs(constant.value - Math.E) < 1e-14);
});
