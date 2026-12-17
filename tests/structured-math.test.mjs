import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNaturalMathInput, runStructuredMath } from "../src/lib/product/structured-math.ts";
import { classifyCalculatorIntent } from "../src/lib/product/calculation-intent.ts";
import { getCalculatorMode, getSelectableCalculatorModes } from "../src/lib/product/calculator-modes.ts";

test("natural mathematical input normalizes superscripts, unicode operators, roots and powers", () => {
  assert.equal(normalizeNaturalMathInput("√(x² + 1) + √9"), "sqrt(x^2 + 1) + sqrt(9)");
  assert.equal(normalizeNaturalMathInput("2x ** 3 − 4x ÷ 2"), "2x ^ 3 - 4x / 2");
  assert.equal(normalizeNaturalMathInput("x² + y²"), "x^2 + y^2");
});

test("structured workbench dispatcher runs every authorized capability with verification", () => {
  const equation = runStructuredMath({ kind: "equation", equation: "x² − 5x + 6 = 0" });
  assert.equal(equation.ok, true);
  assert.equal(equation.kind, "equation");
  assert.equal(equation.title, "Quadratic equation");
  assert.equal(equation.resultText, "x = 3; x = 2");
  assert.equal(equation.verification.verified, true);
  assert.ok(equation.steps.length >= 4);

  const system = runStructuredMath({ kind: "system", equations: "2x + y = 5; x - y = 1" });
  assert.equal(system.ok, true);
  assert.equal(system.resultText, "x = 2, y = 1");
  assert.equal(system.verification.verified, true);

  const complex = runStructuredMath({ kind: "complex", expression: "2∠90", angleUnit: "DEG" });
  assert.equal(complex.ok, true);
  assert.equal(complex.resultText, "2i");
  assert.match(complex.secondaryText, /Polar:/);
  assert.equal(complex.verification.verified, true);

  const determinant = runStructuredMath({ kind: "matrix", operation: "determinant", left: "[2, 1; 1, 3]" });
  assert.equal(determinant.ok, true);
  assert.equal(determinant.resultText, "5");
  assert.equal(determinant.verification.verified, true);

  const inverse = runStructuredMath({ kind: "matrix", operation: "inverse", left: "[2, 1; 1, 3]" });
  assert.equal(inverse.ok, true);
  assert.equal(inverse.resultText, "[3/5, -1/5; -1/5, 2/5]");
  assert.equal(inverse.verification.verified, true);

  const scalar = runStructuredMath({ kind: "matrix", operation: "scalar", left: "[1, 2; 3, 4]", scalar: "1/2" });
  assert.equal(scalar.ok, true);
  assert.equal(scalar.resultText, "[1/2, 1; 3/2, 2]");

  const dot = runStructuredMath({ kind: "vector", operation: "dot", left: "(1, 2, 3)", right: "(4, 5, 6)" });
  assert.equal(dot.ok, true);
  assert.equal(dot.resultText, "32");
  assert.equal(dot.verification.verified, true);

  const cross = runStructuredMath({ kind: "vector", operation: "cross", left: "(1, 2, 3)", right: "(4, 5, 6)" });
  assert.equal(cross.ok, true);
  assert.equal(cross.resultText, "(-3, 6, -3)");
  assert.equal(cross.verification.verified, true);

  const norm = runStructuredMath({ kind: "vector", operation: "norm", left: "(3, 4)" });
  assert.equal(norm.ok, true);
  assert.equal(norm.resultText, "5");
  assert.equal(norm.representation, "exact-rational");

  const substitution = runStructuredMath({ kind: "substitution", expression: "2x^2 + y", assignments: "x = 3, y = 1/2" });
  assert.equal(substitution.ok, true);
  assert.equal(substitution.resultText, "37/2");
  assert.equal(substitution.verification.verified, true);

  const conversion = runStructuredMath({ kind: "conversion", value: "100", from: "degC", to: "degF" });
  assert.equal(conversion.ok, true);
  assert.equal(conversion.resultText, "212");
  assert.match(conversion.secondaryText, /Approximation: 212/);
  assert.equal(conversion.verification.verified, true);
});

test("structured workbench propagates explicit errors without inventing results", () => {
  const equation = runStructuredMath({ kind: "equation", equation: "x^3 = 8" });
  assert.equal(equation.ok, false);
  assert.equal(equation.kind, "equation");
  assert.equal(equation.code, "unsupported");

  const matrix = runStructuredMath({ kind: "matrix", operation: "inverse", left: "[1, 2; 2, 4]" });
  assert.equal(matrix.ok, false);
  assert.equal(matrix.code, "singular");

  const vector = runStructuredMath({ kind: "vector", operation: "cross", left: "(1, 2)", right: "(3, 4)" });
  assert.equal(vector.ok, false);
  assert.equal(vector.code, "dimension");

  const complex = runStructuredMath({ kind: "complex", expression: "1/0", angleUnit: "RAD" });
  assert.equal(complex.ok, false);
  assert.equal(complex.code, "division-by-zero");

  const conversion = runStructuredMath({ kind: "conversion", value: "1", from: "m", to: "kg" });
  assert.equal(conversion.ok, false);
  assert.equal(conversion.code, "dimension");
});

test("advanced math intents map to deterministic disclosed modes without changing selectable modes", () => {
  const cases = [
    ["solve the quadratic equation", "algebra"],
    ["simultaneous equations", "algebra"],
    ["complex arithmetic", "complex"],
    ["matrix inverse", "matrix"],
    ["cross product", "vector"],
    ["unit conversion", "conversions"],
    ["scientific constants", "conversions"],
  ];
  for (const [query, modeId] of cases) {
    const intent = classifyCalculatorIntent(query);
    assert.equal(intent?.recommendedMode.id, modeId, query);
    assert.equal(intent?.domain, "mathematics", query);
  }
  assert.equal(classifyCalculatorIntent("make a new forecast for me"), null);
  assert.equal(getCalculatorMode("algebra").status, "partially-available");
  assert.equal(getCalculatorMode("complex").status, "partially-available");
  assert.equal(getCalculatorMode("matrix").status, "partially-available");
  assert.equal(getCalculatorMode("vector").status, "partially-available");
  assert.equal(getCalculatorMode("conversions").status, "partially-available");
  assert.ok(getCalculatorMode("matrix").availableFeatures.length > 0);
  assert.equal(getCalculatorMode("calculus").status, "planned");
  assert.deepEqual(getSelectableCalculatorModes().map(({ id }) => id), ["standard"]);
});