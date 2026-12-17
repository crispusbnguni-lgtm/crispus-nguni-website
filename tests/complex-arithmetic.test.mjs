import test from "node:test";
import assert from "node:assert/strict";
import { evaluateComplexExpression, formatComplex, complexFromNumbers, complexToPolar, complexFromPolar } from "../src/lib/product/complex-arithmetic.ts";

test("complex arithmetic preserves exact rational real and imaginary components", () => {
  const product = evaluateComplexExpression("(2+3i)(1−i)");
  assert.equal(product.ok, true);
  assert.equal(product.valueText, "5 + i");
  assert.equal(product.representation, "exact-rational-complex");
  assert.equal(product.value.exactRe.numerator, "5");
  assert.equal(product.value.exactIm.numerator, "1");

  const quotient = evaluateComplexExpression("(1+i)/(2-i)");
  assert.equal(quotient.ok, true);
  assert.equal(quotient.valueText, "1/5 + 3/5i");
  assert.equal(quotient.representation, "exact-rational-complex");
  assert.equal(quotient.value.exactRe.denominator, "5");
  assert.equal(quotient.value.exactIm.denominator, "5");

  const nested = evaluateComplexExpression("sqrt(-4) + conj(2-3i)");
  assert.equal(nested.ok, true);
  assert.equal(nested.valueText, "2 + 5i");
});

test("complex polar notation, functions and exact quadrant handling work in DEG and GRAD", () => {
  const quarterTurn = evaluateComplexExpression("2∠90", "DEG");
  assert.equal(quarterTurn.ok, true);
  assert.equal(quarterTurn.valueText, "2i");
  assert.equal(quarterTurn.representation, "exact-rational-complex");

  const gradTurn = evaluateComplexExpression("3∠-100", "GRAD");
  assert.equal(gradTurn.ok, true);
  assert.equal(gradTurn.valueText, "−3i");

  const magnitude = evaluateComplexExpression("abs(3+4i)");
  assert.equal(magnitude.ok, true);
  assert.equal(magnitude.valueText, "5");
  assert.equal(magnitude.representation, "exact-rational-complex");

  const conjugate = evaluateComplexExpression("conj(2-3i)");
  assert.equal(conjugate.ok, true);
  assert.equal(conjugate.valueText, "2 + 3i");

  const parts = evaluateComplexExpression("re(1/2 - 3/4 i)");
  assert.equal(parts.ok, true);
  assert.equal(parts.valueText, "1/2");

  const imaginary = evaluateComplexExpression("im(1/2 - 3/4 i)");
  assert.equal(imaginary.ok, true);
  assert.equal(imaginary.valueText, "-3/4");

  const angle = evaluateComplexExpression("arg(i)", "DEG");
  assert.equal(angle.ok, true);
  assert.ok(Math.abs(angle.value.re - 90) < 1e-12);
});

test("complex evaluator reports domain, division-by-zero, range and syntax failures explicitly", () => {
  assert.equal(evaluateComplexExpression("").code, "empty");
  const division = evaluateComplexExpression("1/0");
  assert.equal(division.ok, false);
  assert.equal(division.code, "division-by-zero");
  const unknown = evaluateComplexExpression("x + 1");
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, "domain");
  const unbalanced = evaluateComplexExpression("(1 + 2i");
  assert.equal(unbalanced.ok, false);
  assert.equal(unbalanced.code, "syntax");
  const tooLong = evaluateComplexExpression("1+".repeat(130) + "1");
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.code, "range");
  const negativePowerZero = evaluateComplexExpression("0^-1");
  assert.equal(negativePowerZero.ok, false);
  assert.equal(negativePowerZero.code, "domain");
});

test("polar conversion does not fabricate exactness for trigonometric angles", () => {
  const value = complexFromPolar(complexFromNumbers(1, 0), complexFromNumbers(45, 0), "DEG");
  assert.equal(value.exactRe, null);
  const polar = complexToPolar(complexFromNumbers(0, 1), "DEG");
  assert.ok(Math.abs(polar.magnitude - 1) < 1e-12);
  assert.ok(Math.abs(polar.angle - 90) < 1e-12);
  assert.equal(formatComplex(complexFromNumbers(1, -1)), "1 − i");
});
