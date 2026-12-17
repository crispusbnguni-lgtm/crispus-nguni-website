import type {
  EngineAnswer,
  EngineDescriptor,
  EngineExecution,
  EngineId,
  PlannedOperation,
  VerificationResult,
} from "./contracts.ts";
import { UQS_LIMITS } from "./contracts.ts";
import { evaluateScientificExpression } from "../scientific-expression.ts";
import { solveEquationInput, solveSimultaneousInput, substituteVariables } from "../equation-solver.ts";
import { evaluateComplexExpression } from "../complex-arithmetic.ts";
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
  type LinearAlgebraResult,
} from "../linear-algebra.ts";
import { exactRationalFromText } from "../exact-rational.ts";
import { convertUnits } from "../scientific-catalog.ts";
import { calculateKnowledgeFormula } from "./formula-knowledge.ts";
import { FORMULA_PROFILES } from "./profiles.ts";
import { independentArithmeticCheck } from "./independent-check.ts";
import { formatCurrency, formatNumber, roundTo } from "./normalize.ts";
import { executeDecimalOperation } from "./decimal-engine.ts";
import { executeSymbolicOperation } from "./symbolic-engine.ts";

function representationLabel(representation: { kind: string; numerator?: string; denominator?: string; value?: string | number }): string {
  if (representation.kind === "exact-integer") return `exact integer ${String(representation.value)}`;
  if (representation.kind === "exact-rational") return `exact rational ${representation.numerator}/${representation.denominator}`;
  if (representation.kind === "numerical-approximation") return "numerical approximation (ECMAScript double-precision Math, no formal error bound)";
  if (representation.kind === "floating-point") return "IEEE-754 double-precision floating point";
  return "unsupported representation";
}

function asVerification(result: { verified: boolean; method: string; details: readonly string[] }): VerificationResult {
  return { verified: result.verified, method: result.method, details: [...result.details] };
}

