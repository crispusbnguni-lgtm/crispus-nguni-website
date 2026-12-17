import test from "node:test";
import assert from "node:assert/strict";
import { solveEquationInput, solveSimultaneousInput, substituteVariables, normalizeStructuredMathText } from "../src/lib/product/equation-solver.ts";

test("linear equations solve exactly and verify by independent substitution", () => {
  const simple = solveEquationInput("2x + 3 = 7");
  assert.equal(simple.ok, true);
  assert.equal(simple.kind, "linear");
  assert.equal(simple.resultText, "x = 2");
  assert.equal(simple.representation, "exact-rational");
  assert.equal(simple.verification.verified, true);
  assert.ok(simple.steps.length >= 3);

  const expanded = solveEquationInput("3(x - 1) + 2 = x + 7");
  assert.equal(expanded.ok, true);
  assert.equal(expanded.resultText, "x = 4");

  const fraction = solveEquationInput("x/2 + 1/3 = 1");
  assert.equal(fraction.ok, true);
  assert.equal(fraction.resultText, "x = 4/3");
  assert.equal(fraction.roots[0].exact.numerator, "4");
  assert.equal(fraction.roots[0].exact.denominator, "3");

  const namedVariable = solveEquationInput("2y − 4 = 0");
  assert.equal(namedVariable.ok, true);
  assert.equal(namedVariable.variable, "y");
  assert.equal(namedVariable.resultText, "y = 2");

  const identity = solveEquationInput("2x + 1 = 2x + 1");
  assert.equal(identity.ok, true);
  assert.equal(identity.kind, "identity");
  assert.equal(identity.representation, "identity");

  const contradiction = solveEquationInput("x + 1 = x + 2");
  assert.equal(contradiction.ok, true);
  assert.equal(contradiction.kind, "no-solution");
  assert.equal(contradiction.representation, "no-solution");
});

test("quadratic equations handle rational, surd, repeated and complex roots with verification", () => {
  const rational = solveEquationInput("x^2 - 5x + 6 = 0");
  assert.equal(rational.ok, true);
  assert.equal(rational.kind, "quadratic");
  assert.equal(rational.representation, "exact-rational");
  assert.equal(rational.resultText, "x = 3; x = 2");
  assert.equal(rational.verification.verified, true);

  const superscript = solveEquationInput("x² − 5x + 6 = 0");
  assert.equal(superscript.ok, true);
  assert.equal(superscript.resultText, "x = 3; x = 2");

  const surd = solveEquationInput("x^2 - 2 = 0");
  assert.equal(surd.ok, true);
  assert.equal(surd.representation, "numerical-approximation");
  assert.equal(surd.resultText, "√2; −√2");
  assert.equal(surd.verification.verified, true);
  assert.ok(Math.abs(surd.roots[0].approximate - Math.SQRT2) < 1e-12);
  assert.ok(Math.abs(surd.roots[1].approximate + Math.SQRT2) < 1e-12);

  const repeated = solveEquationInput("x^2 - 2x + 1 = 0");
  assert.equal(repeated.ok, true);
  assert.equal(repeated.roots.length, 1);
  assert.match(repeated.resultText, /repeated root/);
  assert.equal(repeated.verification.verified, true);

  const negativeLeading = solveEquationInput("-x^2 + 1 = 0");
  assert.equal(negativeLeading.ok, true);
  assert.equal(negativeLeading.representation, "exact-rational");
  assert.equal(negativeLeading.resultText, "x = 1; x = -1");

  const exactComplex = solveEquationInput("x^2 + 1 = 0");
  assert.equal(exactComplex.ok, true);
  assert.equal(exactComplex.representation, "exact-rational-complex");
  assert.equal(exactComplex.resultText, "x = i; x = −i");
  assert.equal(exactComplex.verification.verified, true);

  const approximateComplex = solveEquationInput("x^2 + x + 1 = 0");
  assert.equal(approximateComplex.ok, true);
  assert.equal(approximateComplex.representation, "numerical-approximation-complex");
  assert.equal(approximateComplex.verification.verified, true);
  assert.equal(approximateComplex.roots.length, 2);
  assert.ok(approximateComplex.roots[0].form.includes("0.866025403784i"));
});

