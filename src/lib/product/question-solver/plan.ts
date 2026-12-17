import type {
  CalculationOperationRecord,
  CalculationPlan,
  EngineId,
  ExtractedFact,
  PlannedOperation,
  SubjectId,
} from "./contracts.ts";
import { SUBJECT_LABELS, UQS_LIMITS, UQS_PLAN_VERSION } from "./contracts.ts";
import { engineForOperation, getEngineDescriptor } from "./engines.ts";
import type { IntentClassification } from "./intent.ts";
import { getKnowledgeFormula } from "./formula-knowledge.ts";

export type PlanBuildInput = {
  originalQuestion: string;
  normalizedQuestion: string;
  classification: IntentClassification;
  operations: PlannedOperation[];
  knownQuantities: ExtractedFact[];
  assumptions: string[];
  unitsAndCurrencies?: string[];
  equations?: string[];
  requestedUnknowns?: string[];
  missingInformation?: string[];
  precisionAndRounding?: string;
  verificationRequirements?: string[];
  intermediateResults?: string[];
  operationRecords?: CalculationOperationRecord[];
  resultStatus?: CalculationPlan["resultStatus"];
  selectedMethodOverride?: string;
  candidateMethodsOverride?: string[];
};

const ENGINE_FOR_KIND: Record<PlannedOperation["kind"], EngineId> = {
  "evaluate-expression": "scientific-expression",
  "solve-equation": "equation-solver",
  "solve-system": "simultaneous-solver",
  "substitute": "substitution",
  "complex": "complex",
  "matrix": "matrix",
  "vector": "vector",
  "conversion": "conversions",
  "formula": "knowledge-formula",
  "decimal": "decimal-high-precision",
  "symbolic": "symbolic-compute-engine",
};

const CANDIDATES_BY_KIND: Record<string, readonly string[]> = {
  "evaluate-expression": ["Scientific expression evaluator (exact rational when possible)", "Separate bounded arithmetic parser for independent check"],
  "solve-equation": ["Exact-rational polynomial reduction with linear/quadratic roots", "Substitution verification of roots"],
  "solve-system": ["Exact-rational Gaussian elimination for linear systems", "Substitution verification in every equation"],
  "substitute": ["Admitted substitution engine", "Numeric re-substitution verification"],
  "complex": ["Admitted complex arithmetic engine", "Exact-component and polar round-trip verification"],
  "matrix": ["Exact-rational matrix linear algebra engine", "Componentwise/exact inverse and determinant verification"],
  "vector": ["Exact-rational vector linear algebra engine", "Exact identity verification"],
  "conversion": ["Admitted unit conversion catalogue engine", "Inverse conversion verification"],
  "formula": ["Deterministic keyword formula profile over admitted formula knowledge", "Independent inverse/recomposition/equilibrium/odds verification adapter"],
  "decimal": ["Decimal.js arbitrary-precision decimal adapter with explicit precision/rounding", "Independent exact-rational or scientific-expression reference comparison"],
  "symbolic": ["CortexJS Compute Engine bounded symbolic adapter", "Independent deterministic-point, finite-difference, Simpson, limit-approach, residual, or sample-point verification"],
};

const VERIFICATION_BY_KIND: Record<string, string> = {
  "evaluate-expression": "Separate bounded arithmetic parser for plain arithmetic; function-containing expressions are flagged as not independently re-evaluated.",
  "solve-equation": "Substitute every root back into the original equation and report residuals.",
  "solve-system": "Substitute the solution into every original equation and report residuals.",
  "substitute": "Check substituted expression value consistency.",
  "complex": "Exact component consistency and rectangular↔polar round-trip check.",
  "matrix": "Exact rational inverse/determinant/component checks declared by the linear algebra engine.",
  "vector": "Exact vector identity checks declared by the linear algebra engine.",
  "conversion": "Inverse conversion back to the source unit with tolerance.",
  "formula": "Per-profile inverse, recomposition, equilibrium, or odds-form independent relation; unavailable methods are flagged instead of claimed.",
  "decimal": "Compare against the independent exact-rational / scientific-expression engine reference and check rounding bounds where applicable.",
  "symbolic": "Independently verify by point equivalence, finite difference, Simpson integration, two-sided limit approach, residual substitution, or inequality sample points as applicable.",
};

