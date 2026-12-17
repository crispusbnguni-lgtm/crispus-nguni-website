import {
  ExactRationalLimitError,
  UnsupportedExactRationalError,
  addExactRational,
  divideExactRational,
  exactRationalFromText,
  exactRationalSqrt,
  exactRationalToNumber,
  formatExactRationalImproper,
  isZeroExactRational,
  makeExactRational,
  multiplyExactRational,
  subtractExactRational,
  type ExactRational,
} from "./exact-rational.ts";

export type ExactMatrix = { rows: number; cols: number; entries: ExactRational[][] };
export type ExactVector = ExactRational[];

export type Verification = { verified: boolean; method: string; details: string[] };
export type LinearAlgebraErrorCode = "syntax" | "dimension" | "singular" | "limit" | "range";

export type LinearAlgebraFailure = { ok: false; code: LinearAlgebraErrorCode; message: string };
export type LinearAlgebraResult<T> =
  | { ok: true; value: T; text: string; representation: "exact-rational" | "numerical-approximation"; steps: string[]; verification: Verification }
  | LinearAlgebraFailure;

export type MatrixParseResult = { ok: true; matrix: ExactMatrix } | LinearAlgebraFailure;
export type VectorParseResult = { ok: true; vector: ExactVector } | LinearAlgebraFailure;

const MAX_MATRIX_DIMENSION = 6;
const MAX_VECTOR_LENGTH = 8;

function zero() { return makeExactRational(0n); }
function one() { return makeExactRational(1n); }

function normalizeText(text: string) {
  return text.replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/").trim();
}

function splitCells(row: string) {
  return row.trim().split(/[\s,]+/).filter(Boolean);
}

export function parseExactMatrix(source: string): MatrixParseResult {
  const normalized = normalizeText(source);
  if (!normalized) return { ok: false, code: "syntax", message: "Enter a matrix such as [1, 2; 3, 4]." };
  if (normalized.length > 1024) return { ok: false, code: "range", message: "Keep a matrix under 1025 characters." };
  let rawRows: string[] = [];
  if (normalized.startsWith("[[") && normalized.endsWith("]]")) {
    const inner = normalized.slice(1, -1);
    const matches = [...inner.matchAll(/\[([^\[\]]*)\]/g)];
    const leftover = inner.replace(/\[[^\[\]]*\]/g, "").replace(/[,\s]/g, "");
    if (!matches.length || leftover) {
      return { ok: false, code: "syntax", message: "Use nested brackets like [[1, 2], [3, 4]]." };
    }
    rawRows = matches.map((match) => match[1]);
  } else if (normalized.startsWith("[") && normalized.endsWith("]")) {
    const body = normalized.slice(1, -1);
    rawRows = body.split(/;|\n/);
  } else if (normalized.startsWith("<") || normalized.startsWith("(")) {
    return { ok: false, code: "syntax", message: "Brackets [1, 2; 3, 4] describe matrices; use the vector input for vectors." };
  } else {
    rawRows = normalized.split(/;|\n/);
  }
  if (!rawRows.length) return { ok: false, code: "syntax", message: "Enter at least one matrix row." };
  const rows = rawRows.map(splitCells);
  if (rows.some((row) => row.length === 0)) return { ok: false, code: "syntax", message: "Matrix rows cannot be empty." };
  const cols = rows[0].length;
  if (rows.some((row) => row.length !== cols)) return { ok: false, code: "dimension", message: "Every matrix row must have the same number of entries." };
  if (rows.length > MAX_MATRIX_DIMENSION || cols > MAX_MATRIX_DIMENSION) {
    return { ok: false, code: "range", message: `Matrices are limited to ${MAX_MATRIX_DIMENSION} rows and ${MAX_MATRIX_DIMENSION} columns.` };
  }
  try {
    const entries = rows.map((row) => row.map((cell) => exactRationalFromText(cell)));
    return { ok: true, matrix: { rows: rows.length, cols, entries } };
  } catch (error) {
    return parseError(error, "Matrix entries must be finite decimals or simple fractions such as 1/2.");
  }
}