export const ENGINE_REGISTRY: readonly EngineDescriptor[] = [
  {
    id: "exact-rational",
    label: "Exact rational arithmetic core",
    operations: [],
    limits: ["Numerators/denominators bounded to 512 bits", "Decimal inputs up to 128 digits", "Decimal exponents within ±128"],
    representation: "Reduced BigInt rational numbers (exact integers and fractions)",
    verificationCapabilities: ["Used internally by matrix/vector, equation roots and unit-conversion engines; not a separate user-routed operation."],
    available: true,
  },
  {
    id: "scientific-expression",
    label: "Scientific expression evaluator",
    operations: ["evaluate-expression"],
    limits: ["Expression under 257 characters", "At most 128 tokens", "Parenthesis nesting at most 64", "Unary exponent magnitude bounded"],
    representation: "Exact rational when the expression remains rational; otherwise IEEE-754 double/numerical approximation without a formal error bound",
    verificationCapabilities: ["Separate bounded arithmetic parser for plain +, −, ×, ÷ and powers; function-containing expressions are flagged as not independently re-evaluated."],
    available: true,
  },
  {
    id: "equation-solver",
    label: "Linear/quadratic equation solver",
    operations: ["solve-equation"],
    limits: ["Polynomial degree ≤ 2", "Single variable in a,b,c,d,t,n,m,u,v,w,x,y,z (e and i reserved)", "Exact rational coefficients; roots may be rational or numerical/complex approximation"],
    representation: "Exact rational roots where possible; numerical/quadratic-formula approximation otherwise",
    verificationCapabilities: ["Substitutes every root back into both sides of the equation and records residuals."],
    available: true,
  },
  {
    id: "simultaneous-solver",
    label: "Simultaneous linear equation solver",
    operations: ["solve-system"],
    limits: ["2 to 4 variables", "Linear equations only", "Exact rational Gaussian elimination"],
    representation: "Exact rational values, or explicit no-solution/infinite families",
    verificationCapabilities: ["Substitutes the solution into every original equation and reports residuals."],
    available: true,
  },
  {
    id: "substitution",
    label: "Variable substitution engine",
    operations: ["substitute"],
    limits: ["Single expression with bounded scientific evaluator limits", "Assignments must be finite constants"],
    representation: "Exact rational when possible, otherwise numerical approximation",
    verificationCapabilities: ["Numeric re-substitution check of substituted expression against evaluated value."],
    available: true,
  },
  {
    id: "complex",
    label: "Complex arithmetic engine",
    operations: ["complex"],
    limits: ["Exact rational components when possible", "Bounded expression tokens/nesting shared with scientific evaluator"],
    representation: "Exact-rational complex when possible, otherwise numerical complex approximation; polar conversion",
    verificationCapabilities: ["Exact-component consistency and rectangular↔polar round-trip check in solver wrapper."],
    available: true,
  },
  {
    id: "matrix",
    label: "Exact matrix linear algebra engine",
    operations: ["matrix"],
    limits: ["Matrices up to 6×6", "Entries finite decimals or simple fractions", "Matrix input under 1025 characters"],
    representation: "Exact rational matrices, vectors and scalars",
    verificationCapabilities: ["Built-in exact checks such as inverse multiplication to identity and determinant/cofactor consistency; engine records exact component methods."],
    available: true,
  },
  {
    id: "vector",
    label: "Exact vector linear algebra engine",
    operations: ["vector"],
    limits: ["Vectors up to 8 components", "Entries finite decimals or simple fractions", "Vector input under 513 characters"],
    representation: "Exact rational components; norm is exact square root only when rational, otherwise numerical approximation",
    verificationCapabilities: ["Exact identity checks (dot/cross definitions, norm squared) reported by the exact engine."],
    available: true,
  },
  {
    id: "constants",
    label: "Scientific constants catalogue",
    operations: [],
    limits: ["17 catalogued constants only", "Exact SI-defined values separated from measured CODATA approximations"],
    representation: "Exact symbolic/decimal definitions; measured constants flagged as approximations",
    verificationCapabilities: ["Catalogue provenance; not routed as a standalone universal operation in this round."],
    available: true,
  },
  {
    id: "conversions",
    label: "Unit conversion engine",
    operations: ["conversion"],
    limits: ["Only units in UNIT_CATALOG", "Compatible dimensions only (temperature uses affine conversion)", "Exact rational factors where catalogue defines them"],
    representation: "Exact rational where factor is rational; marked numerical approximation otherwise",
    verificationCapabilities: ["Inverse conversion back to the source unit with tolerance reporting."],
    available: true,
  },
  {
    id: "knowledge-formula",
    label: "UQS formula knowledge registry engine",
    operations: ["formula"],
    limits: ["Admitted 67 legacy formula records, 6 initial knowledge records, and 46 specialist formula records", "Input domain/range validation from formula metadata", "IEEE-754 double arithmetic; no symbolic rearrangement"],
    representation: "IEEE-754 double values; currency display can be rounded while stored value remains unrounded",
    verificationCapabilities: ["Per-profile inverse, recomposition, equilibrium, or odds-form checks where a profile declares an independent relation; otherwise verification is explicitly unavailable."],
    available: true,
  },
  {
    id: "formula-registry",
    label: "Legacy Round 02 formula registry adapter",
    operations: ["formula"],
    limits: ["67 admitted formulas", "IEEE-754 double arithmetic"],
    representation: "IEEE-754 double values",
    verificationCapabilities: ["Wrapped by the knowledge-formula engine for universal routing; direct calls remain available in the Mathematical Workbench."],
    available: true,
  },
  {
    id: "decimal-high-precision",
    label: "Decimal.js arbitrary-precision decimal engine",
    operations: ["decimal"],
    limits: [`Precision 1–${UQS_LIMITS.maxDecimalPrecision} significant digits`, `Expressions under ${UQS_LIMITS.maxExpressionCharacters} characters and 256 tokens`, "Finite decimal literals only; sqrt/pi plus decimal arithmetic", "Compound period count at most 10000; compoundsPerYear 1–365"],
    representation: "Decimal.js arbitrary-precision decimal with explicit precision and rounding mode; exactness flagged per operation",
    verificationCapabilities: ["Independent exact-rational or scientific-expression engine reference comparison (not Decimal.js); rounding-bound check for rounding operations."],
    available: true,
  },
  {
    id: "symbolic-compute-engine",
    label: "CortexJS Compute Engine symbolic adapter (bounded)",
    operations: ["symbolic"],
    limits: [`Expressions under ${UQS_LIMITS.maxSymbolicCharacters} characters`, "Bounded operations: simplify, expand, factor, derivative, partial derivative, indefinite/definite integral, two-sided limit, solve, rearrange, stationary points, linear inequalities", "No generated code execution, no external AI service, no complete root/domain claims when engine returns no explicit form"],
    representation: "CortexJS Compute Engine 0.173.0 symbolic expression with plain text and LaTeX; verification status reported separately",
    verificationCapabilities: ["Independent deterministic-point equivalence, finite-difference derivative, Simpson definite integral, two-sided limit approach, root residual substitution, stationary-point derivative, and linear-inequality sample-point checks using admitted scientific-expression engine."],
    available: true,
  },
];