function describeOperation(operation: PlannedOperation): string {
  switch (operation.kind) {
    case "evaluate-expression":
      return `Evaluate numeric/scientific expression (${operation.expression.length} characters).`;
    case "solve-equation":
      return "Solve one polynomial equation up to degree 2 exactly where possible.";
    case "solve-system":
      return "Solve simultaneous linear equations exactly in 2–4 variables.";
    case "substitute":
      return "Substitute supplied variable values into the expression.";
    case "complex":
      return "Evaluate complex arithmetic expression.";
    case "matrix":
      return `Exact matrix operation: ${operation.operation}.`;
    case "vector":
      return `Exact vector operation: ${operation.operation}.`;
    case "conversion":
      return `Convert ${operation.from} to ${operation.to}.`;
    case "formula":
      return `Apply admitted formula ${operation.formulaId}.`;
    case "decimal":
      return `High-precision decimal operation: ${operation.operation}.`;
    case "symbolic":
      return `Bounded symbolic operation: ${operation.operation}.`;
  }
}

function collectPlaceholderIds(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    for (const match of value.matchAll(/\{\{([A-Za-z0-9_-]{1,64})\}\}/g)) found.add(match[1]);
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPlaceholderIds(item, found);
    return found;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) collectPlaceholderIds(item, found);
  }
  return found;
}

function validateDependencies(operation: PlannedOperation, earlierIds: ReadonlySet<string>, issues: string[]): void {
  const dependencies = operation.dependsOn ?? [];
  if (!Array.isArray(dependencies)) {
    issues.push(`${operation.id}: dependsOn must be an array of earlier operation ids.`);
    return;
  }
  const seen = new Set<string>();
  for (const dependency of dependencies) {
    if (typeof dependency !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(dependency)) {
      issues.push(`${operation.id}: dependency id is invalid.`);
      continue;
    }
    if (seen.has(dependency)) issues.push(`${operation.id}: duplicate dependency ${dependency}.`);
    seen.add(dependency);
    if (!earlierIds.has(dependency)) issues.push(`${operation.id}: dependency ${dependency} must refer to an earlier operation id.`);
  }
  for (const placeholder of collectPlaceholderIds(operation)) {
    if (!earlierIds.has(placeholder)) issues.push(`${operation.id}: placeholder {{${placeholder}}} must reference an earlier operation id.`);
    if (!seen.has(placeholder)) issues.push(`${operation.id}: placeholder {{${placeholder}}} must be declared in dependsOn.`);
  }
}

function collectUnits(facts: readonly ExtractedFact[], currencyOverride?: string): string[] {
  const units = new Set<string>();
  for (const fact of facts) {
    if (fact.unit) units.add(fact.unit);
    if (fact.currency) units.add(fact.currency);
    if (fact.valueText) {
      for (const match of fact.valueText.matchAll(/\b(?:KES|USD|EUR|GBP|NGN|ZAR|INR|JPY|CAD|AUD)\b/g)) units.add(match[0]);
    }
  }
  if (currencyOverride) units.add(currencyOverride);
  return [...units];
}