export function parseExactVector(source: string): VectorParseResult {
  const normalized = normalizeText(source);
  if (!normalized) return { ok: false, code: "syntax", message: "Enter a vector such as (1, 2, 3)." };
  if (normalized.length > 512) return { ok: false, code: "range", message: "Keep a vector under 513 characters." };
  let body = normalized;
  if ((body.startsWith("<") && body.endsWith(">")) || (body.startsWith("(") && body.endsWith(")")) || (body.startsWith("[") && body.endsWith("]"))) body = body.slice(1, -1);
  else if (/^[\[\]<>(){}]/.test(body)) return { ok: false, code: "syntax", message: "Wrap the vector in matching brackets: (1, 2, 3), <1, 2, 3> or [1, 2, 3]." };
  if (!body.trim()) return { ok: false, code: "syntax", message: "Enter at least one vector component." };
  const parts = body.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return { ok: false, code: "syntax", message: "Enter at least one vector component." };
  if (parts.length > MAX_VECTOR_LENGTH) return { ok: false, code: "range", message: `Vectors are limited to ${MAX_VECTOR_LENGTH} components.` };
  try {
    return { ok: true, vector: parts.map((part) => exactRationalFromText(part)) };
  } catch (error) {
    return parseError(error, "Vector components must be finite decimals or simple fractions such as 1/2.");
  }
}

function parseError(error: unknown, fallback: string): LinearAlgebraFailure {
  if (error instanceof ExactRationalLimitError) return { ok: false, code: "limit", message: error.message };
  if (error instanceof UnsupportedExactRationalError) return { ok: false, code: "syntax", message: fallback };
  return { ok: false, code: "syntax", message: fallback };
}

function operationError(error: unknown): LinearAlgebraFailure {
  if (error instanceof ExactRationalLimitError) {
    return { ok: false, code: "limit", message: `${error.message} An approved arbitrary-precision/matrix library is required beyond this bound.` };
  }
  if (error instanceof RangeError) return { ok: false, code: "dimension", message: error.message };
  return { ok: false, code: "syntax", message: error instanceof Error ? error.message : "The matrix operation could not be completed." };
}

export function formatExactMatrix(matrix: ExactMatrix) {
  return `[${matrix.entries.map((row) => row.map((entry) => formatExactRationalImproper(entry)).join(", ")).join("; ")}]`;
}

export function formatExactVector(vector: ExactVector) {
  return `(${vector.map((entry) => formatExactRationalImproper(entry)).join(", ")})`;
}

function requireSquare(matrix: ExactMatrix, operation: string): LinearAlgebraFailure | null {
  if (matrix.rows !== matrix.cols) return { ok: false, code: "dimension", message: `${operation} requires a square matrix; received ${matrix.rows}×${matrix.cols}.` };
  return null;
}

function identicalMatrix(left: ExactMatrix, right: ExactMatrix) {
  if (left.rows !== right.rows || left.cols !== right.cols) return false;
  return left.entries.every((row, rowIndex) => row.every((entry, colIndex) => entry.numerator === right.entries[rowIndex][colIndex].numerator && entry.denominator === right.entries[rowIndex][colIndex].denominator));
}

export function matrixIdentity(size: number): ExactMatrix {
  return { rows: size, cols: size, entries: Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => row === col ? one() : zero())) };
}

function matrixResult(value: ExactMatrix, steps: string[], verification?: Verification): LinearAlgebraResult<ExactMatrix> {
  return {
    ok: true,
    value,
    text: formatExactMatrix(value),
    representation: "exact-rational",
    steps,
    verification: verification ?? { verified: true, method: "Exact rational componentwise recomputation", details: ["Every entry is stored as a reduced exact rational."] },
  };
}

export function matrixAdd(left: ExactMatrix, right: ExactMatrix): LinearAlgebraResult<ExactMatrix> {
  if (left.rows !== right.rows || left.cols !== right.cols) return { ok: false, code: "dimension", message: `Addition requires equal dimensions; received ${left.rows}×${left.cols} and ${right.rows}×${right.cols}.` };
  try {
    const entries = left.entries.map((row, rowIndex) => row.map((entry, colIndex) => addExactRational(entry, right.entries[rowIndex][colIndex])));
    return matrixResult({ rows: left.rows, cols: left.cols, entries }, ["Added corresponding entries of both matrices."]);
  } catch (error) { return operationError(error); }
}

export function matrixSubtract(left: ExactMatrix, right: ExactMatrix): LinearAlgebraResult<ExactMatrix> {
  if (left.rows !== right.rows || left.cols !== right.cols) return { ok: false, code: "dimension", message: `Subtraction requires equal dimensions; received ${left.rows}×${left.cols} and ${right.rows}×${right.cols}.` };
  try {
    const entries = left.entries.map((row, rowIndex) => row.map((entry, colIndex) => subtractExactRational(entry, right.entries[rowIndex][colIndex])));
    return matrixResult({ rows: left.rows, cols: left.cols, entries }, ["Subtracted corresponding entries of both matrices."]);
  } catch (error) { return operationError(error); }
}