export function getEngineDescriptor(id: EngineId): EngineDescriptor | undefined {
  return ENGINE_REGISTRY.find((descriptor) => descriptor.id === id);
}

export function engineForOperation(kind: PlannedOperation["kind"]): EngineDescriptor {
  const descriptor = ENGINE_REGISTRY.find((candidate) => candidate.operations.includes(kind));
  if (!descriptor) throw new Error(`No admitted engine advertises operation kind ${kind}.`);
  return descriptor;
}

function failure(engineId: EngineId, operationId: string, code: string, message: string, steps: readonly string[] = [], unsupportedCapability?: EngineExecution extends { unsupportedCapability?: infer U } ? U : never): EngineExecution {
  return { ok: false, engineId, operationId, code, message, steps, ...(unsupportedCapability ? { unsupportedCapability } : {}) };
}

function executeEvaluate(operationId: string, operation: Extract<PlannedOperation, { kind: "evaluate-expression" }>): EngineExecution {
  const evaluation = evaluateScientificExpression(operation.expression, operation.angleUnit ?? "DEG");
  if (!evaluation.ok) return failure("scientific-expression", operationId, evaluation.code, evaluation.message);
  const verification = independentArithmeticCheck(operation.expression, evaluation.value, operation.angleUnit ?? "DEG");
  const exactText = evaluation.exact && evaluation.precision === "exact-rational"
    ? evaluation.exact.denominator === "1" ? evaluation.exact.numerator : `${evaluation.exact.numerator}/${evaluation.exact.denominator}`
    : undefined;
  const answer: EngineAnswer = {
    text: (exactText ? `${exactText} (${formatNumber(evaluation.value)})` : formatNumber(evaluation.value)) + (operation.unit ? " " + operation.unit : ""),
    ...(operation.unit ? { unit: operation.unit } : {}),
    numericValue: evaluation.value,
    exactText,
    approximateText: evaluation.precision === "exact-rational" ? undefined : formatNumber(evaluation.value),
    representation: representationLabel(evaluation.representation),
    secondaryText: `Angle unit: ${evaluation.angleUnit}`,
  };
  return {
    ok: true,
    engineId: "scientific-expression",
    operationId,
    answer,
    steps: [
      `Normalized expression: ${evaluation.expression}.`,
      `Evaluated with the admitted scientific expression engine (angle unit ${evaluation.angleUnit}).`,
      evaluation.precision === "exact-rational" ? "Exact rational path succeeded; result is reported with its exact rational form." : "Exact rational path did not apply; result is an IEEE-754 double / numerical approximation.",
    ],
    verification,
  };
}

function executeEquation(operationId: string, operation: Extract<PlannedOperation, { kind: "solve-equation" }>): EngineExecution {
  const solution = solveEquationInput(operation.equation, { variable: operation.variable });
  if (!solution.ok) return failure("equation-solver", operationId, solution.code, solution.message);
  const answer: EngineAnswer = {
    text: solution.resultText,
    numericValue: solution.roots.map((root) => root.approximate).filter((value): value is number => typeof value === "number"),
    representation: solution.representation,
    secondaryText: `Variable: ${solution.variable} · kind: ${solution.kind}`,
  };
  return {
    ok: true,
    engineId: "equation-solver",
    operationId,
    answer,
    steps: solution.steps,
    verification: asVerification(solution.verification),
  };
}