export function buildCalculationPlan(input: PlanBuildInput): CalculationPlan {
  const { classification } = input;
  const operationRecords: CalculationOperationRecord[] = input.operationRecords ?? input.operations.map((operation) => ({
    id: operation.id,
    kind: operation.kind,
    engineId: ENGINE_FOR_KIND[operation.kind],
    description: describeOperation(operation),
    status: "planned",
  }));
  const engineIds = [...new Set<EngineId>(input.operations.map((operation) => ENGINE_FOR_KIND[operation.kind]))];
  const requiredEngineCapabilities = engineIds.map((id) => {
    const descriptor = getEngineDescriptor(id);
    return descriptor ? `${id}: ${descriptor.label}` : id;
  });
  const precisionAndRounding = input.precisionAndRounding ?? "Exact rational arithmetic is used where the selected engine supports it; otherwise IEEE-754 double precision is used. Currency display is rounded only for display while the stored value remains unrounded.";
  const verificationRequirements = input.verificationRequirements ?? [...new Set(input.operations.map((operation) => VERIFICATION_BY_KIND[operation.kind]))];
  const candidateMethods = input.candidateMethodsOverride ?? [
    ...new Set(input.operations.flatMap((operation) => CANDIDATES_BY_KIND[operation.kind] ?? [])),
  ];
  if (!candidateMethods.includes(classification.match.methodSummary)) candidateMethods.push(classification.match.methodSummary);
  const resultStatus = input.resultStatus ?? (classification.match.kind === "clarification" ? "needs-clarification" : classification.match.kind === "unsupported-domain" || classification.match.kind === "symbolic-unsupported" ? "unsupported" : "planned");
  const unsupportedCapabilities: string[] = [];
  if (classification.unsupported) unsupportedCapabilities.push(`${classification.unsupported.code}: ${classification.unsupported.capability}`);
  if (classification.match.unsupported && !unsupportedCapabilities.some((entry) => entry.includes(classification.match.unsupported!.code))) {
    unsupportedCapabilities.push(`${classification.match.unsupported.code}: ${classification.match.unsupported.capability}`);
  }
  const subject: SubjectId = classification.match.subject;
  return {
    version: UQS_PLAN_VERSION,
    originalQuestion: input.originalQuestion,
    normalizedQuestion: input.normalizedQuestion,
    subject,
    subjectLabel: SUBJECT_LABELS[subject],
    topic: classification.match.topic,
    intentId: classification.match.intentId,
    intentLabel: classification.match.label,
    objective: classification.match.objective,
    requestedUnknowns: input.requestedUnknowns ?? classification.requestedUnknowns ?? [classification.match.objective],
    knownQuantities: input.knownQuantities,
    unitsAndCurrencies: input.unitsAndCurrencies ?? collectUnits(input.knownQuantities),
    equations: input.equations ?? classification.equations ?? input.operations.filter((operation): operation is Extract<PlannedOperation, { kind: "solve-equation" }> => operation.kind === "solve-equation").map((operation) => operation.equation),
    mathematicalDomain: classification.mathematicalDomain ?? classification.match.topic,
    assumptions: input.assumptions,
    missingInformation: input.missingInformation ?? classification.missingInformation ?? classification.match.requiredInformation ?? [],
    candidateMethods,
    selectedMethod: input.selectedMethodOverride ?? classification.match.methodSummary,
    requiredEngineCapabilities,
    operations: input.operations,
    operationRecords,
    intermediateResults: input.intermediateResults ?? [],
    precisionAndRounding,
    verificationRequirements,
    unsupportedCapabilities,
    resultStatus,
    engineIds,
  };
}

function hasUnsafeControl(text: string): boolean {
  return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);
}

function unsafeOperationToken(text: string): boolean {
  return /\b(?:eval|Function|require|import|process|__proto__|prototype|constructor|globalThis|window|document|fetch|XMLHttpRequest)\b/i.test(text) || text.includes("`");
}

