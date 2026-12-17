import { ComputeEngine, expand, factor } from "@cortex-js/compute-engine";
import type { EngineAnswer, EngineExecution, PlannedOperation, VerificationResult } from "./contracts.ts";
import { UQS_LIMITS } from "./contracts.ts";
import { evaluateScientificExpression } from "../scientific-expression.ts";
import { solveTrigEquation } from "./trig-equation.ts";

type SymbolicOperation = Extract<PlannedOperation, { kind: "symbolic" }>;
type Expression = NonNullable<ReturnType<ComputeEngine["parse"]>>;

const computeEngine = new ComputeEngine();
const SAMPLE_POINTS = [-2.1, -0.7, 0.4, 1.3, 2.2];

class SymbolicFailure extends Error {
  readonly code: string;
  readonly unsupported: boolean;
  constructor(code: string, message: string, unsupported = false) {
    super(message);
    this.name = "SymbolicFailure";
    this.code = code;
    this.unsupported = unsupported;
  }
}

function fail(operationId: string, code: string, message: string, steps: readonly string[] = []): EngineExecution {
  return { ok: false, engineId: "symbolic-compute-engine", operationId, code, message, steps };
}

function unsupported(operationId: string, capability: string, code: string, message: string, steps: readonly string[] = []): EngineExecution {
  return {
    ok: false,
    engineId: "symbolic-compute-engine",
    operationId,
    code,
    message,
    steps,
    unsupportedCapability: { capability, code, message },
  };
}

function guardInput(text: string, label: string): string {
  const value = text.trim();
  if (!value) throw new SymbolicFailure("empty", `${label} is empty.`);
  if (value.length > UQS_LIMITS.maxSymbolicCharacters) throw new SymbolicFailure("range", `${label} exceeds ${UQS_LIMITS.maxSymbolicCharacters} characters.`);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) throw new SymbolicFailure("syntax", `${label} contains control characters.`);
  if (/\b(?:eval|Function|require|import|process|__proto__|prototype|constructor|globalThis|window|document|fetch|XMLHttpRequest)\b/i.test(value) || value.includes("`")) {
    throw new SymbolicFailure("unsafe", `${label} contains a disallowed executable-looking token.`);
  }
  return value;
}

function parseExpression(text: string, label = "expression"): Expression {
  const value = guardInput(text, label);
  try {
    const parsed = computeEngine.parse(value, { strict: false });
    if (!parsed) throw new SymbolicFailure("syntax", `${label} could not be parsed by the symbolic adapter.`);
    if (parsed.errors.length > 0) {
      throw new SymbolicFailure("syntax", `${label} could not be parsed by the symbolic adapter: ${parsed.errors.map((error) => String(error)).join("; ")}`);
    }
    return parsed;
  } catch (error) {
    if (error instanceof SymbolicFailure) throw error;
    throw new SymbolicFailure("syntax", error instanceof Error ? error.message : `${label} could not be parsed.`);
  }
}

function splitTopLevelRelation(text: string, relation: string): { left: string; right: string } | null {
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") depth -= 1;
    if (depth === 0 && text.startsWith(relation, index)) {
      const left = text.slice(0, index).trim();
      const right = text.slice(index + relation.length).trim();
      if (left && right) return { left, right };
    }
  }
  return null;
}

function equationSides(text: string): { lhs: Expression; rhs: Expression } {
  const split = splitTopLevelRelation(text, "=");
  if (!split) return { lhs: parseExpression(text), rhs: computeEngine.box(0) };
  return { lhs: parseExpression(split.left, "left-hand side"), rhs: parseExpression(split.right, "right-hand side") };
}

// Read the noncanonical tree before cancellation removes denominator factors.
function originalDenominators(text: string): Expression[] {
  const tree = computeEngine.parse(text, { strict: false, form: "raw" })?.json;
  const denominators: Expression[] = [];
  const visit = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    if (node[0] === "Divide" && node.length === 3) {
      denominators.push(computeEngine.box(node[2] as Parameters<ComputeEngine["box"]>[0]));
    } else if (node[0] === "Power" && typeof node[2] === "number" && node[2] < 0) {
      denominators.push(computeEngine.box(node[1] as Parameters<ComputeEngine["box"]>[0]));
    }
    for (const child of node.slice(1)) visit(child);
  };
  visit(tree);
  return [...new Map(denominators.map((denominator) => [plain(denominator), denominator])).values()];
}

function domainConditions(denominators: readonly Expression[]): string[] {
  return denominators.map((denominator) => `${plain(denominator)} != 0`);
}

function excludedAt(denominators: readonly Expression[], variable: string, root: Expression): boolean {
  return denominators.some((denominator) => {
    const substituted = denominator.subs({ [variable]: root }).evaluate().simplify();
    return plain(substituted) === "0" || expressionNumericValue(substituted) === 0;
  });
}

function plain(expr: Expression): string {
  return String(expr).replace(/\s+/g, " ").trim();
}

function latex(expr: Expression): string {
  return expr.latex ?? plain(expr);
}

function collectVariables(expressions: readonly Expression[], exclude: readonly string[] = []): string[] {
  const names = new Set<string>();
  for (const expression of expressions) {
    let free: readonly string[] = [];
    try { free = expression.freeVariables; } catch { free = []; }
    for (const name of free) {
      if (!exclude.includes(name)) names.add(name);
    }
  }
  return [...names].filter((name) => !["e", "pi", "Pi", "ExponentialE", "ImaginaryUnit"].includes(name));
}

function sampleAssignments(variables: readonly string[], index: number): Record<string, number> {
  return Object.fromEntries(variables.map((variable, offset) => [variable.toUpperCase(), SAMPLE_POINTS[(index + offset * 2) % SAMPLE_POINTS.length]]));
}

function evaluateNumeric(expression: Expression, variables: Record<string, number>): number | null {
  const text = plain(expression);
  if (text.length > UQS_LIMITS.maxSymbolicCharacters * 2) return null;
  const result = evaluateScientificExpression(text, "RAD", {
    variables: Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, { value, exact: null }])),
  });
  return result.ok ? result.value : null;
}