function executeSystem(operationId: string, operation: Extract<PlannedOperation, { kind: "solve-system" }>): EngineExecution {
  const solution = solveSimultaneousInput(operation.equations, { variables: operation.variables });
  if (!solution.ok) return failure("simultaneous-solver", operationId, solution.code, solution.message);
  const answer: EngineAnswer = {
    text: solution.resultText,
    numericValue: Object.values(solution.solution).map((root) => root.approximate).filter((value): value is number => typeof value === "number"),
    representation: solution.representation,
    secondaryText: `Variables: ${solution.variables.join(", ")}`,
  };
  return {
    ok: true,
    engineId: "simultaneous-solver",
    operationId,
    answer,
    steps: solution.steps,
    verification: asVerification(solution.verification),
  };
}

function executeSubstitution(operationId: string, operation: Extract<PlannedOperation, { kind: "substitute" }>): EngineExecution {
  const result = substituteVariables(operation.expression, operation.assignments);
  if (!result.ok) return failure("substitution", operationId, result.code, result.message);
  const answer: EngineAnswer = {
    text: result.resultText,
    numericValue: result.value,
    representation: result.representation,
    secondaryText: `Substituted expression: ${result.substitutedExpression}`,
  };
  return {
    ok: true,
    engineId: "substitution",
    operationId,
    answer,
    steps: result.steps,
    verification: asVerification(result.verification),
  };
}

function executeComplex(operationId: string, operation: Extract<PlannedOperation, { kind: "complex" }>): EngineExecution {
  const result = evaluateComplexExpression(operation.expression, operation.angleUnit ?? "RAD");
  if (!result.ok) return failure("complex", operationId, result.code, result.message);
  const verification = verifyComplex(result.value);
  const answer: EngineAnswer = {
    text: result.valueText,
    numericValue: result.value.re,
    representation: result.representation,
    secondaryText: `Polar: ${result.polarText}`,
  };
  return {
    ok: true,
    engineId: "complex",
    operationId,
    answer,
    steps: result.steps,
    verification,
  };
}

function verifyComplex(value: { re: number; im: number; exactRe?: { numerator: string; denominator: string } | null; exactIm?: { numerator: string; denominator: string } | null }): VerificationResult {
  const details: string[] = [];
  const magnitude = Math.hypot(value.re, value.im);
  const angle = Math.atan2(value.im, value.re);
  const roundTripRe = magnitude * Math.cos(angle);
  const roundTripIm = magnitude * Math.sin(angle);
  const roundTripError = Math.hypot(roundTripRe - value.re, roundTripIm - value.im);
  const tolerance = 1e-9 * Math.max(1, magnitude);
  const roundTripOk = roundTripError <= tolerance;
  details.push(`Rectangular↔polar round-trip error = ${roundTripError.toExponential(3)} (tolerance ${tolerance.toExponential(3)}).`);
  let consistent = true;
  if (value.exactRe && value.exactIm) {
    const exactRe = Number(value.exactRe.numerator) / Number(value.exactRe.denominator);
    const exactIm = Number(value.exactIm.numerator) / Number(value.exactIm.denominator);
    const diff = Math.hypot(exactRe - value.re, exactIm - value.im);
    consistent = diff <= 1e-12 * Math.max(1, magnitude);
    details.push(`Exact component consistency error = ${diff.toExponential(3)}.`);
  }
  const verified = roundTripOk && consistent;
  return {
    verified,
    method: "Exact component consistency and rectangular↔polar round-trip verification",
    details,
    ...(verified ? {} : { unavailableReason: "Complex verification checks did not close within tolerance." }),
  };
}

function wrapLinear<T>(engineId: EngineId, operationId: string, result: LinearAlgebraResult<T>, answerText: (value: T, text: string) => Partial<EngineAnswer> = () => ({})): EngineExecution {
  if (!result.ok) return failure(engineId, operationId, result.code, result.message);
  const answer: EngineAnswer = {
    text: result.text,
    representation: result.representation,
    ...answerText(result.value, result.text),
  };
  return {
    ok: true,
    engineId,
    operationId,
    answer,
    steps: result.steps,
    verification: asVerification(result.verification),
  };
}