function validateOperation(operation: PlannedOperation, issues: string[]): void {
  const identifier = operation.id;
  if (!identifier || identifier.length > 64) issues.push(`Operation id is missing or exceeds 64 characters.`);
  const checkExpression = (value: string, field: string, maxLength: number) => {
    if (!value || !value.trim()) issues.push(`${identifier}: ${field} is empty.`);
    if (value.length > maxLength) issues.push(`${identifier}: ${field} exceeds ${maxLength} characters.`);
    if (hasUnsafeControl(value)) issues.push(`${identifier}: ${field} contains control characters.`);
    if (unsafeOperationToken(value)) issues.push(`${identifier}: ${field} contains a disallowed executable-looking token.`);
  };
  if (!ENGINE_FOR_KIND[operation.kind]) issues.push(`${identifier}: operation kind ${String((operation as { kind?: unknown }).kind)} is not allowlisted.`);
  switch (operation.kind) {
    case "evaluate-expression":
      checkExpression(operation.expression, "expression", UQS_LIMITS.maxExpressionCharacters);
      break;
    case "solve-equation":
      checkExpression(operation.equation, "equation", UQS_LIMITS.maxExpressionCharacters);
      if (!operation.equation.includes("=")) issues.push(`${identifier}: equation must contain an equals sign.`);
      break;
    case "solve-system":
      checkExpression(operation.equations, "equations", UQS_LIMITS.maxPlanTextCharacters);
      if (!operation.equations.includes("=")) issues.push(`${identifier}: system equations must contain an equals sign.`);
      break;
    case "substitute":
      checkExpression(operation.expression, "expression", UQS_LIMITS.maxExpressionCharacters);
      if (!operation.assignments || typeof operation.assignments !== "object" || Array.isArray(operation.assignments)) issues.push(`${identifier}: assignments must be a record.`);
      break;
    case "complex":
      checkExpression(operation.expression, "expression", UQS_LIMITS.maxExpressionCharacters);
      break;
    case "matrix":
      checkExpression(operation.left, "left matrix", 1024);
      if (operation.right !== undefined) checkExpression(operation.right, "right matrix", 1024);
      if (operation.scalar !== undefined) checkExpression(operation.scalar, "scalar", 128);
      if (["add", "subtract", "multiply"].includes(operation.operation) && !operation.right) issues.push(`${identifier}: matrix ${operation.operation} requires a right matrix.`);
      if (operation.operation === "scalar" && !operation.scalar) issues.push(`${identifier}: matrix scalar multiplication requires a scalar.`);
      break;
    case "vector":
      checkExpression(operation.left, "left vector", 512);
      if (operation.right !== undefined) checkExpression(operation.right, "right vector", 512);
      if (operation.scalar !== undefined) checkExpression(operation.scalar, "scalar", 128);
      if (["add", "subtract", "dot", "cross"].includes(operation.operation) && !operation.right) issues.push(`${identifier}: vector ${operation.operation} requires a right vector.`);
      if (operation.operation === "scalar" && !operation.scalar) issues.push(`${identifier}: vector scalar multiplication requires a scalar.`);
      break;
    case "conversion":
      checkExpression(operation.value, "value", 128);
      if (!operation.from || !operation.to) issues.push(`${identifier}: conversion requires from and to units.`);
      break;
    case "formula": {
      if (!operation.formulaId) issues.push(`${identifier}: formulaId is empty.`);
      if (!getKnowledgeFormula(operation.formulaId)) issues.push(`${identifier}: formula ${operation.formulaId} is not in the admitted formula knowledge registry.`);
      if (!operation.values || typeof operation.values !== "object" || Array.isArray(operation.values)) {
        issues.push(`${identifier}: formula values must be a key/value record.`);
        break;
      }
      const entries = Object.entries(operation.values);
      if (entries.length > 32) issues.push(`${identifier}: at most 32 formula inputs are permitted.`);
      for (const [key, value] of entries) {
        if (!/^[A-Za-z][A-Za-z0-9_]{0,48}$/.test(key)) issues.push(`${identifier}: formula input key "${key}" is invalid.`);
        if (Array.isArray(value)) {
          if (value.length === 0 || value.length > UQS_LIMITS.maxDatasetValues) issues.push(`${identifier}: formula list input ${key} length is outside 1..${UQS_LIMITS.maxDatasetValues}.`);
          if (value.some((item) => typeof item !== "number" || !Number.isFinite(item))) issues.push(`${identifier}: formula list input ${key} must contain only finite numbers.`);
        } else if (typeof value !== "number" || !Number.isFinite(value)) {
          issues.push(`${identifier}: formula input ${key} must be a finite number or finite array.`);
        }
      }
      if (operation.roundingDecimals !== undefined && (!Number.isInteger(operation.roundingDecimals) || operation.roundingDecimals < 0 || operation.roundingDecimals > 12)) {
        issues.push(`${identifier}: roundingDecimals must be an integer between 0 and 12.`);
      }
      if (operation.currency !== undefined && !/^[A-Z]{3}$/.test(operation.currency)) issues.push(`${identifier}: currency must be a three-letter uppercase code.`);
      break;
    }
    case "decimal": {
      const validDecimalOperations = ["evaluate", "simple-interest", "compound-interest", "percent-of", "round"];
      if (!validDecimalOperations.includes(operation.operation)) issues.push(`${identifier}: decimal operation is not allowlisted.`);
      if (operation.precision !== undefined && (!Number.isInteger(operation.precision) || operation.precision < 1 || operation.precision > UQS_LIMITS.maxDecimalPrecision)) {
        issues.push(`${identifier}: decimal precision must be an integer from 1 to ${UQS_LIMITS.maxDecimalPrecision}.`);
      }
      const roundingModes = ["ROUND_UP", "ROUND_DOWN", "ROUND_CEIL", "ROUND_FLOOR", "ROUND_HALF_UP", "ROUND_HALF_DOWN", "ROUND_HALF_EVEN", "ROUND_HALF_CEIL", "ROUND_HALF_FLOOR"];
      if (operation.rounding !== undefined && !roundingModes.includes(operation.rounding)) issues.push(`${identifier}: decimal rounding mode is not allowlisted.`);
      if (operation.decimalPlaces !== undefined && (!Number.isInteger(operation.decimalPlaces) || operation.decimalPlaces < 0 || operation.decimalPlaces > UQS_LIMITS.maxDecimalPrecision)) {
        issues.push(`${identifier}: decimalPlaces must be an integer from 0 to ${UQS_LIMITS.maxDecimalPrecision}.`);
      }
      if (operation.currency !== undefined && !/^[A-Z]{3}$/.test(operation.currency)) issues.push(`${identifier}: currency must be a three-letter uppercase code.`);
      const requireField = (value: string | undefined, name: string) => {
        if (!value || !value.trim()) issues.push(`${identifier}: decimal ${operation.operation} requires ${name}.`);
        else checkExpression(value, name, 128);
      };
      if (operation.operation === "evaluate") {
        requireField(operation.expression, "expression");
        if (operation.expression && operation.expression.length > UQS_LIMITS.maxExpressionCharacters) issues.push(`${identifier}: decimal expression exceeds ${UQS_LIMITS.maxExpressionCharacters} characters.`);
      }
      if (operation.operation === "simple-interest" || operation.operation === "compound-interest") {
        requireField(operation.principal, "principal");
        requireField(operation.ratePercent, "ratePercent");
        requireField(operation.years, "years");
      }
      if (operation.operation === "compound-interest") {
        const compounds = operation.compoundsPerYear ?? 1;
        if (!Number.isInteger(compounds) || compounds < 1 || compounds > 365) issues.push(`${identifier}: compoundsPerYear must be an integer from 1 to 365.`);
      }
      if (operation.operation === "percent-of") {
        requireField(operation.percent, "percent");
        requireField(operation.value, "value");
      }
      if (operation.operation === "round") requireField(operation.value, "value");
      break;
    }
    case "symbolic": {
      const validSymbolicOperations = ["simplify", "expand", "factor", "derivative", "partial-derivative", "integral", "definite-integral", "limit", "solve", "rearrange", "stationary-points", "inequality", "trig-equation", "tangent-line", "normal-line", "vertex"];
      if (!validSymbolicOperations.includes(operation.operation)) issues.push(`${identifier}: symbolic operation is not allowlisted.`);
      checkExpression(operation.expression, "expression", UQS_LIMITS.maxSymbolicCharacters);
      for (const [name, value] of [["variable", operation.variable], ["lower", operation.lower], ["upper", operation.upper], ["point", operation.point]] as const) {
        if (value !== undefined) {
          if (!value.trim() || value.length > 64) issues.push(`${identifier}: symbolic ${name} is empty or too long.`);
          else if (hasUnsafeControl(value) || unsafeOperationToken(value)) issues.push(`${identifier}: symbolic ${name} is invalid.`);
        }
      }
      if (operation.operation === "definite-integral" && (!operation.lower?.trim() || !operation.upper?.trim())) issues.push(`${identifier}: definite-integral requires lower and upper bounds.`);
      if (operation.operation === "limit" && !operation.point?.trim()) issues.push(`${identifier}: limit requires point.`);
      if (operation.direction !== undefined && !["left", "right", "both"].includes(operation.direction)) issues.push(`${identifier}: symbolic direction is invalid.`);
      break;
    }
    default:
      issues.push(`${identifier}: operation kind is not supported.`);
  }
}