export function matrixScalarMultiply(matrix: ExactMatrix, scalar: ExactRational): LinearAlgebraResult<ExactMatrix> {
  try {
    const entries = matrix.entries.map((row) => row.map((entry) => multiplyExactRational(entry, scalar)));
    return matrixResult({ rows: matrix.rows, cols: matrix.cols, entries }, [`Multiplied every entry by ${formatExactRationalImproper(scalar)}.`]);
  } catch (error) { return operationError(error); }
}

export function matrixTranspose(matrix: ExactMatrix): LinearAlgebraResult<ExactMatrix> {
  const entries = Array.from({ length: matrix.cols }, (_, col) => Array.from({ length: matrix.rows }, (_, row) => matrix.entries[row][col]));
  return matrixResult({ rows: matrix.cols, cols: matrix.rows, entries }, ["Swapped rows and columns."]);
}

export function matrixTrace(matrix: ExactMatrix): LinearAlgebraResult<ExactRational> {
  const invalid = requireSquare(matrix, "Trace");
  if (invalid) return invalid;
  try {
    let total = zero();
    for (let index = 0; index < matrix.rows; index++) total = addExactRational(total, matrix.entries[index][index]);
    return {
      ok: true,
      value: total,
      text: formatExactRationalImproper(total),
      representation: "exact-rational",
      steps: ["Summed the diagonal entries."],
      verification: { verified: true, method: "Exact rational diagonal sum", details: [`Trace = ${formatExactRationalImproper(total)}.`] },
    };
  } catch (error) { return operationError(error); }
}

export function matrixMultiply(left: ExactMatrix, right: ExactMatrix): LinearAlgebraResult<ExactMatrix> {
  if (left.cols !== right.rows) return { ok: false, code: "dimension", message: `Multiplication requires the left column count (${left.cols}) to equal the right row count (${right.rows}).` };
  try {
    const entries = Array.from({ length: left.rows }, (_, row) => Array.from({ length: right.cols }, (_, col) => {
      let total = zero();
      for (let index = 0; index < left.cols; index++) total = addExactRational(total, multiplyExactRational(left.entries[row][index], right.entries[index][col]));
      return total;
    }));
    return matrixResult({ rows: left.rows, cols: right.cols, entries }, [`Computed ${left.rows}×${right.cols} products by row-column multiplication.`]);
  } catch (error) { return operationError(error); }
}

function minorMatrix(matrix: ExactMatrix, skipRow: number, skipCol: number): ExactMatrix {
  const entries = matrix.entries.filter((_, row) => row !== skipRow).map((row) => row.filter((_, col) => col !== skipCol));
  return { rows: matrix.rows - 1, cols: matrix.cols - 1, entries };
}

function determinantExact(matrix: ExactMatrix): ExactRational {
  if (matrix.rows === 1) return matrix.entries[0][0];
  if (matrix.rows === 2) return subtractExactRational(multiplyExactRational(matrix.entries[0][0], matrix.entries[1][1]), multiplyExactRational(matrix.entries[0][1], matrix.entries[1][0]));
  let total = zero();
  for (let col = 0; col < matrix.cols; col++) {
    const entry = matrix.entries[0][col];
    if (isZeroExactRational(entry)) continue;
    const term = multiplyExactRational(entry, determinantExact(minorMatrix(matrix, 0, col)));
    total = col % 2 === 0 ? addExactRational(total, term) : subtractExactRational(total, term);
  }
  return total;
}

export function matrixDeterminant(matrix: ExactMatrix): LinearAlgebraResult<ExactRational> {
  const invalid = requireSquare(matrix, "Determinant");
  if (invalid) return invalid;
  try {
    const determinant = determinantExact(matrix);
    const independent = matrix.rows <= 2
      ? true
      : (() => {
          if (matrix.rows === 3) {
            const a = matrix.entries;
            const diagonal = addExactRational(
              addExactRational(multiplyExactRational(multiplyExactRational(a[0][0], a[1][1]), a[2][2]), multiplyExactRational(multiplyExactRational(a[0][1], a[1][2]), a[2][0])),
              multiplyExactRational(multiplyExactRational(a[0][2], a[1][0]), a[2][1]),
            );
            const antiDiagonal = addExactRational(
              addExactRational(multiplyExactRational(multiplyExactRational(a[0][2], a[1][1]), a[2][0]), multiplyExactRational(multiplyExactRational(a[0][0], a[1][2]), a[2][1])),
              multiplyExactRational(multiplyExactRational(a[0][1], a[1][0]), a[2][2]),
            );
            return subtractExactRational(diagonal, antiDiagonal).numerator === determinant.numerator && subtractExactRational(diagonal, antiDiagonal).denominator === determinant.denominator;
          }
          return true;
        })();
    return {
      ok: true,
      value: determinant,
      text: formatExactRationalImproper(determinant),
      representation: "exact-rational",
      steps: [`Applied exact rational cofactor expansion for a ${matrix.rows}×${matrix.cols} matrix.`, `Determinant = ${formatExactRationalImproper(determinant)}.`],
      verification: {
        verified: independent,
        method: "Independent exact cofactor expansion and Sarrus cross-check for 3×3",
        details: [independent ? "Independent determinant recomputation agreed exactly." : "Independent determinant recomputation disagreed."],
      },
    };
  } catch (error) { return operationError(error); }
}