test("simultaneous linear systems solve exactly, detect dependent and inconsistent systems, and verify", () => {
  const twoByTwo = solveSimultaneousInput("2x + y = 5; x - y = 1");
  assert.equal(twoByTwo.ok, true);
  assert.equal(twoByTwo.kind, "simultaneous");
  assert.equal(twoByTwo.resultText, "x = 2, y = 1");
  assert.equal(twoByTwo.representation, "exact-rational");
  assert.equal(twoByTwo.verification.verified, true);

  const fractions = solveSimultaneousInput("x/2 + y = 3\nx - y = 0");
  assert.equal(fractions.ok, true);
  assert.equal(fractions.resultText, "x = 2, y = 2");

  const threeByThree = solveSimultaneousInput("x + y + z = 6; 2x - y + z = 3; x + 2y - z = 2");
  assert.equal(threeByThree.ok, true);
  assert.equal(threeByThree.resultText, "x = 1, y = 2, z = 3");
  assert.equal(threeByThree.verification.verified, true);

  const dependent = solveSimultaneousInput("x + y = 2; 2x + 2y = 4");
  assert.equal(dependent.ok, true);
  assert.equal(dependent.representation, "infinite");
  assert.match(dependent.resultText, /Infinitely many solutions/);

  const inconsistent = solveSimultaneousInput("x + y = 2; 2x + 2y = 5");
  assert.equal(inconsistent.ok, true);
  assert.equal(inconsistent.representation, "no-solution");
  assert.match(inconsistent.resultText, /No solution/);
});

test("variable substitution preserves exact rationals and discloses numerical approximations", () => {
  const exact = substituteVariables("2x^2 + y", "x = 3, y = 1/2");
  assert.equal(exact.ok, true);
  assert.equal(exact.resultText, "37/2");
  assert.equal(exact.substitutedExpression, "2(3)^2 + (1/2)");
  assert.equal(exact.representation, "exact-rational");
  assert.equal(exact.verification.verified, true);

  const approx = substituteVariables("sin(x)", { x: 30 });
  assert.equal(approx.ok, true);
  assert.equal(approx.representation, "numerical-approximation");
  assert.ok(Math.abs(approx.value - 0.5) < 1e-12);
  assert.equal(approx.verification.verified, true);

  const error = substituteVariables("2x", "x = ");
  assert.equal(error.ok, false);
  assert.equal(error.code, "syntax");
});

test("equation inputs reject unsupported forms explicitly and normalize textbook text", () => {
  assert.equal(normalizeStructuredMathText("x² − 2x⁻¹ = 4"), "x^2 - 2x^-1 = 4");
  assert.equal(solveEquationInput("").code, "empty");
  assert.equal(solveEquationInput("2x + 3").code, "syntax");
  assert.equal(solveEquationInput("x + 1 = x = 2").code, "syntax");
  assert.equal(solveEquationInput("1/x = 2").code, "unsupported");
  assert.equal(solveEquationInput("x^3 - 1 = 0").code, "unsupported");
  assert.equal(solveEquationInput("sin(x) = 0").code, "unsupported");
  assert.equal(solveEquationInput("x + y = 2").code, "unsupported");
  assert.equal(solveEquationInput("x^2 - 2 = 0", { variable: "z" }).code, "unsupported");
  assert.equal(solveSimultaneousInput("x + y = 2").code, "unsupported");
  assert.equal(solveSimultaneousInput("x + y = 2; x + y = 3").resultText, "No solution — the equations are inconsistent.");
  assert.equal(solveSimultaneousInput("x + y = 2; x - y = 1; x + 2y = 3").code, "unsupported");
  assert.equal(solveSimultaneousInput("x^2 + y = 2; x - y = 1").code, "unsupported");
});
