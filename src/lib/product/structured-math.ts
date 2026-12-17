import {
  ExactRationalLimitError,
  exactRationalFromText,
  exactRationalToNumber,
  type ExactRational,
} from "./exact-rational.ts";
import {
  complexFromNumbers,
  complexToPolar,
  evaluateComplexExpression,
  type ComplexValue,
} from "./complex-arithmetic.ts";
import {
  matrixAdd,
  matrixDeterminant,
  matrixInverse,
  matrixMultiply,
  matrixScalarMultiply,
  matrixSubtract,
  matrixTrace,
  matrixTranspose,
  parseExactMatrix,
  parseExactVector,
  vectorAdd,
  vectorCross,
  vectorDot,
  vectorNorm,
  vectorScalarMultiply,
  vectorSubtract,
  type ExactMatrix,
  type ExactVector,
  type LinearAlgebraResult,
  type Verification,
} from "./linear-algebra.ts";
import { normalizeStructuredMathText, solveEquationInput, solveSimultaneousInput, substituteVariables } from "./equation-solver.ts";
import { convertUnits } from "./scientific-catalog.ts";

export type AngleUnit = "DEG" | "RAD" | "GRAD";

export function normalizeNaturalMathInput(source: string): string {
  return normalizeStructuredMathText(source)
    .replace(/\*\*/g, "^")
    .replace(/√\s*\(/g, "sqrt(")
    .replace(/√\s*([0-9]+(?:\.[0-9]+)?|[A-Za-zπ])/g, "sqrt($1)");
}

export type StructuredMatrixOperation = "add" | "subtract" | "multiply" | "scalar" | "transpose" | "trace" | "determinant" | "inverse";
export type StructuredVectorOperation = "add" | "subtract" | "dot" | "cross" | "scalar" | "norm";

export type StructuredMathRequest =
  | { kind: "equation"; equation: string; variable?: string }
  | { kind: "system"; equations: string }
  | { kind: "complex"; expression: string; angleUnit?: AngleUnit }
  | { kind: "matrix"; operation: StructuredMatrixOperation; left: string; right?: string; scalar?: string }
  | { kind: "vector"; operation: StructuredVectorOperation; left: string; right?: string; scalar?: string }
  | { kind: "substitution"; expression: string; assignments: string }
  | { kind: "conversion"; value: string; from: string; to: string };

export type StructuredMathResult =
  | {
      ok: true;
      kind: StructuredMathRequest["kind"];
      title: string;
      resultText: string;
      secondaryText: string;
      representation: string;
      steps: string[];
      verification: Verification;
    }
  | { ok: false; kind: StructuredMathRequest["kind"]; code: string; message: string; steps: string[] };

function parseScalarInput(text: string | undefined): ExactRational | { error: string } {
  const normalized = normalizeStructuredMathText(text ?? "");
  if (!normalized) return { error: "Enter a scalar such as 2 or 1/2." };
  try {
    return exactRationalFromText(normalized);
  } catch (error) {
    if (error instanceof ExactRationalLimitError) return { error: error.message };
    return { error: "Scalar must be a finite decimal or simple fraction such as 1/2." };
  }
}

function verifyComplexValue(value: ComplexValue): Verification {
  const details: string[] = [];
  let verified = true;
  if (value.exactRe && value.exactIm) {
    const realError = Math.abs(exactRationalToNumber(value.exactRe) - value.re);
    const imaginaryError = Math.abs(exactRationalToNumber(value.exactIm) - value.im);
    const scale = Math.max(1, Math.abs(value.re), Math.abs(value.im));
    const consistent = realError <= 1e-12 * scale && imaginaryError <= 1e-12 * scale;
    verified &&= consistent;
    details.push(`Exact component check: |Re error| = ${realError.toExponential(3)}, |Im error| = ${imaginaryError.toExponential(3)}.`);
  }
  const polar = complexToPolar(value);
  const roundTrip = complexFromNumbers(polar.magnitude * Math.cos(polar.angle), polar.magnitude * Math.sin(polar.angle));
  const roundTripError = Math.hypot(roundTrip.re - value.re, roundTrip.im - value.im);
  const tolerance = 1e-9 * Math.max(1, polar.magnitude);
  verified &&= roundTripError <= tolerance;
  details.push(`Rectangular↔polar round-trip error = ${roundTripError.toExponential(3)} (tolerance ${tolerance.toExponential(3)}).`);
  return {
    verified,
    method: "Exact component consistency and rectangular↔polar round-trip verification",
    details,
  };
}

function linearAlgebraFailure(kind: StructuredMathRequest["kind"], failure: { code: string; message: string }): StructuredMathResult {
  return { ok: false, kind, code: failure.code, message: failure.message, steps: [] };
}

function wrapLinearAlgebra<T>(kind: StructuredMathRequest["kind"], title: string, result: LinearAlgebraResult<T>, secondaryText = ""): StructuredMathResult {
  if (!result.ok) return linearAlgebraFailure(kind, result);
  return {
    ok: true,
    kind,
    title,
    resultText: result.text,
    secondaryText,
    representation: result.representation,
    steps: result.steps,
    verification: result.verification,
  };
}

const MATRIX_TITLES: Record<StructuredMatrixOperation, string> = {
  add: "Matrix addition",
  subtract: "Matrix subtraction",
  multiply: "Matrix multiplication",
  scalar: "Scalar × matrix",
  transpose: "Matrix transpose",
  trace: "Matrix trace",
  determinant: "Matrix determinant",
  inverse: "Matrix inverse",
};

const VECTOR_TITLES: Record<StructuredVectorOperation, string> = {
  add: "Vector addition",
  subtract: "Vector subtraction",
  dot: "Vector dot product",
  cross: "Vector cross product",
  scalar: "Scalar × vector",
  norm: "Vector magnitude (norm)",
};

function runMatrixOperation(request: Extract<StructuredMathRequest, { kind: "matrix" }>): StructuredMathResult {
  const left = parseExactMatrix(request.left);
  if (!left.ok) return linearAlgebraFailure("matrix", left);
  const title = MATRIX_TITLES[request.operation];
  if (request.operation === "transpose") {
    const steps = ["Parsed the exact rational matrix.", recordMatrixInput(left.matrix)];
    return wrapLinearAlgebra("matrix", title, matrixTranspose(left.matrix), steps.join(" "));
  }
  if (request.operation === "trace") return wrapLinearAlgebra("matrix", title, matrixTrace(left.matrix));
  if (request.operation === "determinant") return wrapLinearAlgebra("matrix", title, matrixDeterminant(left.matrix));
  if (request.operation === "inverse") return wrapLinearAlgebra("matrix", title, matrixInverse(left.matrix));
  if (request.operation === "scalar") {
    const scalar = parseScalarInput(request.scalar);
    if ("error" in scalar) return { ok: false, kind: "matrix", code: "syntax", message: scalar.error, steps: [] };
    return wrapLinearAlgebra("matrix", title, matrixScalarMultiply(left.matrix, scalar));
  }
  const right = parseExactMatrix(request.right ?? "");
  if (!right.ok) return linearAlgebraFailure("matrix", right);
  if (request.operation === "add") return wrapLinearAlgebra("matrix", title, matrixAdd(left.matrix, right.matrix));
  if (request.operation === "subtract") return wrapLinearAlgebra("matrix", title, matrixSubtract(left.matrix, right.matrix));
  return wrapLinearAlgebra("matrix", title, matrixMultiply(left.matrix, right.matrix));
}

function recordMatrixInput(matrix: ExactMatrix) {
  return `Dimensions: ${matrix.rows}×${matrix.cols}.`;
}

function recordVectorInput(vector: ExactVector) {
  return `Dimensions: ${vector.length} components.`;
}

function runVectorOperation(request: Extract<StructuredMathRequest, { kind: "vector" }>): StructuredMathResult {
  const left = parseExactVector(request.left);
  if (!left.ok) return linearAlgebraFailure("vector", left);
  const title = VECTOR_TITLES[request.operation];
  if (request.operation === "norm") return wrapLinearAlgebra("vector", title, vectorNorm(left.vector), recordVectorInput(left.vector));
  if (request.operation === "scalar") {
    const scalar = parseScalarInput(request.scalar);
    if ("error" in scalar) return { ok: false, kind: "vector", code: "syntax", message: scalar.error, steps: [] };
    return wrapLinearAlgebra("vector", title, vectorScalarMultiply(left.vector, scalar));
  }
  const right = parseExactVector(request.right ?? "");
  if (!right.ok) return linearAlgebraFailure("vector", right);
  if (request.operation === "add") return wrapLinearAlgebra("vector", title, vectorAdd(left.vector, right.vector));
  if (request.operation === "subtract") return wrapLinearAlgebra("vector", title, vectorSubtract(left.vector, right.vector));
  if (request.operation === "dot") return wrapLinearAlgebra("vector", title, vectorDot(left.vector, right.vector));
  return wrapLinearAlgebra("vector", title, vectorCross(left.vector, right.vector));
}

export function runStructuredMath(request: StructuredMathRequest): StructuredMathResult {
  if (request.kind === "equation") {
    const result = solveEquationInput(normalizeNaturalMathInput(request.equation), { variable: request.variable });
    if (!result.ok) return { ok: false, kind: "equation", code: result.code, message: result.message, steps: [] };
    const title = result.kind === "linear" ? "Linear equation" : result.kind === "quadratic" ? "Quadratic equation" : result.kind === "identity" ? "Equation identity" : "Equation with no solution";
    return {
      ok: true,
      kind: "equation",
      title,
      resultText: result.resultText,
      secondaryText: `Variable: ${result.variable}${result.kind === "quadratic" ? ` · ${result.roots.length} root${result.roots.length === 1 ? "" : "s"}` : ""}`,
      representation: result.representation,
      steps: result.steps,
      verification: result.verification,
    };
  }
  if (request.kind === "system") {
    const result = solveSimultaneousInput(normalizeNaturalMathInput(request.equations));
    if (!result.ok) return { ok: false, kind: "system", code: result.code, message: result.message, steps: [] };
    return {
      ok: true,
      kind: "system",
      title: "Simultaneous linear equations",
      resultText: result.resultText,
      secondaryText: `Variables: ${result.variables.join(", ")}`,
      representation: result.representation,
      steps: result.steps,
      verification: result.verification,
    };
  }
  if (request.kind === "complex") {
    const expression = normalizeNaturalMathInput(request.expression);
    const result = evaluateComplexExpression(expression, request.angleUnit ?? "RAD");
    if (!result.ok) return { ok: false, kind: "complex", code: result.code, message: result.message, steps: [] };
    return {
      ok: true,
      kind: "complex",
      title: "Complex arithmetic",
      resultText: result.valueText,
      secondaryText: `Polar: ${result.polarText}`,
      representation: result.representation,
      steps: result.steps,
      verification: verifyComplexValue(result.value),
    };
  }
  if (request.kind === "matrix") return runMatrixOperation(request);
  if (request.kind === "vector") return runVectorOperation(request);
  if (request.kind === "substitution") {
    const result = substituteVariables(normalizeNaturalMathInput(request.expression), request.assignments);
    if (!result.ok) return { ok: false, kind: "substitution", code: result.code, message: result.message, steps: [] };
    return {
      ok: true,
      kind: "substitution",
      title: "Variable substitution",
      resultText: result.resultText,
      secondaryText: `Substituted: ${result.substitutedExpression}`,
      representation: result.representation,
      steps: result.steps,
      verification: result.verification,
    };
  }
  const result = convertUnits(request.value, request.from, request.to);
  if (!result.ok) return { ok: false, kind: "conversion", code: result.code, message: result.message, steps: [] };
  return {
    ok: true,
    kind: "conversion",
    title: "Unit conversion",
    resultText: result.valueText,
    secondaryText: `Approximation: ${result.approximateText} · ${result.formula}`,
    representation: result.representation,
    steps: result.steps,
    verification: result.verification,
  };
}