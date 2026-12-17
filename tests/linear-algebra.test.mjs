import test from "node:test";
import assert from "node:assert/strict";
import {
  parseExactMatrix,
  parseExactVector,
  formatExactMatrix,
  matrixAdd,
  matrixSubtract,
  matrixScalarMultiply,
  matrixMultiply,
  matrixTranspose,
  matrixTrace,
  matrixDeterminant,
  matrixInverse,
  vectorAdd,
  vectorSubtract,
  vectorScalarMultiply,
  vectorDot,
  vectorCross,
  vectorNorm,
} from "../src/lib/product/linear-algebra.ts";

test("exact matrix parsing accepts documented row formats and validates dimensions and bounds", () => {
  const bracket = parseExactMatrix("[1, 2; 3, 4]");
  assert.equal(bracket.ok, true);
  assert.equal(formatExactMatrix(bracket.matrix), "[1, 2; 3, 4]");
  const nested = parseExactMatrix("[[1/2, -2], [3, 4.5]]");
  assert.equal(nested.ok, true);
  assert.equal(formatExactMatrix(nested.matrix), "[1/2, -2; 3, 9/2]");
  const newline = parseExactMatrix("1 2\n3 4");
  assert.equal(newline.ok, true);
  assert.equal(formatExactMatrix(newline.matrix), "[1, 2; 3, 4]");
  const mismatched = parseExactMatrix("[1, 2; 3]");
  assert.equal(mismatched.ok, false);
  assert.equal(mismatched.code, "dimension");
  const tooLarge = parseExactMatrix(Array.from({ length: 7 }, () => Array.from({ length: 7 }, () => "1").join(",")).join(";"));
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.code, "range");
  const badEntry = parseExactMatrix("[1, x; 3, 4]");
  assert.equal(badEntry.ok, false);
  assert.equal(badEntry.code, "syntax");
  const vectorAsMatrix = parseExactMatrix("(1, 2, 3)");
  assert.equal(vectorAsMatrix.ok, false);
});

test("matrix operations return exact rationals and verified determinant and inverse", () => {
  const matrix = parseExactMatrix("[2, 1; 1, 3]").matrix;
  const determinant = matrixDeterminant(matrix);
  assert.equal(determinant.ok, true);
  assert.equal(determinant.text, "5");
  assert.equal(determinant.representation, "exact-rational");
  assert.equal(determinant.verification.verified, true);

  const inverse = matrixInverse(matrix);
  assert.equal(inverse.ok, true);
  assert.equal(inverse.text, "[3/5, -1/5; -1/5, 2/5]");
  assert.equal(inverse.verification.verified, true);
  const identity = matrixMultiply(matrix, inverse.value);
  assert.equal(identity.ok, true);
  assert.equal(formatExactMatrix(identity.value), "[1, 0; 0, 1]");

  const threeByThree = parseExactMatrix("[6, 1, 1; 4, -2, 5; 2, 8, 7]").matrix;
  const det3 = matrixDeterminant(threeByThree);
  assert.equal(det3.ok, true);
  assert.equal(det3.text, "-306");
  assert.equal(det3.verification.verified, true);

  const singular = parseExactMatrix("[1, 2; 2, 4]").matrix;
  const singularDet = matrixDeterminant(singular);
  assert.equal(singularDet.ok, true);
  assert.equal(singularDet.text, "0");
  const singularInverse = matrixInverse(singular);
  assert.equal(singularInverse.ok, false);
  assert.equal(singularInverse.code, "singular");

  const transposed = matrixTranspose(matrix);
  assert.equal(transposed.ok, true);
  assert.equal(transposed.text, "[2, 1; 1, 3]");
  const trace = matrixTrace(matrix);
  assert.equal(trace.ok, true);
  assert.equal(trace.text, "5");

  const other = parseExactMatrix("[1, 0; 0, 1]").matrix;
  assert.equal(matrixAdd(matrix, other).text, "[3, 1; 1, 4]");
  assert.equal(matrixSubtract(matrix, other).text, "[1, 1; 1, 2]");
  assert.equal(matrixScalarMultiply(matrix, { kind: "exact-rational", numerator: "1", denominator: "2" }).text, "[1, 1/2; 1/2, 3/2]");
  assert.equal(matrixMultiply(matrix, other).text, "[2, 1; 1, 3]");
});

test("matrix operations reject incompatible dimensions without fabricating results", () => {
  const left = parseExactMatrix("[1, 2, 3; 4, 5, 6]").matrix;
  const right = parseExactMatrix("[1, 2; 3, 4]").matrix;
  const product = matrixMultiply(left, right);
  assert.equal(product.ok, false);
  assert.equal(product.code, "dimension");
  const sum = matrixAdd(left, right);
  assert.equal(sum.ok, false);
  assert.equal(sum.code, "dimension");
  const trace = matrixTrace(left);
  assert.equal(trace.ok, false);
  assert.equal(trace.code, "dimension");
});

test("exact vector arithmetic supports dot, 3D cross, norm and discloses approximations", () => {
  const a = parseExactVector("<1, 2, 3>");
  const b = parseExactVector("(4, 5, 6)");
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(vectorAdd(a.vector, b.vector).text, "(5, 7, 9)");
  assert.equal(vectorSubtract(a.vector, b.vector).text, "(-3, -3, -3)");
  assert.equal(vectorScalarMultiply(a.vector, { kind: "exact-rational", numerator: "2", denominator: "1" }).text, "(2, 4, 6)");
  const dot = vectorDot(a.vector, b.vector);
  assert.equal(dot.ok, true);
  assert.equal(dot.text, "32");
  assert.equal(dot.verification.verified, true);
  const cross = vectorCross(a.vector, b.vector);
  assert.equal(cross.ok, true);
  assert.equal(cross.text, "(-3, 6, -3)");
  assert.equal(cross.verification.verified, true);
  const normExact = vectorNorm([{ numerator: "3", denominator: "1" }, { numerator: "4", denominator: "1" }]);
  assert.equal(normExact.ok, true);
  assert.equal(normExact.text, "5");
  assert.equal(normExact.representation, "exact-rational");
  const normApprox = vectorNorm([{ numerator: "1", denominator: "1" }, { numerator: "1", denominator: "1" }]);
  assert.equal(normApprox.ok, true);
  assert.equal(normApprox.representation, "numerical-approximation");
  assert.ok(Math.abs(normApprox.value - Math.SQRT2) < 1e-12);

  const cross2d = vectorCross(a.vector, [{ numerator: "1", denominator: "1" }, { numerator: "2", denominator: "1" }]);
  assert.equal(cross2d.ok, false);
  assert.equal(cross2d.code, "dimension");
  const dotMismatch = vectorDot(a.vector, [{ numerator: "1", denominator: "1" }]);
  assert.equal(dotMismatch.ok, false);
  assert.equal(dotMismatch.code, "dimension");
  const badLength = parseExactVector("(1,2,3,4,5,6,7,8,9)");
  assert.equal(badLength.ok, false);
  assert.equal(badLength.code, "range");
});