function numericExpressionValue(text: string, variables: Record<string, number> = {}): number | null {
  const normalized = text.trim();
  if (!normalized) return null;
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)) {
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
  }
  const result = evaluateScientificExpression(normalized, "RAD", {
    variables: Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, { value, exact: null }])),
  });
  if (result.ok) return result.value;
  try {
    const parsed = parseExpression(normalized);
    return evaluateNumeric(parsed, Object.fromEntries(Object.entries(variables).map(([key, value]) => [key.toUpperCase(), value])));
  } catch {
    return null;
  }
}

function toBoxedNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object") {
    const candidate = value as { re?: unknown; toString?: () => string };
    if (typeof candidate.re === "number" && Number.isFinite(candidate.re)) return candidate.re;
    if (typeof candidate.toString === "function") {
      const parsed = Number(candidate.toString());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function readExpressionNumericValue(expr: Expression): number | null {
  try {
    const candidate = expr as unknown as { numericValue?: unknown; toNumericValue?: () => unknown };
    const direct = toBoxedNumber(candidate.numericValue);
    if (direct !== null) return direct;
    if (typeof candidate.toNumericValue === "function") {
      const viaMethod = toBoxedNumber(candidate.toNumericValue());
      if (viaMethod !== null) return viaMethod;
    }
    const parsed = Number(plain(expr));
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function expressionNumericValue(expr: Expression): number | null {
  const direct = evaluateNumeric(expr, {});
  if (direct !== null) return direct;
  try {
    const evaluated = expr.N();
    const numeric = readExpressionNumericValue(evaluated);
    if (numeric !== null) return numeric;
    const parsed = Number(plain(evaluated));
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function verifyEquivalence(original: Expression, result: Expression, description: string): VerificationResult {
  const variables = collectVariables([original, result]);
  if (variables.length > 3) {
    return {
      verified: false,
      method: "Independent deterministic-point evaluation using the admitted scientific-expression engine (not Compute Engine)",
      details: [`Original: ${plain(original)}; result: ${plain(result)}.`],
      unavailableReason: "More than three free variables are present; bounded independent sampling was not attempted.",
    };
  }
  let compared = 0;
  const details: string[] = [];
  for (let index = 0; index < SAMPLE_POINTS.length && compared < 4; index++) {
    const assignments = sampleAssignments(variables, index);
    const left = evaluateNumeric(original, assignments);
    const right = evaluateNumeric(result, assignments);
    if (left === null || right === null) continue;
    compared += 1;
    const difference = Math.abs(left - right);
    const tolerance = 1e-7 * Math.max(1, Math.abs(left), Math.abs(right));
    if (difference > tolerance) {
      return {
        verified: false,
        method: `Independent deterministic-point evaluation (${description}) using scientific-expression engine`,
        details: [
          `At ${JSON.stringify(assignments)}: original = ${left}, result = ${right}, difference = ${difference}.`,
          `Tolerance = ${tolerance}.`,
        ],
        unavailableReason: "Independent point evaluation disagreed between the original and transformed expressions.",
      };
    }
    details.push(`At ${JSON.stringify(assignments)}: original ≈ ${left}, result ≈ ${right}, difference = ${difference.toExponential(3)}.`);
  }
  if (compared < 2) {
    return {
      verified: false,
      method: `Independent deterministic-point evaluation (${description}) using scientific-expression engine`,
      details,
      unavailableReason: "Fewer than two deterministic sample points could be evaluated independently (domain restrictions or unsupported notation).",
    };
  }
  return { verified: true, method: `Independent deterministic-point evaluation (${description}) using admitted scientific-expression engine`, details };
}

function verifyDerivative(original: Expression, candidate: Expression, variable: string): VerificationResult {
  const variables = [...new Set([...collectVariables([original, candidate]), variable])];
  if (variables.length > 3) {
    return {
      verified: false,
      method: "Independent central finite-difference comparison using admitted scientific-expression engine",
      details: [`Differentiating ${plain(original)} with respect to ${variable} gives ${plain(candidate)}.`],
      unavailableReason: "More than three free variables are present; bounded sampling was not attempted.",
    };
  }
  let compared = 0;
  const details: string[] = [];
  for (let index = 0; index < SAMPLE_POINTS.length && compared < 4; index++) {
    const assignments = sampleAssignments(variables, index);
    const x = assignments[variable.toUpperCase()] ?? 0;
    const h = 1e-5 * (1 + Math.abs(x));
    const center = evaluateNumeric(original, assignments);
    const plus = evaluateNumeric(original, { ...assignments, [variable.toUpperCase()]: x + h });
    const minus = evaluateNumeric(original, { ...assignments, [variable.toUpperCase()]: x - h });
    const candidateValue = evaluateNumeric(candidate, assignments);
    if (center === null || plus === null || minus === null || candidateValue === null) continue;
    const finiteDifference = (plus - minus) / (2 * h);
    compared += 1;
    const difference = Math.abs(finiteDifference - candidateValue);
    const tolerance = 1e-4 * Math.max(1, Math.abs(finiteDifference), Math.abs(candidateValue));
    if (difference > tolerance) {
      return {
        verified: false,
        method: "Independent central finite-difference comparison using admitted scientific-expression engine",
        details: [
          `At ${JSON.stringify(assignments)}: finite difference = ${finiteDifference}, candidate derivative = ${candidateValue}, difference = ${difference}.`,
          `Tolerance = ${tolerance}.`,
        ],
        unavailableReason: "Independent finite-difference check disagreed with the symbolic derivative.",
      };
    }
    details.push(`At ${JSON.stringify(assignments)}: finite difference ≈ ${finiteDifference}, symbolic derivative ≈ ${candidateValue}, difference = ${difference.toExponential(3)}.`);
  }
  if (compared < 2) {
    return {
      verified: false,
      method: "Independent central finite-difference comparison using admitted scientific-expression engine",
      details,
      unavailableReason: "Fewer than two points could be evaluated independently; derivative remains verification-flagged.",
    };
  }
  return { verified: true, method: "Independent central finite-difference comparison using admitted scientific-expression engine (not Compute Engine)", details };
}

function verifyDefiniteIntegral(integrand: Expression, variable: string, lower: number, upper: number, reported: number): VerificationResult {
  const variables = collectVariables([integrand], [variable]);
  const assignments = sampleAssignments(variables, 1);
  if (variables.length > 2) {
    return { verified: false, method: "Independent Simpson numerical integration using admitted scientific-expression engine", details: ["Definite integral result obtained symbolically."], unavailableReason: "Too many free parameters for bounded independent numerical integration." };
  }
  const steps = 200;
  const h = (upper - lower) / steps;
  let sum = 0;
  let valid = 0;
  for (let index = 0; index <= steps; index++) {
    const x = lower + index * h;
    const value = evaluateNumeric(integrand, { ...assignments, [variable.toUpperCase()]: x });
    if (value === null) { valid = -1; break; }
    valid += 1;
    const weight = index === 0 || index === steps ? 1 : index % 2 === 1 ? 4 : 2;
    sum += weight * value;
  }
  if (valid < 0) {
    return { verified: false, method: "Independent Simpson numerical integration using admitted scientific-expression engine", details: ["Symbolic definite integral evaluated."], unavailableReason: "Integrand could not be evaluated at all Simpson nodes independently." };
  }
  const numerical = (h / 3) * sum;
  const difference = Math.abs(numerical - reported);
  const tolerance = 1e-3 * Math.max(1, Math.abs(numerical), Math.abs(reported));
  const ok = difference <= tolerance;
  return {
    verified: ok,
    method: "Independent Simpson numerical integration using admitted scientific-expression engine (not Compute Engine)",
    details: [
      `Symbolic definite integral = ${reported}.`,
      `Independent Simpson rule (${steps} subintervals) = ${numerical}.`,
      `Absolute difference = ${difference.toExponential(3)}; tolerance = ${tolerance.toExponential(3)}.`,
    ],
    ...(ok ? {} : { unavailableReason: "Independent numerical integration disagreed with the symbolic definite integral within tolerance." }),
  };
}

function verifyLimit(original: Expression, variable: string, point: number, reported: number): VerificationResult {
  const variables = collectVariables([original], [variable]);
  if (variables.length > 2) {
    return { verified: false, method: "Independent approach check using admitted scientific-expression engine", details: ["Symbolic limit computed."], unavailableReason: "Too many free parameters for bounded independent limit sampling." };
  }
  const assignments = sampleAssignments(variables, 2);
  const epsilon = 1e-4;
  const left = evaluateNumeric(original, { ...assignments, [variable.toUpperCase()]: point - epsilon });
  const right = evaluateNumeric(original, { ...assignments, [variable.toUpperCase()]: point + epsilon });
  if (left === null || right === null) {
    return { verified: false, method: "Independent approach check using admitted scientific-expression engine", details: ["Symbolic limit computed."], unavailableReason: "Original expression could not be evaluated near the limit point independently." };
  }
  const tolerance = 5e-3 * Math.max(1, Math.abs(reported));
  const leftDiff = Math.abs(left - reported);
  const rightDiff = Math.abs(right - reported);
  const ok = leftDiff <= tolerance && rightDiff <= tolerance;
  return {
    verified: ok,
    method: "Independent two-sided approach check (ε = 1e-4) using admitted scientific-expression engine",
    details: [
      `Symbolic limit = ${reported}.`,
      `f(point − ε) ≈ ${left}; f(point + ε) ≈ ${right}; maximum difference = ${Math.max(leftDiff, rightDiff).toExponential(3)}.`,
      `Tolerance = ${tolerance.toExponential(3)}.`,
    ],
    ...(ok ? {} : { unavailableReason: "Approach samples did not agree with the symbolic limit within tolerance." }),
  };
}

function rootNumericValue(root: Expression, assignments: Record<string, number> = {}): number | null {
  const direct = numericExpressionValue(plain(root), assignments);
  if (direct !== null) return direct;
  try {
    const evaluated = root.N();
    const numeric = readExpressionNumericValue(evaluated);
    if (numeric !== null) return numeric;
    return numericExpressionValue(plain(evaluated), assignments);
  } catch {
    return null;
  }
}

function verifyRoots(lhs: Expression, rhs: Expression, variable: string, roots: readonly Expression[]): VerificationResult {
  const variables = collectVariables([lhs, rhs, ...roots], [variable]);
  if (variables.length > 2) {
    return { verified: false, method: "Independent residual substitution using admitted scientific-expression engine", details: ["Symbolic roots obtained."], unavailableReason: "Too many free parameters for bounded residual verification." };
  }
  const assignments = sampleAssignments(variables, 0);
  const details: string[] = [];
  let checked = 0;
  for (const root of roots) {
    const rootValue = rootNumericValue(root, assignments);
    if (rootValue === null) continue;
    const valueAssignments = { ...assignments, [variable.toUpperCase()]: rootValue };
    const left = evaluateNumeric(lhs, valueAssignments);
    const right = evaluateNumeric(rhs, valueAssignments);
    if (left === null || right === null) continue;
    checked += 1;
    const residual = Math.abs(left - right);
    const tolerance = 1e-6 * Math.max(1, Math.abs(left), Math.abs(right));
    details.push(`${variable} ≈ ${rootValue}: left ≈ ${left}, right ≈ ${right}, residual = ${residual.toExponential(3)} (tolerance ${tolerance.toExponential(3)}).`);
    if (residual > tolerance) {
      return {
        verified: false,
        method: "Independent residual substitution using admitted scientific-expression engine (not Compute Engine)",
        details,
        unavailableReason: "Independent substitution residual exceeded tolerance for at least one root.",
      };
    }
  }
  if (checked === 0) {
    return {
      verified: false,
      method: "Independent residual substitution using admitted scientific-expression engine",
      details,
      unavailableReason: "No returned root could be numerically substituted independently.",
    };
  }
  return { verified: true, method: "Independent residual substitution using admitted scientific-expression engine (not Compute Engine)", details };
}

function verifyStationaryPoints(original: Expression, variable: string, roots: readonly Expression[]): VerificationResult {
  const variables = [...new Set([...collectVariables([original]), variable])];
  if (variables.length > 3) {
    return { verified: false, method: "Independent central finite-difference check of stationary points", details: ["Symbolic stationary points obtained."], unavailableReason: "Too many free variables for bounded verification." };
  }
  const assignments = sampleAssignments(variables, 0);
  const details: string[] = [];
  let checked = 0;
  for (const root of roots) {
    const value = rootNumericValue(root, assignments);
    if (value === null) continue;
    const h = 1e-5 * (1 + Math.abs(value));
    const plus = evaluateNumeric(original, { ...assignments, [variable.toUpperCase()]: value + h });
    const minus = evaluateNumeric(original, { ...assignments, [variable.toUpperCase()]: value - h });
    if (plus === null || minus === null) continue;
    const derivative = (plus - minus) / (2 * h);
    checked += 1;
    const tolerance = 5e-3 * Math.max(1, Math.abs(plus), Math.abs(minus));
    details.push(`${variable} ≈ ${value}: independent central-difference derivative ≈ ${derivative}.`);
    if (Math.abs(derivative) > tolerance) {
      return { verified: false, method: "Independent central finite-difference check of stationary points", details, unavailableReason: "Independent derivative estimate was not near zero at a returned stationary point." };
    }
  }
  if (!checked) {
    return { verified: false, method: "Independent central finite-difference check of stationary points", details, unavailableReason: "No stationary point could be independently evaluated." };
  }
  return { verified: true, method: "Independent central finite-difference check of stationary points using scientific-expression engine", details };
}

function verifyInequality(originalText: string, variable: string, relation: string, rootValue: number, solutionSide: "less" | "greater"): VerificationResult {
  const lower = rootValue - 1.25;
  const upper = rootValue + 1.75;
  const evaluateTruth = (x: number): boolean | null => {
    const lhsSplit = splitTopLevelRelation(originalText, relation);
    if (!lhsSplit) return null;
    const lhs = parseExpression(lhsSplit.left, "left-hand side");
    const rhs = parseExpression(lhsSplit.right, "right-hand side");
    const left = evaluateNumeric(lhs, { [variable.toUpperCase()]: x });
    const right = evaluateNumeric(rhs, { [variable.toUpperCase()]: x });
    if (left === null || right === null) return null;
    if (relation === "<") return left < right;
    if (relation === "<=") return left <= right;
    if (relation === ">") return left > right;
    return left >= right;
  };
  const truePoint = solutionSide === "less" ? lower : upper;
  const falsePoint = solutionSide === "less" ? upper : lower;
  const trueCheck = evaluateTruth(truePoint);
  const falseCheck = evaluateTruth(falsePoint);
  const ok = trueCheck === true && falseCheck === false;
  return {
    verified: ok,
    method: "Independent sample-point truth check using admitted scientific-expression engine",
    details: [
      `Linear inequality solution x ${solutionSide === "less" ? "<" : ">"} ${rootValue} (plus equality only when the original relation is inclusive).`,
      `Test at x = ${truePoint}: inequality is ${trueCheck === null ? "undefined" : trueCheck ? "true" : "false"} (expected true).`,
      `Test at x = ${falsePoint}: inequality is ${falseCheck === null ? "undefined" : falseCheck ? "true" : "false"} (expected false).`,
    ],
    ...(ok ? {} : { unavailableReason: "Independent sample-point verification did not confirm the derived linear inequality region." }),
  };
}

function numericScalar(text: string, label: string): number {
  const parsed = parseExpression(text, label);
  const value = expressionNumericValue(parsed);
  if (value === null || !Number.isFinite(value)) throw new SymbolicFailure("syntax", `${label} must evaluate to a finite scalar value.`);
  return value;
}

export function executeSymbolicOperation(operationId: string, operation: SymbolicOperation): EngineExecution {
  if (operation.operation === "trig-equation") return solveTrigEquation(operationId, operation);
  const steps: string[] = ["Route the request through the bounded CortexJS Compute Engine 0.173.0 symbolic adapter."];
  try {
    const rawExpression = guardInput(operation.expression, "expression");
    const variable = operation.variable?.trim() || undefined;
    let result: Expression;
    let answerText: string;
    let answerLatex: string;
    let verification: VerificationResult;
    let valueText: string | undefined;

    if (operation.operation === "simplify") {
      const denominators = originalDenominators(rawExpression);
      const source = parseExpression(rawExpression);
      result = source.simplify();
      answerText = plain(result);
      answerLatex = latex(result);
      steps.push(`Original expression: ${plain(source)}.`);
      steps.push(`Computed engine simplification: ${answerText}.`);
      if (denominators.length) {
        const conditions = domainConditions(denominators).join(" and ");
        answerText += ` (where ${conditions})`;
        steps.push(`Retain the original domain: ${conditions}.`);
      }
      verification = verifyEquivalence(source, result, "simplification equivalence");
    } else if (operation.operation === "expand") {
      const source = parseExpression(rawExpression);
      result = expand(source);
      answerText = plain(result);
      answerLatex = latex(result);
      steps.push(`Original expression: ${plain(source)}.`);
      steps.push(`Computed engine expansion: ${answerText}.`);
      verification = verifyEquivalence(source, result, "expansion equivalence");
    } else if (operation.operation === "factor") {
      const source = parseExpression(rawExpression);
      result = factor(source);
      answerText = plain(result);
      answerLatex = latex(result);
      steps.push(`Original expression: ${plain(source)}.`);
      steps.push(`Computed engine factorization: ${answerText}.`);
      verification = verifyEquivalence(source, result, "factorization equivalence");
    } else if (operation.operation === "vertex") {
      const source = parseExpression(rawExpression);
      const v = variable ?? collectVariables([source])[0];
      const coefficients = v ? source.polynomialCoefficients(v) : null;
      if (!v || !coefficients || coefficients.length !== 3) throw new SymbolicFailure("unsupported-vertex", "A quadratic in one variable with numeric coefficients is required.", true);
      const [a, b, c] = coefficients.map(expressionNumericValue);
      if (a === null || b === null || c === null || a === 0) throw new SymbolicFailure("unsupported-vertex", "Finite quadratic coefficients are required.", true);
      const x = computeEngine.box(["Divide", ["Negate", coefficients[1]], ["Multiply", 2, coefficients[0]]]).evaluate().simplify();
      const y = source.subs({ [v]: x }).evaluate().simplify();
      answerText = "(" + plain(x) + ", " + plain(y) + ")";
      answerLatex = "\\left(" + latex(x) + ", " + latex(y) + "\\right)";
      steps.push("For ax²+bx+c, the vertex occurs at x = -b/(2a).");
      steps.push("Substitute x = " + plain(x) + " into the function to obtain y = " + plain(y) + ".");
      const x0 = expressionNumericValue(x), y0 = expressionNumericValue(y);
      const left = x0 === null ? null : evaluateNumeric(source, { [v.toUpperCase()]: x0 - 1 });
      const right = x0 === null ? null : evaluateNumeric(source, { [v.toUpperCase()]: x0 + 1 });
      const verified = left !== null && right !== null && y0 !== null &&
        Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right)) &&
        Math.abs((left + right) / 2 - a - y0) <= 1e-9 * Math.max(1, Math.abs(y0), Math.abs(a));
      verification = { verified, method: "Independent quadratic symmetry and value check", details: ["Check equal values one unit either side and their displacement from the vertex."] };
    } else if (operation.operation === "tangent-line" || operation.operation === "normal-line") {
      if (!variable || operation.point === undefined) throw new SymbolicFailure("syntax", "A variable and point are required.");
      const source = parseExpression(rawExpression);
      const point = parseExpression(operation.point, "point");
      const x0 = expressionNumericValue(point);
      const yExpr = source.subs({ [variable]: point }).evaluate().simplify();
      const derivative = computeEngine.box(["D", source, variable]).evaluate().simplify();
      const slope = derivative.subs({ [variable]: point }).evaluate().simplify();
      const y0 = expressionNumericValue(yExpr), m = expressionNumericValue(slope);
      if (x0 === null || y0 === null || m === null) throw new SymbolicFailure("domain", "The function and derivative must be finite and real at the specified point.");
      const normal = operation.operation === "normal-line";
      const lineSlope = normal && m !== 0 ? computeEngine.box(["Divide", -1, slope]).evaluate().simplify() : slope;
      answerText = normal && m === 0 ? `${variable} = ${plain(point)}`
        : `y - (${plain(yExpr)}) = (${plain(lineSlope)})(${variable} - (${plain(point)}))`;
      answerLatex = answerText;
      steps.push(`At ${variable} = ${plain(point)}, the point is (${plain(point)}, ${plain(yExpr)}).`);
      steps.push(`Differentiate: f'(${variable}) = ${plain(derivative)}; tangent slope = ${plain(slope)}.`);
      if (normal) steps.push(m === 0 ? "A horizontal tangent has a vertical normal." : `Normal slope is the negative reciprocal: ${plain(lineSlope)}.`);
      const h = 1e-5 * Math.max(1, Math.abs(x0));
      const plus = evaluateNumeric(source, { [variable.toUpperCase()]: x0 + h });
      const minus = evaluateNumeric(source, { [variable.toUpperCase()]: x0 - h });
      const estimate = plus === null || minus === null ? null : (plus - minus) / (2 * h);
      const verified = estimate !== null && Math.abs(estimate - m) <= 1e-4 * Math.max(1, Math.abs(m));
      verification = { verified, method: "Independent central-difference slope check", details: [`Symbolic slope ${m}; finite difference ${estimate ?? "unavailable"}.`],
        ...(verified ? {} : { unavailableReason: "Finite-difference verification did not confirm the symbolic slope." }) };
    } else if (operation.operation === "derivative" || operation.operation === "partial-derivative") {
      const source = parseExpression(rawExpression);
      const derivativeVariable = variable ?? collectVariables([source])[0];
      if (!derivativeVariable) throw new SymbolicFailure("syntax", "A derivative variable is required when the expression has no free variable.");
      const derivativeRaw = computeEngine.box(["D", source, derivativeVariable]).evaluate();
      result = derivativeRaw.simplify();
      steps.push(`Differentiate ${plain(source)} with respect to ${derivativeVariable}.`);
      steps.push(`Raw derivative: ${plain(derivativeRaw)}; simplified derivative: ${plain(result)}.`);
      if (plain(result) === plain(source) || /^operatorname\{D\}/.test(result.latex ?? "") || /D\s*\(/.test(plain(result))) {
        throw new SymbolicFailure("unsupported-symbolic-operation", "The compute engine did not reduce this derivative to an explicit derivative expression.");
      }
      answerText = plain(result);
      answerLatex = latex(result);
      verification = verifyDerivative(source, result, derivativeVariable);
    } else if (operation.operation === "integral") {
      const source = parseExpression(rawExpression);
      const integrationVariable = variable ?? collectVariables([source])[0];
      if (!integrationVariable) throw new SymbolicFailure("syntax", "An integration variable is required when the integrand has no free variable.");
      result = computeEngine.box(["Integrate", source, integrationVariable]).evaluate();
      if (result.operator === "Integrate" || (result.latex ?? "").trim().startsWith("\\int") && plain(result).includes("Integrate")) {
        throw new SymbolicFailure("unsupported-integration", "The compute engine returned an unevaluated integral form instead of an antiderivative.");
      }
      steps.push(`Integrate ${plain(source)} with respect to ${integrationVariable}.`);
      steps.push(`Antiderivative: ${plain(result)} (integration constant C is omitted by convention).`);
      answerText = `${plain(result)} + C`;
      answerLatex = `${latex(result)} + C`;
      verification = verifyDerivative(result, source, integrationVariable);
    } else if (operation.operation === "definite-integral") {
      const source = parseExpression(rawExpression);
      const integrationVariable = variable ?? collectVariables([source])[0];
      if (!integrationVariable) throw new SymbolicFailure("syntax", "A definite integral requires an integration variable.");
      if (!operation.lower?.trim() || !operation.upper?.trim()) throw new SymbolicFailure("syntax", "Definite integration requires lower and upper bounds.");
      const lowerExpr = parseExpression(operation.lower, "lower bound");
      const upperExpr = parseExpression(operation.upper, "upper bound");
      const lowerValue = expressionNumericValue(lowerExpr);
      const upperValue = expressionNumericValue(upperExpr);
      if (lowerValue === null || upperValue === null) throw new SymbolicFailure("syntax", "Integration bounds must evaluate to finite scalars.");
      result = computeEngine.box(["Integrate", source, integrationVariable, lowerExpr, upperExpr]).evaluate();
      if (result.operator === "Integrate") {
        throw new SymbolicFailure("unsupported-integration", "The compute engine could not evaluate this definite integral symbolically or numerically.");
      }
      const reported = expressionNumericValue(result);
      if (reported === null) throw new SymbolicFailure("unsupported-integration", "The computed definite integral did not evaluate to a finite numeric scalar.");
      steps.push(`Evaluate the definite integral of ${plain(source)} with respect to ${integrationVariable} from ${operation.lower} to ${operation.upper}.`);
      steps.push(`Compute Engine result: ${plain(result)} ≈ ${reported}.`);
      answerText = plain(result);
      answerLatex = latex(result);
      verification = verifyDefiniteIntegral(source, integrationVariable, lowerValue, upperValue, reported);
    } else if (operation.operation === "limit") {
      const source = parseExpression(rawExpression);
      const limitVariable = variable ?? collectVariables([source])[0];
      if (!limitVariable) throw new SymbolicFailure("syntax", "A limit requires a variable.");
      if (!operation.point?.trim()) throw new SymbolicFailure("syntax", "A limit requires a finite approach point.");
      if (operation.direction === "left" || operation.direction === "right") {
        return unsupported(operationId, "one-sided symbolic limits", "unsupported-one-sided-limit", "The bounded adapter supports two-sided limits; one-sided direction was requested and is reported as unsupported rather than inferred.", steps);
      }
      const atInfinity = /^(?:infinity|inf|∞)$/i.test(operation.point);
      const pointValue = atInfinity ? null : numericScalar(operation.point, "limit point");
      const pointExpr = atInfinity ? computeEngine.box("PositiveInfinity") : parseExpression(operation.point, "limit point");
      result = computeEngine.box(["Limit", source, limitVariable, pointExpr]).evaluate();
      if (result.operator === "Limit") {
        throw new SymbolicFailure("unsupported-limit", "The compute engine returned an unevaluated limit form.");
      }
      const reported = expressionNumericValue(result);
      steps.push(`Compute the two-sided limit of ${plain(source)} as ${limitVariable} → ${operation.point}.`);
      steps.push(`Compute Engine limit result: ${plain(result)}.`);
      answerText = plain(result);
      answerLatex = latex(result);
      verification = reported === null || !Number.isFinite(reported)
        ? {
            verified: false,
            method: "Independent approach check using admitted scientific-expression engine",
            details: [`Symbolic limit = ${plain(result)}.`],
            unavailableReason: "Limit result is not a finite real scalar that can be checked by bounded two-sided approach sampling.",
          }
        : atInfinity
          ? (() => {
              const samples = [1e4, 1e5, 1e6].map((x) => evaluateNumeric(source, { [limitVariable.toUpperCase()]: x }));
              const tolerance = 1e-3 * Math.max(1, Math.abs(reported));
              const verified = samples.every((value) => value !== null && Math.abs(value - reported) <= tolerance);
              return { verified, method: "Independent large-argument sampling", details: ["Samples at 10⁴, 10⁵, 10⁶: " + samples.join(", ") + "."],
                ...(verified ? {} : { unavailableReason: "Finite samples do not establish the limit." }) };
            })()
          : verifyLimit(source, limitVariable, pointValue!, reported);
    } else if (operation.operation === "solve" || operation.operation === "rearrange") {
      const solveVariable = variable ?? "x";
      const denominators = originalDenominators(rawExpression);
      const { lhs, rhs } = equationSides(rawExpression);
      const difference = computeEngine.box(["Subtract", lhs, rhs]);
      // Clear denominators only after recording their original zero exclusions.
      const combined = denominators.length ? computeEngine.box(["Together", difference]).evaluate() : difference;
      const numerator = combined.operator === "Divide" ? computeEngine.box((combined.json as readonly unknown[])[1] as Parameters<ComputeEngine["box"]>[0]) : combined;
      const equation = computeEngine.box(["Equal", numerator, 0]);
      const conditions = domainConditions(denominators);
      if (denominators.some((denominator) => plain(denominator) === "0")) {
        throw new SymbolicFailure("domain", "An original denominator is zero.");
      }
      if (plain(numerator.simplify()) === "0") {
        answerText = conditions.length ? `All real ${solveVariable} where ${conditions.join(" and ")}` : "All real numbers";
        answerLatex = answerText;
        steps.push(`Both sides agree on the original domain: ${conditions.join(" and ") || "all real numbers"}.`);
        verification = { verified: false, method: "Symbolic identity on original domain", details: steps.slice(1), unavailableReason: "Independent identity verification was not performed." };
        return { ok: true, engineId: "symbolic-compute-engine", operationId, answer: { text: answerText, latex: answerLatex, representation: "Symbolic identity on original domain" }, steps, verification };
      }
      const constantDifference = expressionNumericValue(numerator);
      if (!collectVariables([numerator]).length && constantDifference !== null && constantDifference !== 0) {
        return { ok: true, engineId: "symbolic-compute-engine", operationId,
          answer: { text: "No real solution", latex: "\\varnothing", representation: "Constant contradiction" },
          steps: [...steps, `The equation reduces to ${constantDifference} = 0, which is false.`],
          verification: { verified: true, method: "Independent constant contradiction", details: [`Nonzero constant ${constantDifference} cannot equal zero.`] } };
      }
      const solutions = equation.solve(solveVariable);
      if (!solutions || !Array.isArray(solutions) || solutions.length === 0) {
        return unsupported(operationId, `${operation.operation === "rearrange" ? "equation rearrangement" : "symbolic equation solving"} for the requested expression`, "unsupported-symbolic-solve", `The compute engine did not return explicit solutions for ${rawExpression} in ${solveVariable}. No complete root set or rearrangement is fabricated.`, steps);
      }
      const candidates = (solutions as unknown as Expression[]).filter(Boolean);
      const roots = candidates.filter((root) => !excludedAt(denominators, solveVariable, root));
      if (candidates.length && !roots.length) {
        answerText = "No solution in the original domain";
        answerLatex = "\\varnothing";
        steps.push(`Discard candidates excluded by ${conditions.join(" and ")}.`);
        verification = { verified: false, method: "Original denominator exclusion", details: steps.slice(1), unavailableReason: "No admissible root remains for independent substitution." };
        return { ok: true, engineId: "symbolic-compute-engine", operationId, answer: { text: answerText, latex: answerLatex, representation: "Original denominator exclusion" }, steps, verification };
      }
      if (conditions.length) steps.push(`Original domain: ${conditions.join(" and ")}. Discarded ${candidates.length - roots.length} excluded candidates.`);
      if (!roots.length) {
        return unsupported(operationId, `${operation.operation === "rearrange" ? "equation rearrangement" : "symbolic equation solving"} for the requested expression`, "unsupported-symbolic-solve", `The compute engine did not return explicit solutions for ${rawExpression} in ${solveVariable}. No complete root set or rearrangement is fabricated.`, steps);
      }
      steps.push(`${operation.operation === "rearrange" ? "Rearrange " : "Solve "}${plain(lhs)} = ${plain(rhs)} for ${solveVariable}.`);
      steps.push(`Compute Engine solution${roots.length === 1 ? "" : "s"}: ${roots.map((root) => `${solveVariable} = ${plain(root)}`).join("; ")}.`);
      answerText = roots.map((root) => `${solveVariable} = ${plain(root)}`).join("; ");
      answerLatex = roots.map((root) => `${solveVariable} = ${latex(root)}`).join(", \\quad ");
      verification = verifyRoots(lhs, rhs, solveVariable, roots);
      const only = roots.length === 1 ? rootNumericValue(roots[0]) : null;
      if (only !== null) valueText = String(only);
    } else if (operation.operation === "stationary-points") {
      const source = parseExpression(rawExpression);
      const pointVariable = variable ?? collectVariables([source])[0];
      if (!pointVariable) throw new SymbolicFailure("syntax", "Stationary points require a free variable.");
      const derivative = computeEngine.box(["D", source, pointVariable]).evaluate().simplify();
      const equation = computeEngine.box(["Equal", derivative, 0]);
      const solutions = equation.solve(pointVariable);
      if (!solutions || !Array.isArray(solutions) || solutions.length === 0) {
        return unsupported(operationId, "stationary-point solving for this expression", "unsupported-stationary-points", `No explicit stationary points were returned for ${plain(source)}. No points are guessed.`, steps);
      }
      const roots = (solutions as unknown as Expression[]).filter(Boolean);
      if (!roots.length) {
        return unsupported(operationId, "stationary-point solving for this expression", "unsupported-stationary-points", `No explicit stationary points were returned for ${plain(source)}. No points are guessed.`, steps);
      }
      steps.push(`Find the derivative of ${plain(source)} with respect to ${pointVariable}: ${plain(derivative)}.`);
      steps.push(`Solve ${plain(derivative)} = 0: ${roots.map((root) => `${pointVariable} = ${plain(root)}`).join("; ")}.`);
      answerText = roots.map((root) => `${pointVariable} = ${plain(root)}`).join("; ");
      answerLatex = roots.map((root) => `${pointVariable} = ${latex(root)}`).join(", \\quad ");
      verification = verifyStationaryPoints(source, pointVariable, roots);
      const only = roots.length === 1 ? rootNumericValue(roots[0]) : null;
      if (only !== null) valueText = String(only);
    } else if (operation.operation === "inequality") {
      if (operation.relation) {
        // relation field is informational; actual relation token is parsed from the expression.
      }
      const text = rawExpression;
      const relationMatch = /(<=|>=|<|>)/.exec(text);
      if (!relationMatch) throw new SymbolicFailure("syntax", "Inequality input must contain <, <=, > or >=.");
      const relation = relationMatch[1];
      const split = splitTopLevelRelation(text, relation);
      if (!split) throw new SymbolicFailure("syntax", "Inequality could not be split into two sides.");
      const inequalityVariable = variable ?? "x";
      const lhs = parseExpression(split.left, "left-hand side");
      const rhs = parseExpression(split.right, "right-hand side");
      const difference = computeEngine.box(["Subtract", lhs, rhs]);
      const coefficients = difference.polynomialCoefficients(inequalityVariable);
      if (coefficients && coefficients.length === 3) {
        const [a, b, c] = coefficients.map(expressionNumericValue);
        if (a === null || b === null || c === null || a === 0) throw new SymbolicFailure("syntax", "Quadratic coefficients must be finite real numbers.");
        const discriminant = b * b - 4 * a * c;
        const less = relation.startsWith("<");
        const inclusive = relation.includes("=");
        const inside = (a > 0) === less;
        const root = (sign: number) => computeEngine.box(["Divide", ["Add", ["Negate", coefficients[1]], ["Multiply", sign, ["Sqrt", ["Subtract", ["Square", coefficients[1]], ["Multiply", 4, coefficients[0], coefficients[2]]]]]], ["Multiply", 2, coefficients[0]]]).evaluate().simplify();
        if (discriminant > 0) {
          const lower = root(a > 0 ? -1 : 1);
          const upper = root(a > 0 ? 1 : -1);
          answerText = inside ? `${plain(lower)} ${inclusive ? "<=" : "<"} ${inequalityVariable} ${inclusive ? "<=" : "<"} ${plain(upper)}`
            : `${inequalityVariable} ${inclusive ? "<=" : "<"} ${plain(lower)} or ${inequalityVariable} ${inclusive ? ">=" : ">"} ${plain(upper)}`;
          answerLatex = answerText;
        } else if (discriminant === 0) {
          const boundary = plain(computeEngine.box(["Divide", -b, 2 * a]).evaluate().simplify());
          answerText = inside ? (inclusive ? `${inequalityVariable} = ${boundary}` : "No real solution")
            : (inclusive ? "All real numbers" : `${inequalityVariable} != ${boundary}`);
          answerLatex = answerText;
        } else {
          answerText = inside ? "No real solution" : "All real numbers";
          answerLatex = answerText;
        }
        steps.push(`Quadratic discriminant = ${discriminant}; determine signs on the intervals separated by real roots.`);
        verification = discriminant === 0
          ? { verified: true, method: "Repeated-root quadratic sign analysis", details: [`For a repeated root, sign is constant away from x = ${plain(computeEngine.box(["Divide", -b, 2 * a]).evaluate().simplify())}; leading coefficient ${a}, relation ${relation}.`] }
          : { verified: true, method: "Quadratic sign analysis", details: [`Leading coefficient ${a}, discriminant ${discriminant}, relation ${relation}.`] };
      } else {
      if (!coefficients || coefficients.length > 2) {
        return unsupported(operationId, "nonlinear inequality solution sets", "unsupported-nonlinear-inequality", "Only linear inequalities in one variable are supported by this bounded symbolic adapter; no nonlinear solution set or domain conclusion is fabricated.", steps);
      }
      // polynomialCoefficients is ordered from highest degree downward.
      const linear = coefficients.length >= 2 ? coefficients[0] : computeEngine.box(0);
      const constant = coefficients.length >= 2 ? coefficients[1] : (coefficients[0] ?? computeEngine.box(0));
      const linearValue = expressionNumericValue(linear);
      const constantValue = expressionNumericValue(constant);
      if (linearValue === null || constantValue === null) {
        return unsupported(operationId, "inequality with symbolic parameters", "unsupported-parametric-inequality", "Inequality coefficients must be numeric for this bounded linear solver.", steps);
      }
      if (linearValue === 0) {
        const holds = relation === "<" || relation === "<=" ? constantValue < 0 || (relation === "<=" && constantValue === 0) : constantValue > 0 || (relation === ">=" && constantValue === 0);
        answerText = holds ? "All real numbers" : "No real solution";
        answerLatex = holds ? "\\mathbb{R}" : "\\varnothing";
        verification = { verified: true, method: "Independent constant-expression sign check", details: [`Difference simplifies to constant ${constantValue}; relation ${relation} is ${holds ? "always true" : "always false"}.`] };
      } else {
        const boundary = -constantValue / linearValue;
        const rootExpr = computeEngine.box(["Divide", computeEngine.box(["Negate", constant]), linear]).evaluate().simplify();
        const lessSide = relation === "<" || relation === "<=";
        const solutionSide = (linearValue > 0) === lessSide ? "less" : "greater";
        const inclusive = relation.includes("=");
        const symbol = solutionSide === "less" ? (inclusive ? "<=" : "<") : (inclusive ? ">=" : ">");
        answerText = `${inequalityVariable} ${symbol} ${plain(rootExpr)}`;
        answerLatex = `${inequalityVariable} ${solutionSide === "less" ? (inclusive ? "\\leq" : "<") : (inclusive ? "\\geq" : ">")} ${latex(rootExpr)}`;
        steps.push(`Rewrite as ${plain(difference)} ${relation} 0.`);
        steps.push(`Linear coefficient = ${linearValue}; boundary value = ${boundary}; solution set ${answerText}.`);
        verification = verifyInequality(text, inequalityVariable, relation, boundary, solutionSide);
      }
      }
    } else {
      return unsupported(operationId, `symbolic operation ${String((operation as { operation?: unknown }).operation)}`, "unsupported-symbolic-operation", "This symbolic operation is not implemented by the bounded adapter.", steps);
    }

    const answer: EngineAnswer = {
      text: answerText,
      latex: answerLatex,
      exactText: answerLatex,
      representation: "CortexJS Compute Engine 0.173.0 symbolic result (plain text plus LaTeX); exactness is result-specific and not claimed outside verified domains",
      ...(valueText !== undefined ? { valueText } : {}),
    };
    return {
      ok: true,
      engineId: "symbolic-compute-engine",
      operationId,
      answer,
      steps,
      verification,
    };
  } catch (error) {
    if (error instanceof SymbolicFailure) {
      if (error.unsupported || error.code.startsWith("unsupported-")) {
        return unsupported(operationId, "symbolic operation", error.code, error.message, steps);
      }
      return fail(operationId, error.code, error.message, steps);
    }
    return fail(operationId, "symbolic-execution-error", error instanceof Error ? error.message : "Symbolic engine execution failed.", steps);
  }
}

export function evaluateExpressionAtPoint(expressionText: string, variable: string, point: number): number | null {
  try {
    const expression = parseExpression(expressionText);
    return evaluateNumeric(expression, { [variable.toUpperCase()]: point });
  } catch {
    return null;
  }
}

export function evaluateDerivativeAtPoint(expressionText: string, variable: string, point: number): number | null {
  try {
    const expression = parseExpression(expressionText);
    const derivative = computeEngine.box(["D", expression, variable]).evaluate().simplify();
    return evaluateNumeric(derivative, { [variable.toUpperCase()]: point });
  } catch {
    return null;
  }
}