export function validateCalculationPlan(plan: CalculationPlan): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (plan.version !== UQS_PLAN_VERSION) issues.push(`Plan version must equal ${UQS_PLAN_VERSION}.`);
  const textFields: readonly [string, string, number][] = [
    ["originalQuestion", plan.originalQuestion, UQS_LIMITS.maxQuestionCharacters],
    ["normalizedQuestion", plan.normalizedQuestion, UQS_LIMITS.maxQuestionCharacters],
    ["topic", plan.topic, UQS_LIMITS.maxPlanTextCharacters],
    ["objective", plan.objective, UQS_LIMITS.maxPlanTextCharacters],
    ["selectedMethod", plan.selectedMethod, UQS_LIMITS.maxPlanTextCharacters],
    ["mathematicalDomain", plan.mathematicalDomain, UQS_LIMITS.maxPlanTextCharacters],
    ["precisionAndRounding", plan.precisionAndRounding, UQS_LIMITS.maxPlanTextCharacters],
  ];
  for (const [name, value, limit] of textFields) {
    if (typeof value !== "string" || !value.trim()) issues.push(`Plan ${name} is empty.`);
    else if (value.length > limit) issues.push(`Plan ${name} exceeds ${limit} characters.`);
    else if (hasUnsafeControl(value)) issues.push(`Plan ${name} contains control characters.`);
  }
  if (!plan.subject || !(plan.subject in SUBJECT_LABELS)) issues.push("Plan subject is not a registered subject id.");
  if (plan.knownQuantities.length > UQS_LIMITS.maxExtractedMentions) issues.push(`Plan knownQuantities exceeds ${UQS_LIMITS.maxExtractedMentions} entries.`);
  if (plan.operations.length > UQS_LIMITS.maxOperationsPerPlan) issues.push(`Plan has more than ${UQS_LIMITS.maxOperationsPerPlan} operations.`);
  if (plan.operationRecords.length !== plan.operations.length) issues.push("Plan operationRecords must align one-to-one with operations.");
  const operationIds = new Set<string>();
  for (const operation of plan.operations) {
    if (operationIds.has(operation.id)) issues.push(`Duplicate operation id ${operation.id}.`);
    const earlierIds = new Set(operationIds);
    validateDependencies(operation, earlierIds, issues);
    operationIds.add(operation.id);
    validateOperation(operation, issues);
    const engine = ENGINE_FOR_KIND[operation.kind];
    if (engine && !plan.engineIds.includes(engine)) issues.push(`Plan engineIds omits ${engine} required by ${operation.id}.`);
  }
  for (const engineId of plan.engineIds) {
    const descriptor = getEngineDescriptor(engineId);
    if (!descriptor) issues.push(`Plan references unregistered engine ${engineId}.`);
    else if (plan.operations.some((operation) => ENGINE_FOR_KIND[operation.kind] === engineId) && !descriptor.operations.includes("formula") && !operationAllowed(descriptor.operations, plan, engineId)) {
      issues.push(`Engine ${engineId} does not advertise the planned operation kind.`);
    }
  }
  const validStatuses = new Set(["planned", "solved", "solved-with-verification-flag", "needs-clarification", "unsupported", "invalid"]);
  if (!validStatuses.has(plan.resultStatus)) issues.push("Plan resultStatus is invalid.");
  if (plan.resultStatus === "planned" && plan.operations.length === 0) issues.push("A planned result requires at least one structured operation.");
  if ((plan.resultStatus === "needs-clarification" || plan.resultStatus === "unsupported") && plan.operations.length > 0) {
    // Operations may remain in the plan for explanation of what would be computed, but missing/unsupported statuses must carry a reason.
    if (plan.resultStatus === "needs-clarification" && plan.missingInformation.length === 0) issues.push("Needs-clarification status requires missingInformation.");
    if (plan.resultStatus === "unsupported" && plan.unsupportedCapabilities.length === 0) issues.push("Unsupported status requires unsupportedCapabilities.");
  }
  for (const [name, list] of [["assumptions", plan.assumptions], ["missingInformation", plan.missingInformation], ["candidateMethods", plan.candidateMethods], ["verificationRequirements", plan.verificationRequirements], ["unsupportedCapabilities", plan.unsupportedCapabilities]] as const) {
    for (const entry of list) {
      if (typeof entry !== "string" || entry.length > UQS_LIMITS.maxPlanTextCharacters) issues.push(`Plan ${name} contains an invalid or oversized entry.`);
    }
  }
  if (plan.originalQuestion !== plan.normalizedQuestion && plan.originalQuestion.length > UQS_LIMITS.maxQuestionCharacters) issues.push("Original question exceeds the input bound.");
  return { ok: issues.length === 0, issues };
}

function operationAllowed(descriptorOperations: readonly PlannedOperation["kind"][], plan: CalculationPlan, engineId: EngineId): boolean {
  return plan.operations.some((operation) => ENGINE_FOR_KIND[operation.kind] === engineId && descriptorOperations.includes(operation.kind));
}

export function engineForKind(kind: PlannedOperation["kind"]): EngineId {
  return ENGINE_FOR_KIND[kind];
}

export function requiredEngineForClassification(classification: IntentClassification): EngineDescriptorForOperation {
  const kind = classification.operations[0]?.kind ?? "evaluate-expression";
  return engineForOperation(kind);
}

type EngineDescriptorForOperation = ReturnType<typeof engineForOperation>;