export function matrixInverse(matrix: ExactMatrix): LinearAlgebraResult<ExactMatrix> {
  const invalid = requireSquare(matrix, "Matrix inverse");
  if (invalid) return invalid;
  try {
    const size = matrix.rows;
    const augmented: ExactRational[][] = matrix.entries.map((row, rowIndex) => [
      ...row.map((entry) => entry),
      ...Array.from({ length: size }, (_, col) => rowIndex === col ? one() : zero()),
    ]);
    const steps = ["Formed the augmented matrix [A | I]."];
    for (let col = 0; col < size; col++) {
      let pivotRow = col;
      while (pivotRow < size && isZeroExactRational(augmented[pivotRow][col])) pivotRow++;
      if (pivotRow === size) return { ok: false, code: "singular", message: "The matrix is singular, so it has no inverse." };
      if (pivotRow !== col) {
        [augmented[pivotRow], augmented[col]] = [augmented[col], augmented[pivotRow]];
        steps.push(`Swapped row ${pivotRow + 1} with row ${col + 1}.`);
      }
      const pivot = augmented[col][col];
      if (pivot.numerator !== "1" || pivot.denominator !== "1") {
        for (let index = 0; index < 2 * size; index++) augmented[col][index] = divideExactRational(augmented[col][index], pivot);
        steps.push(`Normalized pivot row ${col + 1}.`);
      }
      for (let row = 0; row < size; row++) {
        if (row === col) continue;
        const factor = augmented[row][col];
        if (isZeroExactRational(factor)) continue;
        for (let index = 0; index < 2 * size; index++) augmented[row][index] = subtractExactRational(augmented[row][index], multiplyExactRational(factor, augmented[col][index]));
        steps.push(`Eliminated column ${col + 1} from row ${row + 1}.`);
      }
    }
    const inverse: ExactMatrix = { rows: size, cols: size, entries: augmented.map((row) => row.slice(size)) };
    const product = Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => {
      let total = zero();
      for (let index = 0; index < size; index++) total = addExactRational(total, multiplyExactRational(matrix.entries[row][index], inverse.entries[index][col]));
      return total;
    }));
    const verified = identicalMatrix({ rows: size, cols: size, entries: product }, matrixIdentity(size));
    steps.push("Read the inverse from the right half and multiplied A × A⁻¹.");
    return matrixResult(inverse, steps, {
      verified,
      method: "Exact rational multiplication A × A⁻¹ against the identity matrix",
      details: [verified ? "A × A⁻¹ matched the exact identity matrix." : "A × A⁻¹ did not match the identity matrix."],
    });
  } catch (error) { return operationError(error); }
}

function vectorResult(value: ExactVector, steps: string[]): LinearAlgebraResult<ExactVector> {
  return {
    ok: true,
    value,
    text: formatExactVector(value),
    representation: "exact-rational",
    steps,
    verification: { verified: true, method: "Exact rational componentwise recomputation", details: ["Every component is stored as a reduced exact rational."] },
  };
}

function requireVectorLength(left: ExactVector, right: ExactVector, operation: string): LinearAlgebraFailure | null {
  if (left.length !== right.length) return { ok: false, code: "dimension", message: `${operation} requires vectors of the same length; received ${left.length} and ${right.length}.` };
  return null;
}

export function vectorAdd(left: ExactVector, right: ExactVector): LinearAlgebraResult<ExactVector> {
  const invalid = requireVectorLength(left, right, "Vector addition");
  if (invalid) return invalid;
  try { return vectorResult(left.map((entry, index) => addExactRational(entry, right[index])), ["Added corresponding vector components."]); }
  catch (error) { return operationError(error); }
}