function executeMatrix(operationId: string, operation: Extract<PlannedOperation, { kind: "matrix" }>): EngineExecution {
  const left = parseExactMatrix(operation.left);
  if (!left.ok) return failure("matrix", operationId, left.code, left.message);
  if (operation.operation === "transpose") return wrapLinear("matrix", operationId, matrixTranspose(left.matrix));
  if (operation.operation === "trace") return wrapLinear("matrix", operationId, matrixTrace(left.matrix), (value) => ({ numericValue: Number(value.numerator) / Number(value.denominator) }));
  if (operation.operation === "determinant") return wrapLinear("matrix", operationId, matrixDeterminant(left.matrix), (value) => ({ numericValue: Number(value.numerator) / Number(value.denominator) }));
  if (operation.operation === "inverse") return wrapLinear("matrix", operationId, matrixInverse(left.matrix));
  if (operation.operation === "scalar") {
    try {
      const scalar = exactRationalFromText(operation.scalar ?? "");
      return wrapLinear("matrix", operationId, matrixScalarMultiply(left.matrix, scalar));
    } catch {
      return failure("matrix", operationId, "syntax", "Scalar must be a finite decimal or simple fraction such as 1/2.");
    }
  }
  const right = parseExactMatrix(operation.right ?? "");
  if (!right.ok) return failure("matrix", operationId, right.code, right.message);
  if (operation.operation === "add") return wrapLinear("matrix", operationId, matrixAdd(left.matrix, right.matrix));
  if (operation.operation === "subtract") return wrapLinear("matrix", operationId, matrixSubtract(left.matrix, right.matrix));
  return wrapLinear("matrix", operationId, matrixMultiply(left.matrix, right.matrix));
}

function executeVector(operationId: string, operation: Extract<PlannedOperation, { kind: "vector" }>): EngineExecution {
  const left = parseExactVector(operation.left);
  if (!left.ok) return failure("vector", operationId, left.code, left.message);
  if (operation.operation === "norm") return wrapLinear("vector", operationId, vectorNorm(left.vector), (value) => ({ numericValue: value }));
  if (operation.operation === "scalar") {
    try {
      const scalar = exactRationalFromText(operation.scalar ?? "");
      return wrapLinear("vector", operationId, vectorScalarMultiply(left.vector, scalar));
    } catch {
      return failure("vector", operationId, "syntax", "Scalar must be a finite decimal or simple fraction such as 1/2.");
    }
  }
  const right = parseExactVector(operation.right ?? "");
  if (!right.ok) return failure("vector", operationId, right.code, right.message);
  if (operation.operation === "add") return wrapLinear("vector", operationId, vectorAdd(left.vector, right.vector));
  if (operation.operation === "subtract") return wrapLinear("vector", operationId, vectorSubtract(left.vector, right.vector));
  if (operation.operation === "dot") return wrapLinear("vector", operationId, vectorDot(left.vector, right.vector), (value) => ({ numericValue: Number(value.numerator) / Number(value.denominator) }));
  return wrapLinear("vector", operationId, vectorCross(left.vector, right.vector));
}

function executeConversion(operationId: string, operation: Extract<PlannedOperation, { kind: "conversion" }>): EngineExecution {
  const result = convertUnits(operation.value, operation.from, operation.to);
  if (!result.ok) return failure("conversions", operationId, result.code, result.message);
  const answer: EngineAnswer = {
    text: result.valueText,
    numericValue: result.value,
    representation: result.representation,
    secondaryText: `Approximate: ${result.approximateText} · ${result.formula}`,
  };
  return {
    ok: true,
    engineId: "conversions",
    operationId,
    answer,
    steps: result.steps,
    verification: asVerification(result.verification),
  };
}