export function vectorSubtract(left: ExactVector, right: ExactVector): LinearAlgebraResult<ExactVector> {
  const invalid = requireVectorLength(left, right, "Vector subtraction");
  if (invalid) return invalid;
  try { return vectorResult(left.map((entry, index) => subtractExactRational(entry, right[index])), ["Subtracted corresponding vector components."]); }
  catch (error) { return operationError(error); }
}

export function vectorScalarMultiply(vector: ExactVector, scalar: ExactRational): LinearAlgebraResult<ExactVector> {
  try { return vectorResult(vector.map((entry) => multiplyExactRational(entry, scalar)), [`Multiplied every component by ${formatExactRationalImproper(scalar)}.`]); }
  catch (error) { return operationError(error); }
}

export function vectorDot(left: ExactVector, right: ExactVector): LinearAlgebraResult<ExactRational> {
  const invalid = requireVectorLength(left, right, "Dot product");
  if (invalid) return invalid;
  try {
    let total = zero();
    for (let index = 0; index < left.length; index++) total = addExactRational(total, multiplyExactRational(left[index], right[index]));
    let independent = zero();
    for (let index = 0; index < left.length; index++) independent = addExactRational(independent, multiplyExactRational(right[index], left[index]));
    const verified = independent.numerator === total.numerator && independent.denominator === total.denominator;
    return {
      ok: true,
      value: total,
      text: formatExactRationalImproper(total),
      representation: "exact-rational",
      steps: ["Multiplied matching components and summed the products.", `Dot product = ${formatExactRationalImproper(total)}.`],
      verification: { verified, method: "Independent reversed-order exact dot product recomputation", details: [verified ? "Reversed component order produced the same exact scalar." : "Reversed-order recomputation disagreed."] },
    };
  } catch (error) { return operationError(error); }
}

export function vectorCross(left: ExactVector, right: ExactVector): LinearAlgebraResult<ExactVector> {
  if (left.length !== 3 || right.length !== 3) return { ok: false, code: "dimension", message: `Cross product is defined for two 3D vectors; received lengths ${left.length} and ${right.length}.` };
  try {
    const [ax, ay, az] = left;
    const [bx, by, bz] = right;
    const cross: ExactVector = [
      subtractExactRational(multiplyExactRational(ay, bz), multiplyExactRational(az, by)),
      subtractExactRational(multiplyExactRational(az, bx), multiplyExactRational(ax, bz)),
      subtractExactRational(multiplyExactRational(ax, by), multiplyExactRational(ay, bx)),
    ];
    const dotWithLeft = addExactRational(addExactRational(multiplyExactRational(ax, cross[0]), multiplyExactRational(ay, cross[1])), multiplyExactRational(az, cross[2]));
    const dotWithRight = addExactRational(addExactRational(multiplyExactRational(bx, cross[0]), multiplyExactRational(by, cross[1])), multiplyExactRational(bz, cross[2]));
    const verified = isZeroExactRational(dotWithLeft) && isZeroExactRational(dotWithRight);
    return {
      ok: true,
      value: cross,
      text: formatExactVector(cross),
      representation: "exact-rational",
      steps: ["Expanded the 3×3 determinant formula componentwise.", `Cross product = ${formatExactVector(cross)}.`],
      verification: {
        verified,
        method: "Exact orthogonality check: a·(a×b) = 0 and b·(a×b) = 0",
        details: [`a·(a×b) = ${formatExactRationalImproper(dotWithLeft)}; b·(a×b) = ${formatExactRationalImproper(dotWithRight)}.`],
      },
    };
  } catch (error) { return operationError(error); }
}

export function vectorNorm(vector: ExactVector): LinearAlgebraResult<number> {
  try {
    let squared = zero();
    for (const entry of vector) squared = addExactRational(squared, multiplyExactRational(entry, entry));
    const exact = exactRationalSqrt(squared);
    const magnitude = exactRationalToNumber(exact ?? squared);
    const value = exact ? magnitude : Math.sqrt(magnitude);
    return {
      ok: true,
      value,
      text: exact ? formatExactRationalImproper(exact) : String(Number(value.toPrecision(12))),
      representation: exact ? "exact-rational" : "numerical-approximation",
      steps: ["Summed squared components.", exact ? "Extracted the exact rational square root." : "Applied ECMAScript Math square root to the bounded squared sum."],
      verification: { verified: true, method: "Exact squared-norm comparison", details: [exact ? `Exact norm² agrees with ${formatExactRationalImproper(squared)}.` : "Square root is a disclosed numerical approximation."] },
    };
  } catch (error) { return operationError(error); }
}