function executeFormula(operationId: string, operation: Extract<PlannedOperation, { kind: "formula" }>): EngineExecution {
  const profile = FORMULA_PROFILES.find((candidate) => candidate.id === operation.formulaId && candidate.formulaId === operation.formulaId);
  const result = calculateKnowledgeFormula(operation.formulaId, operation.values);
  if (!result.ok) return failure("knowledge-formula", operationId, result.code, result.message);
  const value = result.value;
  const record = result.record;
  const displaySetting = profile?.displayUnit;
  const displayUnit = typeof displaySetting === "function" ? displaySetting(operation.values) : displaySetting;
  const declaredUnit = displayUnit !== undefined ? displayUnit : result.outputUnit;
  const currency = operation.currency;
  let text: string;
  let unit: string | undefined;
  let roundedText: string | undefined;
  let approximateText: string | undefined;
  let representation: string;

  if (declaredUnit === "currency") {
    representation = "IEEE-754 double from admitted formula; currency display rounded to 2 decimal places while stored value remains unrounded";
    approximateText = formatNumber(value);
    if (currency) {
      roundedText = formatCurrency(value, currency);
      text = roundedText;
      unit = currency;
    } else {
      text = `${formatNumber(value)} (currency units)`;
      unit = "currency units";
    }
  } else {
    representation = "IEEE-754 double from admitted formula";
    const unitSuffix = declaredUnit && declaredUnit.length > 0 ? (declaredUnit === "%" ? "%" : ` ${declaredUnit}`) : "";
    unit = declaredUnit && declaredUnit.length > 0 ? declaredUnit : undefined;
    approximateText = formatNumber(value);
    if (operation.roundingDecimals !== undefined) {
      const rounded = roundTo(value, operation.roundingDecimals);
      roundedText = `${formatNumber(rounded)}${unitSuffix}`;
      text = roundedText;
    } else {
      text = `${formatNumber(value)}${unitSuffix}`;
    }
  }

  let verification: VerificationResult;
  if (profile) {
    try {
      verification = profile.verify(operation.values, value, declaredUnit);
    } catch (error) {
      verification = {
        verified: false,
        method: "Profile verification adapter",
        details: [`Verification adapter raised: ${error instanceof Error ? error.message : "unknown error"}.`],
        unavailableReason: "Verification adapter could not evaluate the independent relation for this result.",
      };
    }
  } else {
    verification = {
      verified: false,
      method: "No independent verification adapter registered",
      details: [`Formula ${operation.formulaId} was calculated, but no independent verification relation is registered for this universal profile.`],
      unavailableReason: "Independent verification not available for this formula id in the bounded universal profile registry.",
    };
  }

  const inputSummary = record.requiredVariables
    .map((variable) => {
      const input = operation.values[variable.key];
      return `${variable.label} = ${Array.isArray(input) ? `[${input.map((item) => formatNumber(item)).join(", ")}]` : typeof input === "number" ? formatNumber(input) : "missing"}`;
    })
    .join("; ");

  const answer: EngineAnswer = {
    text,
    numericValue: value,
    approximateText,
    roundedText,
    unit,
    currency,
    representation,
    secondaryText: `Formula ${result.formulaId} v${result.version}: ${record.expression}`,
  };
  return {
    ok: true,
    engineId: "knowledge-formula",
    operationId,
    answer,
    steps: [
      `Selected admitted formula ${result.formulaId} (version ${result.version}): ${record.expression}.`,
      `Validated and substituted known quantities: ${inputSummary || "see plan known quantities"}.`,
      `Evaluated the admitted relation to ${formatNumber(value)}${declaredUnit && declaredUnit.length > 0 && declaredUnit !== "currency" ? ` ${declaredUnit}` : ""}${declaredUnit === "currency" ? " currency units" : ""}.`,
      `Output representation: ${representation}.`,
    ],
    verification,
  };
}

export function executeOperation(operation: PlannedOperation): EngineExecution {
  switch (operation.kind) {
    case "evaluate-expression":
      return executeEvaluate(operation.id, operation);
    case "solve-equation":
      return executeEquation(operation.id, operation);
    case "solve-system":
      return executeSystem(operation.id, operation);
    case "substitute":
      return executeSubstitution(operation.id, operation);
    case "complex":
      return executeComplex(operation.id, operation);
    case "matrix":
      return executeMatrix(operation.id, operation);
    case "vector":
      return executeVector(operation.id, operation);
    case "conversion":
      return executeConversion(operation.id, operation);
    case "formula":
      return executeFormula(operation.id, operation);
    case "decimal":
      return executeDecimalOperation(operation.id, operation);
    case "symbolic":
      return executeSymbolicOperation(operation.id, operation);
    default:
      return failure("knowledge-formula", "unknown", "unsupported-operation", "The calculation plan contains an unsupported operation kind.");
  }
}
