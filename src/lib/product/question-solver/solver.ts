import type {
  CalculationPlan,
  EngineAnswer,
  EngineExecution,
  ExtractedFact,
  FormulaValueMap,
  IntentMatch,
  InterpretationOverride,
  PlannedOperation,
  SessionEntry,
  UniversalQuestionRequest,
  UniversalQuestionResult,
  UnsupportedCapability,
  VerificationResult,
} from "./contracts.ts";
import { SUBJECT_LABELS, UQS_LIMITS, makeFact } from "./contracts.ts";
import {
  NotationError,
  detectUnsafeQuestion,
  formatCurrency,
  formatNumber,
  normalizeQuestionText,
} from "./normalize.ts";
import {
  QuantityExtractionLimitError,
  extractQuantityMentions,
  factsFromMentions,
} from "./quantities.ts";
import { classifyQuestion, type IntentClassification } from "./intent.ts";
import { createExtractionContext, detectRequestedRounding, extractProfileInputs, FORMULA_PROFILES, type FormulaProfile } from "./profiles.ts";
import { getKnowledgeFormula } from "./formula-knowledge.ts";
import { ENGINE_REGISTRY, executeOperation, getEngineDescriptor } from "./engines.ts";
import { buildCalculationPlan, engineForKind, validateCalculationPlan, type PlanBuildInput } from "./plan.ts";
import { detectFollowUpMode, resolveParameterChange, resolveTotalInterest } from "./follow-up.ts";

const VALID_OVERRIDES = new Set<InterpretationOverride>([
  "auto", "expression", "equation", "system", "complex", "matrix", "vector", "conversion", "formula", "decimal", "symbolic",
]);

function dedupe(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function givenInformationLines(facts: readonly ExtractedFact[]): string[] {
  if (!facts.length) return ["No numeric quantities were extracted from the question."];
  return facts.map((fact) => `${fact.label}: ${fact.valueText}`);
}

function describeVerification(verification: VerificationResult): string {
  const details = verification.details.length ? ` ${verification.details.join(" ")}` : "";
  const unavailable = verification.unavailableReason ? ` Limitation: ${verification.unavailableReason}` : "";
  return `${verification.verified ? "Verified" : "Not independently verified"} — method: ${verification.method}.${details}${unavailable}`;
}

function combineVerifications(verifications: readonly VerificationResult[], labels: readonly string[]): VerificationResult {
  if (verifications.length === 1) return { ...verifications[0], details: [...verifications[0].details] };
  const unavailable = verifications.find((verification) => !verification.verified && verification.unavailableReason)?.unavailableReason;
  return {
    verified: verifications.every((verification) => verification.verified),
    method: "Combined per-operation independent verification checks (all operations must verify)",
    details: verifications.flatMap((verification, index) => verification.details.map((detail) => `${labels[index] ?? `Operation ${index + 1}`}: ${detail}`)),
    ...(unavailable ? { unavailableReason: unavailable } : {}),
  };
}

function combineAnswers(answers: readonly EngineAnswer[], labels: readonly string[]): EngineAnswer {
  if (answers.length === 1) return answers[0];
  const numericValues = answers.flatMap((answer) => {
    if (Array.isArray(answer.numericValue)) return answer.numericValue;
    if (typeof answer.numericValue === "number") return [answer.numericValue];
    return [];
  });
  const units = dedupe(answers.map((answer) => answer.unit ?? ""));
  return {
    text: answers.map((answer, index) => `${labels[index] ?? `Operation ${index + 1}`}: ${answer.text}`).join("; "),
    ...(numericValues.length ? { numericValue: numericValues } : {}),
    representation: dedupe(answers.map((answer) => answer.representation)).join("; "),
    ...(units.length === 1 && answers.every((answer) => answer.unit === units[0]) ? { unit: units[0] } : {}),
    ...(answers.every((answer) => answer.currency && answer.currency === answers[0].currency) && answers[0].currency ? { currency: answers[0].currency } : {}),
  };
}

function engineLimitations(executions: readonly EngineExecution[]): string[] {
  const ids = [...new Set(executions.map((execution) => execution.engineId))];
  return ids.flatMap((id) => getEngineDescriptor(id)?.limits ?? []);
}

function planIssuesMessage(issues: readonly string[]): string {
  return `The structured calculation plan failed validation and was not executed: ${issues.join(" | ")}`;
}

type PlanRuntime = { signal?: AbortSignal; maxDurationMs?: number };

function substituteString(value: string, resolved: ReadonlyMap<string, string>): string {
  return value.replace(/\{\{([A-Za-z0-9_-]{1,64})\}\}/g, (placeholder, id: string) => resolved.get(id) ?? placeholder);
}

function substituteOperationValue(value: unknown, resolved: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return substituteString(value, resolved);
  if (Array.isArray(value)) return value.map((item) => substituteOperationValue(item, resolved));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, substituteOperationValue(item, resolved)]));
  }
  return value;
}

function dependencyValue(answer: EngineAnswer): string | undefined {
  if (typeof answer.valueText === "string" && answer.valueText.trim()) return answer.valueText.trim();
  if (typeof answer.numericValue === "number" && Number.isFinite(answer.numericValue)) return String(answer.numericValue);
  if (answer.exactText && /^[-+]?(?:\d+\.?\d*|\.\d+)(?:\/[-+]?\d+(?:\.\d+)?)?$/.test(answer.exactText.trim())) return answer.exactText.trim();
  return undefined;
}

function runPlan(planInput: PlanBuildInput, runtime: PlanRuntime = {}): {
  plan: CalculationPlan;
  preValidationIssues: string[];
  finalValidationIssues: string[];
  failure?: { message: string; code: string; unsupportedCapability?: UnsupportedCapability };
  executions: EngineExecution[];
} {
  const prePlan = buildCalculationPlan(planInput);
  const preValidation = validateCalculationPlan(prePlan);
  if (!preValidation.ok) {
    return {
      plan: { ...prePlan, resultStatus: "invalid" },
      preValidationIssues: preValidation.issues,
      finalValidationIssues: [],
      executions: [],
    };
  }
  const startedAt = Date.now();
  const maxDurationMs = Math.min(runtime.maxDurationMs ?? UQS_LIMITS.maxPlanExecutionMs, UQS_LIMITS.maxPlanExecutionMs);
  const executions: EngineExecution[] = [];
  const resolvedValues = new Map<string, string>();
  let firstFailure: Extract<EngineExecution, { ok: false }> | undefined;
  for (const operation of prePlan.operations) {
    if (runtime.signal?.aborted) {
      firstFailure = {
        ok: false,
        engineId: engineForKind(operation.kind),
        operationId: operation.id,
        code: "cancelled",
        message: `Execution was cancelled before operation ${operation.id}; no further operations were executed.`,
        steps: [],
      };
      break;
    }
    if (Date.now() - startedAt > maxDurationMs) {
      firstFailure = {
        ok: false,
        engineId: engineForKind(operation.kind),
        operationId: operation.id,
        code: "execution-budget-exceeded",
        message: `The bounded plan execution budget of ${maxDurationMs} ms was exceeded before operation ${operation.id}; remaining operations were not executed.`,
        steps: [],
      };
      break;
    }
    const dependencies = operation.dependsOn ?? [];
    const missing = dependencies.filter((dependency) => !resolvedValues.has(dependency));
    if (missing.length > 0) {
      firstFailure = {
        ok: false,
        engineId: engineForKind(operation.kind),
        operationId: operation.id,
        code: "prerequisite-failed",
        message: `Operation ${operation.id} depends on ${missing.join(", ")}, which did not produce a validated numeric result; the dependent operation was not executed.`,
        steps: [],
      };
      break;
    }
    const resolvedOperation = dependencies.length > 0
      ? substituteOperationValue(operation, resolvedValues) as PlannedOperation
      : operation;
    const execution = executeOperation(resolvedOperation);
    const normalizedExecution = execution.operationId === operation.id ? execution : { ...execution, operationId: operation.id };
    executions.push(normalizedExecution);
    if (!normalizedExecution.ok) {
      firstFailure = normalizedExecution;
      break;
    }
    const resultValue = dependencyValue(normalizedExecution.answer);
    if (resultValue !== undefined) resolvedValues.set(operation.id, resultValue);
  }
  if (firstFailure) {
    for (let index = executions.length; index < prePlan.operations.length; index++) {
      const operation = prePlan.operations[index];
      executions.push({
        ok: false,
        engineId: engineForKind(operation.kind),
        operationId: operation.id,
        code: "prerequisite-failed",
        message: `Operation ${operation.id} was not executed because an earlier operation failed (${firstFailure.code}).`,
        steps: [],
      });
    }
  }
  const operationRecords = prePlan.operations.map((operation, index) => {
    const execution = executions[index];
    const description = prePlan.operationRecords[index]?.description ?? operation.kind;
    if (!execution || !execution.ok) {
      return {
        id: operation.id,
        kind: operation.kind,
        engineId: execution?.engineId ?? engineForKind(operation.kind),
        description,
        status: execution?.unsupportedCapability ? "unsupported" as const : "blocked" as const,
        resultSummary: execution?.message ?? "Operation was not executed.",
      };
    }
    return {
      id: operation.id,
      kind: operation.kind,
      engineId: execution.engineId,
      description,
      status: execution.verification.verified ? "verified" as const : "verification-flagged" as const,
      resultSummary: execution.answer.text,
    };
  });
  if (firstFailure) {
    const status = firstFailure.unsupportedCapability ? "unsupported" as const : "invalid" as const;
    const finalPlan: CalculationPlan = {
      ...prePlan,
      operationRecords,
      intermediateResults: prePlan.operations.map((operation, index) => {
        const execution = executions[index];
        const suffix = operation.dependsOn?.length ? ` [depends on ${operation.dependsOn.join(", ")}]` : "";
        if (execution?.ok) return `${operation.id}: ${execution.answer.text}${suffix}`;
        return `${operation.id}: ${execution?.message ?? firstFailure.message}${suffix}`;
      }),
      resultStatus: status,
      unsupportedCapabilities: firstFailure.unsupportedCapability
        ? dedupe([...prePlan.unsupportedCapabilities, `${firstFailure.unsupportedCapability.code}: ${firstFailure.unsupportedCapability.capability}`])
        : prePlan.unsupportedCapabilities,
    };
    const finalValidation = validateCalculationPlan(finalPlan);
    return {
      plan: finalPlan,
      preValidationIssues: [],
      finalValidationIssues: finalValidation.issues,
      failure: {
        message: firstFailure.message,
        code: firstFailure.code,
        ...(firstFailure.unsupportedCapability ? { unsupportedCapability: firstFailure.unsupportedCapability } : {}),
      },
      executions,
    };
  }
  const allVerified = executions.every((execution) => execution.ok && execution.verification.verified);
  const status = allVerified ? "solved" : "solved-with-verification-flag";
  const finalPlan: CalculationPlan = {
    ...prePlan,
    operationRecords,
    intermediateResults: prePlan.operations.map((operation, index) => {
      const execution = executions[index];
      const suffix = operation.dependsOn?.length ? ` [depends on ${operation.dependsOn.join(", ")}]` : "";
      return `${operation.id}: ${execution.ok ? execution.answer.text : execution.message}${suffix}`;
    }),
    resultStatus: status,
  };
  const finalValidation = validateCalculationPlan(finalPlan);
  return {
    plan: finalPlan,
    preValidationIssues: [],
    finalValidationIssues: finalValidation.issues,
    executions,
  };
}

type EarlyResultOptions = {
  originalQuestion: string;
  normalizedQuestion: string;
  classification: IntentClassification;
  status: "needs-clarification" | "unsupported" | "invalid";
  message: string;
  facts?: ExtractedFact[];
  assumptions?: string[];
  missingInformation?: readonly string[];
  unsupported?: UnsupportedCapability;
};

function earlyResult(options: EarlyResultOptions): UniversalQuestionResult {
  const { classification, status } = options;
  const match = classification.match;
  const facts = options.facts ?? [];
  const assumptions = options.assumptions ?? classification.assumptions;
  const missingInformation = options.missingInformation ?? classification.missingInformation ?? match.requiredInformation ?? [];
  const unsupported = options.unsupported ?? classification.unsupported ?? match.unsupported;
  const plan = buildCalculationPlan({
    originalQuestion: options.originalQuestion,
    normalizedQuestion: options.normalizedQuestion,
    classification,
    operations: [],
    knownQuantities: facts,
    assumptions,
    missingInformation: [...missingInformation],
    resultStatus: status,
  });
  const validation = validateCalculationPlan(plan);
  const limitations = dedupe([
    ...(unsupported ? [unsupported.message] : []),
    ...(status === "needs-clarification" ? ["No calculation was attempted because required information or a convention is missing; the solver does not silently default ambiguous statistical or timing conventions."] : []),
    ...(validation.issues.length ? [`Plan validation notes: ${validation.issues.join(" | ")}`] : []),
    "Bounded deterministic solver: no result is guessed, fabricated, or retrieved from an external service.",
  ]);
  const explanation = {
    questionInterpretation: `${match.label} — ${match.objective}.`,
    givenInformation: givenInformationLines(facts),
    requiredQuantity: match.objective,
    method: match.methodSummary,
    steps: [],
    finalAnswer: options.message,
    verification: "Not applicable — no calculation was executed, so no result was calculated or verified.",
    assumptions: assumptions.length ? assumptions : ["No assumptions were made because no calculation was executed."],
    limitations,
  };
  return {
    ok: false,
    status,
    originalQuestion: options.originalQuestion,
    normalizedQuestion: options.normalizedQuestion,
    subject: match.subject,
    subjectLabel: SUBJECT_LABELS[match.subject],
    intent: match,
    plan,
    explanation,
    missingInformation: missingInformation.length ? [...missingInformation] : undefined,
    unsupported,
  };
}

function unsafeQuestionResult(question: string, unsafe: UnsupportedCapability): UniversalQuestionResult {
  const bounded = question.slice(0, UQS_LIMITS.maxQuestionCharacters);
  const match: IntentMatch = {
    kind: "unsupported-domain",
    intentId: "uqs.intent.input-safety-boundary",
    label: "Input safety boundary",
    subject: "unknown",
    topic: "Input safety",
    objective: "Reject unsafe or disallowed input before parsing or engine execution",
    methodSummary: "Apply bounded safety screen; reject executable/prototype/filesystem/network injection patterns without executing input.",
    matchedRule: `safety rule: ${unsafe.code}`,
    unsupported: unsafe,
  };
  return earlyResult({
    originalQuestion: bounded.trim() ? bounded : "(empty input)",
    normalizedQuestion: bounded.trim() ? bounded : "(empty input)",
    classification: { match, operations: [], assumptions: [], unsupported: unsafe },
    status: "unsupported",
    message: unsafe.message,
    unsupported: unsafe,
    assumptions: [],
  });
}

function safeMentionFacts(normalizedQuestion: string): ExtractedFact[] {
  try {
    return factsFromMentions(extractQuantityMentions(normalizedQuestion));
  } catch (error) {
    if (error instanceof QuantityExtractionLimitError) return [];
    return [];
  }
}

function safeNormalizedForInvalid(question: string, normalizedQuestion?: string): string {
  const candidate = normalizedQuestion ?? question;
  if (!candidate || !candidate.trim()) return "(empty input)";
  return candidate.slice(0, UQS_LIMITS.maxQuestionCharacters);
}

function invalidInputResult(question: string, message: string, normalizedQuestion?: string): UniversalQuestionResult {
  const boundedOriginal = safeNormalizedForInvalid(question);
  const normalized = safeNormalizedForInvalid(question, normalizedQuestion);
  const match: IntentMatch = {
    kind: "unsupported-domain",
    intentId: "uqs.intent.invalid-input",
    label: "Invalid input",
    subject: "unknown",
    topic: "Input validation",
    objective: "Validate the question before classification",
    methodSummary: "Reject empty, oversized, or invalid input without invoking any calculation engine.",
    matchedRule: "input validation boundary",
  };
  const classification: IntentClassification = { match, operations: [], assumptions: [] };
  const plan = buildCalculationPlan({
    originalQuestion: boundedOriginal,
    normalizedQuestion: normalized,
    classification,
    operations: [],
    knownQuantities: [],
    assumptions: [],
    resultStatus: "invalid",
  });
  return {
    ok: false,
    status: "invalid",
    originalQuestion: boundedOriginal,
    normalizedQuestion: normalized,
    subject: match.subject,
    subjectLabel: SUBJECT_LABELS[match.subject],
    intent: match,
    plan,
    explanation: {
      questionInterpretation: "The submitted input could not be processed as a valid question.",
      givenInformation: ["No usable input was accepted."],
      requiredQuantity: "Not determined",
      method: match.methodSummary,
      steps: [],
      finalAnswer: message,
      verification: "Not applicable — input validation stopped before classification or execution.",
      assumptions: ["No calculation assumptions were applied."],
      limitations: [message, "Input length, safety patterns, and notation support are bounded by UQS resource limits."],
    },
  };
}

function finalizeSuccess(input: {
  originalQuestion: string;
  normalizedQuestion: string;
  classification: IntentClassification;
  match?: IntentMatch;
  plan: CalculationPlan;
  executions: EngineExecution[];
  answer: EngineAnswer;
  verification: VerificationResult;
  facts: ExtractedFact[];
  assumptions: string[];
  limitations: string[];
  requestedQuantity?: string;
  followUpNote?: string;
  sessionEntry?: SessionEntry;
}): UniversalQuestionResult {
  const match = input.match ?? input.classification.match;
  const okExecutions = input.executions.filter((execution): execution is Extract<EngineExecution, { ok: true }> => execution.ok);
  const multi = okExecutions.length > 1;
  const steps = dedupe(okExecutions.flatMap((execution, index) => {
    if (!multi) return execution.steps;
    const operation = input.plan.operations[index];
    const label = operation && "outputLabel" in operation && operation.outputLabel
      ? operation.outputLabel
      : `Operation ${index + 1}`;
    return execution.steps.map((step) => `${label}: ${step}`);
  }));
  const allLimitations = dedupe([
    ...engineLimitations(okExecutions),
    ...input.limitations,
    ...(input.verification.unavailableReason ? [input.verification.unavailableReason] : []),
    "Bounded deterministic solver: no generative AI, external service, or private-question transmission is used.",
  ]);
  const assumptions = input.assumptions.length
    ? input.assumptions
    : ["No additional assumptions were required beyond the supplied input values."];
  const explanation = {
    questionInterpretation: `${match.label} — ${match.objective}.${input.followUpNote ? ` ${input.followUpNote}` : ""}`,
    givenInformation: givenInformationLines(input.facts),
    requiredQuantity: input.requestedQuantity ?? (input.plan.requestedUnknowns.length ? input.plan.requestedUnknowns.join(", ") : match.objective),
    method: input.plan.selectedMethod,
    steps,
    finalAnswer: input.answer.text,
    verification: describeVerification(input.verification),
    assumptions,
    limitations: allLimitations,
  };
  const status = input.verification.verified ? "solved" : "solved-with-verification-flag";
  return {
    ok: true,
    status,
    originalQuestion: input.originalQuestion,
    normalizedQuestion: input.normalizedQuestion,
    subject: match.subject,
    subjectLabel: SUBJECT_LABELS[match.subject],
    intent: match,
    plan: input.plan,
    explanation,
    answer: {
      text: input.answer.text,
      ...(input.answer.numericValue !== undefined ? { numericValue: input.answer.numericValue } : {}),
      ...(input.answer.exactText ? { exactText: input.answer.exactText } : {}),
      ...(input.answer.approximateText ? { approximateText: input.answer.approximateText } : {}),
      ...(input.answer.roundedText ? { roundedText: input.answer.roundedText } : {}),
      ...(input.answer.unit ? { unit: input.answer.unit } : {}),
      ...(input.answer.currency ? { currency: input.answer.currency } : {}),
      representation: input.answer.representation,
      ...(input.answer.latex ? { latex: input.answer.latex } : {}),
    },
    verification: input.verification,
    ...(input.sessionEntry ? { sessionEntry: input.sessionEntry } : {}),
    ...(input.followUpNote ? { followUpNote: input.followUpNote } : {}),
  };
}

function finalizeRunFailure(input: {
  originalQuestion: string;
  normalizedQuestion: string;
  classification: IntentClassification;
  match?: IntentMatch;
  plan: CalculationPlan;
  executions: EngineExecution[];
  message: string;
  facts: ExtractedFact[];
  assumptions: string[];
  missingInformation?: readonly string[];
  unsupported?: UnsupportedCapability;
  followUpNote?: string;
}): UniversalQuestionResult {
  const match = input.match ?? input.classification.match;
  const status = input.unsupported ? "unsupported" : "invalid";
  const okSteps = input.executions.filter((execution): execution is Extract<EngineExecution, { ok: true }> => execution.ok).flatMap((execution) => execution.steps);
  const limitations = dedupe([
    ...engineLimitations(input.executions),
    ...(input.unsupported ? [input.unsupported.message] : []),
    ...(input.message ? [input.message] : []),
    "No result was fabricated when the selected admitted engine reported an error.",
  ]);
  const explanation = {
    questionInterpretation: `${match.label} — ${match.objective}.${input.followUpNote ? ` ${input.followUpNote}` : ""}`,
    givenInformation: givenInformationLines(input.facts),
    requiredQuantity: match.objective,
    method: match.methodSummary,
    steps: okSteps,
    finalAnswer: input.message,
    verification: "Not completed — the calculation did not finish successfully, so no result was verified.",
    assumptions: input.assumptions.length ? input.assumptions : ["No additional assumptions were required beyond the supplied input values."],
    limitations,
  };
  return {
    ok: false,
    status,
    originalQuestion: input.originalQuestion,
    normalizedQuestion: input.normalizedQuestion,
    subject: match.subject,
    subjectLabel: SUBJECT_LABELS[match.subject],
    intent: match,
    plan: input.plan,
    explanation,
    ...(input.missingInformation?.length ? { missingInformation: input.missingInformation } : {}),
    ...(input.unsupported ? { unsupported: input.unsupported } : {}),
    ...(input.followUpNote ? { followUpNote: input.followUpNote } : {}),
  };
}

function nextSessionId(entries: readonly SessionEntry[]): number {
  return Math.max(0, ...entries.map((entry) => Number.isFinite(entry.id) ? entry.id : 0)) + 1;
}

function formulaKnownLabels(formulaId: string): Record<string, string> {
  const record = getKnowledgeFormula(formulaId);
  if (!record) return {};
  return Object.fromEntries(record.requiredVariables.map((variable) => [variable.key, variable.label]));
}

function formulaInputFacts(formulaId: string, values: FormulaValueMap, currency: string | undefined): ExtractedFact[] {
  const record = getKnowledgeFormula(formulaId);
  if (!record) return [];
  const facts: ExtractedFact[] = [];
  for (const variable of record.requiredVariables) {
    const value = values[variable.key];
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      facts.push(makeFact(variable.label, `[${value.map((item) => formatNumber(item)).join(", ")}]`, { kind: "dataset" }));
    } else {
      const unit = variable.unit === "currency" ? currency : variable.unit === "%" ? "%" : variable.unit;
      const valueText = variable.unit === "currency" && currency
        ? `${currency} ${formatNumber(value)}`
        : variable.unit === "%"
          ? `${formatNumber(value)}%`
          : variable.unit && variable.unit !== "number"
            ? `${formatNumber(value)} ${variable.unit}`
            : formatNumber(value);
      facts.push(makeFact(variable.label, valueText, { numericValue: value, unit, currency: variable.unit === "currency" ? currency : undefined, kind: variable.unit === "currency" ? "currency" : variable.unit === "%" ? "percent" : "quantity" }));
    }
  }
  return facts;
}

function followUpCannotResolve(originalQuestion: string, normalizedQuestion: string, mode: "parameter-change" | "total-interest", message: string, requiredInformation?: readonly string[]): UniversalQuestionResult {
  const match: IntentMatch = {
    kind: "follow-up",
    intentId: `uqs.intent.follow-up-${mode}`,
    label: "Follow-up question",
    subject: "unknown",
    topic: "Session-local follow-up",
    objective: mode === "total-interest" ? "Derive total interest from the prior session calculation" : "Apply a parameter change to the prior session calculation",
    methodSummary: "Inspect session-local prior calculation and requested follow-up; request missing context instead of guessing.",
    matchedRule: `follow-up mode: ${mode}`,
    requiredInformation,
  };
  const missing = [...(requiredInformation ?? []), message];
  return earlyResult({
    originalQuestion,
    normalizedQuestion,
    classification: { match, operations: [], assumptions: [], missingInformation: missing },
    status: "needs-clarification",
    message,
    missingInformation: missing,
    assumptions: [
      "Follow-up context is limited to the most recent session-local calculation entries provided by the interface.",
      "No private conversation history is stored or retrieved.",
    ],
  });
}

function runFormulaLikeFollowUp(input: {
  originalQuestion: string;
  normalizedQuestion: string;
  mode: "parameter-change" | "total-interest";
  match: IntentMatch;
  profile: FormulaProfile | undefined;
  formulaId: string;
  values: FormulaValueMap;
  currency?: string;
  roundingDecimals?: number;
  facts: ExtractedFact[];
  assumptions: string[];
  limitations: string[];
  requestedQuantity: string;
  followUpNote: string;
  derivedTransform?: (answer: EngineAnswer, verification: VerificationResult) => { answer: EngineAnswer; verification: VerificationResult };
  sessionEntryFactory: (answer: EngineAnswer, verification: VerificationResult, assumptions: string[]) => SessionEntry;
}): UniversalQuestionResult {
  const operation: PlannedOperation = {
    id: "op-1",
    kind: "formula",
    formulaId: input.formulaId,
    values: input.values,
    ...(input.currency ? { currency: input.currency } : {}),
    ...(input.roundingDecimals !== undefined ? { roundingDecimals: input.roundingDecimals } : {}),
  };
  const classification: IntentClassification = {
    match: input.match,
    operations: [{ kind: "formula", formulaId: input.formulaId, values: input.values, ...(input.currency ? { currency: input.currency } : {}), ...(input.roundingDecimals !== undefined ? { roundingDecimals: input.roundingDecimals } : {}) }],
    assumptions: input.assumptions,
    equations: getKnowledgeFormula(input.formulaId)?.expression ? [getKnowledgeFormula(input.formulaId)!.expression] : [],
  };
  const run = runPlan({
    originalQuestion: input.originalQuestion,
    normalizedQuestion: input.normalizedQuestion,
    classification,
    operations: [operation],
    knownQuantities: input.facts,
    assumptions: input.assumptions,
    equations: classification.equations,
    requestedUnknowns: [input.requestedQuantity],
    precisionAndRounding: input.currency ? "Admitted formula engine uses IEEE-754 double; currency display rounded to 2 decimal places; unrounded double preserved in approximate value." : undefined,
    resultStatus: "planned",
  });
  if (run.preValidationIssues.length || run.finalValidationIssues.length) {
    return earlyResult({
      originalQuestion: input.originalQuestion,
      normalizedQuestion: input.normalizedQuestion,
      classification,
      status: "invalid",
      message: planIssuesMessage(run.preValidationIssues.length ? run.preValidationIssues : run.finalValidationIssues),
      facts: input.facts,
      assumptions: input.assumptions,
    });
  }
  if (run.failure) {
    return finalizeRunFailure({
      originalQuestion: input.originalQuestion,
      normalizedQuestion: input.normalizedQuestion,
      classification,
      plan: run.plan,
      executions: run.executions,
      message: run.failure.message,
      facts: input.facts,
      assumptions: input.assumptions,
      unsupported: run.failure.unsupportedCapability,
      followUpNote: input.followUpNote,
    });
  }
  const execution = run.executions[0];
  if (!execution || !execution.ok) {
    return finalizeRunFailure({
      originalQuestion: input.originalQuestion,
      normalizedQuestion: input.normalizedQuestion,
      classification,
      plan: run.plan,
      executions: run.executions,
      message: "The follow-up calculation did not return a successful engine result.",
      facts: input.facts,
      assumptions: input.assumptions,
      followUpNote: input.followUpNote,
    });
  }
  let answer = execution.answer;
  let verification = execution.verification;
  if (input.derivedTransform) {
    const transformed = input.derivedTransform(answer, verification);
    answer = transformed.answer;
    verification = transformed.verification;
  }
  const sessionEntry = input.sessionEntryFactory(answer, verification, input.assumptions);
  return finalizeSuccess({
    originalQuestion: input.originalQuestion,
    normalizedQuestion: input.normalizedQuestion,
    classification,
    match: input.match,
    plan: run.plan,
    executions: run.executions,
    answer,
    verification,
    facts: input.facts,
    assumptions: input.assumptions,
    limitations: input.limitations,
    requestedQuantity: input.requestedQuantity,
    followUpNote: input.followUpNote,
    sessionEntry,
  });
}

export function runUniversalQuestion(request: UniversalQuestionRequest): UniversalQuestionResult {
  const rawQuestion = typeof request.question === "string" ? request.question : "";
  if (!rawQuestion.trim()) {
    return invalidInputResult("", "Enter a question or mathematical expression before solving.");
  }
  if (rawQuestion.length > UQS_LIMITS.maxQuestionCharacters) {
    return invalidInputResult(rawQuestion, `The question exceeds the ${UQS_LIMITS.maxQuestionCharacters}-character input limit.`);
  }
  const unsafe = detectUnsafeQuestion(rawQuestion);
  if (unsafe) return unsafeQuestionResult(rawQuestion, unsafe);

  let normalizedQuestion: string;
  try {
    normalizedQuestion = normalizeQuestionText(rawQuestion);
  } catch (error) {
    if (error instanceof NotationError) {
      const unsupported: UnsupportedCapability = {
        capability: "conversion of the submitted notation",
        code: error.message.includes("depth") ? "latex-depth" : "unsupported-notation",
        message: error.message,
      };
      const bounded = rawQuestion.slice(0, UQS_LIMITS.maxQuestionCharacters);
      const match: IntentMatch = {
        kind: "unsupported-domain",
        intentId: "uqs.intent.notation-unsupported",
        label: "Unsupported notation",
        subject: "unknown",
        topic: "Notation normalization",
        objective: "Normalize Unicode/LaTeX notation within the bounded converter",
        methodSummary: "Reject unsupported LaTeX commands/environments or excessive depth instead of evaluating arbitrary text.",
        matchedRule: "bounded notation converter rejection",
        unsupported,
      };
      return earlyResult({
        originalQuestion: bounded,
        normalizedQuestion: bounded,
        classification: { match, operations: [], assumptions: [], unsupported },
        status: "unsupported",
        message: error.message,
        unsupported,
        assumptions: [],
      });
    }
    return invalidInputResult(rawQuestion, "The question could not be normalized into supported notation.");
  }
  if (!normalizedQuestion.trim()) {
    return invalidInputResult(rawQuestion, "The question is empty after removing unsupported wrapper markup.");
  }
  if (normalizedQuestion.length > UQS_LIMITS.maxQuestionCharacters * 2) {
    return invalidInputResult(rawQuestion, "The question expands beyond the supported normalized-text bound.");
  }

  const sessionEntries = (request.session?.entries ?? []).slice(-UQS_LIMITS.maxSessionEntries);
  const override: InterpretationOverride = request.override && VALID_OVERRIDES.has(request.override) ? request.override : "auto";
  if (request.override && !VALID_OVERRIDES.has(request.override)) {
    return invalidInputResult(rawQuestion, "The requested interpretation override is not one of the supported options.", normalizedQuestion);
  }

  const followUp = detectFollowUpMode(normalizedQuestion);
  if (followUp) {
    if (followUp.mode === "parameter-change") {
      const resolution = resolveParameterChange(normalizedQuestion, sessionEntries);
      if (!resolution.ok) {
        return followUpCannotResolve(rawQuestion, normalizedQuestion, followUp.mode, resolution.message, resolution.requiredInformation);
      }
      const profile = resolution.profile;
      const record = getKnowledgeFormula(profile.formulaId);
      const latest = sessionEntries[sessionEntries.length - 1];
      const assumptions = dedupe([
        ...resolution.assumptions,
        ...(latest?.assumptions ?? []),
        ...(profile.assumptions ?? []),
        ...(record?.assumptions ?? []),
      ]);
      const limitations = dedupe([
        ...(profile.limitations ?? []),
        ...(record?.limitations ?? []),
        "Follow-up state is session-local only; no conversation history is persisted in a database or external service.",
      ]);
      const facts = formulaInputFacts(profile.formulaId, resolution.updatedValues, resolution.currency);
      const requestedQuantity = `${profile.objectiveLabel} with ${resolution.label} = ${formatNumber(resolution.newValue)}`;
      const match: IntentMatch = {
        kind: "follow-up",
        intentId: "uqs.intent.follow-up-parameter-change",
        label: "Follow-up: changed parameter",
        subject: profile.subject,
        topic: profile.topic,
        objective: `Recalculate ${profile.objectiveLabel.toLowerCase()} after changing ${resolution.label} to ${formatNumber(resolution.newValue)} while reusing prior session values`,
        methodSummary: `Session-local follow-up: reuse prior calculation #${latest?.id ?? "?"} values, change ${resolution.label} to ${formatNumber(resolution.newValue)}, and reroute through the admitted formula engine.`,
        matchedRule: followUp.matchedRule,
      };
      const formulaId = profile.formulaId;
      return runFormulaLikeFollowUp({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        mode: "parameter-change",
        match,
        profile,
        formulaId,
        values: resolution.updatedValues,
        currency: resolution.currency,
        roundingDecimals: latest?.roundingDecimals,
        facts,
        assumptions,
        limitations,
        requestedQuantity,
        followUpNote: resolution.note,
        sessionEntryFactory: (answer, verification, finalAssumptions) => ({
          id: nextSessionId(sessionEntries),
          originalQuestion: rawQuestion,
          normalizedQuestion,
          subject: profile.subject,
          selectedMethod: match.methodSummary,
          intentId: match.intentId,
          formulaId,
          formulaProfileId: profile.id,
          knownValues: resolution.updatedValues,
          knownLabels: formulaKnownLabels(formulaId),
          currency: resolution.currency,
          roundingDecimals: latest?.roundingDecimals,
          resultValue: typeof answer.numericValue === "number" ? answer.numericValue : resolution.newValue,
          resultText: answer.text,
          resultUnit: answer.unit,
          assumptions: finalAssumptions,
          operations: [{ id: "op-1", kind: "formula", formulaId, values: resolution.updatedValues, currency: resolution.currency, roundingDecimals: latest?.roundingDecimals }],
          createdAt: Date.now(),
        }),
      });
    }

    const resolution = resolveTotalInterest(normalizedQuestion, sessionEntries);
    if (!resolution.ok) {
      return followUpCannotResolve(rawQuestion, normalizedQuestion, followUp.mode, resolution.message, resolution.requiredInformation);
    }
    const match: IntentMatch = {
      kind: "follow-up",
      intentId: "uqs.intent.follow-up-total-interest",
      label: "Follow-up: total interest",
      subject: "finance",
      topic: "Total interest from prior calculation",
      objective: `${resolution.label} using the prior session calculation`,
      methodSummary: resolution.mode === "formula"
        ? "Reuse the prior simple-interest formula calculation through the admitted formula engine and verify by principal-plus-interest recomposition."
        : "Reuse prior result and known quantities, form a bounded numeric expression for total interest, and route it through the admitted expression evaluator plus independent arithmetic parser.",
      matchedRule: followUp.matchedRule,
    };
    const record = resolution.formulaId ? getKnowledgeFormula(resolution.formulaId) : null;
    const assumptions = dedupe([...resolution.assumptions, ...(record?.assumptions ?? [])]);
    const limitations = dedupe([
      ...(record?.limitations ?? []),
      "Total interest is derived only from the visible prior session result and its stored known values.",
      "Follow-up state is session-local only.",
    ]);
    if (resolution.mode === "formula" && resolution.formulaId) {
      const profile = FORMULA_PROFILE_LOOKUP(resolution.formulaId);
      return runFormulaLikeFollowUp({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        mode: "total-interest",
        match,
        profile,
        formulaId: resolution.formulaId,
        values: resolution.values ?? {},
        currency: resolution.currency,
        facts: [resolution.fact],
        assumptions,
        limitations,
        requestedQuantity: resolution.label,
        followUpNote: resolution.note,
        sessionEntryFactory: (answer) => ({
          id: nextSessionId(sessionEntries),
          originalQuestion: rawQuestion,
          normalizedQuestion,
          subject: "finance",
          selectedMethod: match.methodSummary,
          intentId: match.intentId,
          knownValues: resolution.values,
          knownLabels: formulaKnownLabels(resolution.formulaId ?? ""),
          currency: resolution.currency,
          resultValue: typeof answer.numericValue === "number" ? answer.numericValue : resolution.computedInterest,
          resultText: answer.text,
          resultUnit: answer.unit,
          assumptions,
          operations: [{ id: "op-1", kind: "formula", formulaId: resolution.formulaId!, values: resolution.values ?? {}, currency: resolution.currency }],
          createdAt: Date.now(),
        }),
      });
    }
    const expressionAngleUnit = request.angleUnit ?? (
      /\b(?:radians?|rad)\b/i.test(request.question) ? "RAD" :
      /\b(?:gradians?|grads?|grad)\b/i.test(request.question) ? "GRAD" :
      /\b(?:degrees?|deg)\b|°/i.test(request.question) ? "DEG" :
      /\b(?:sin|cos|tan)\s*\([^)]*(?:π|\bpi\b)/i.test(resolution.expression ?? "") ? "RAD" : "DEG"
    );
    const operation: PlannedOperation = { id: "op-1", kind: "evaluate-expression", expression: resolution.expression ?? "", angleUnit: expressionAngleUnit };
    const classification: IntentClassification = {
      match,
      operations: [{ kind: "evaluate-expression", expression: resolution.expression ?? "", angleUnit: expressionAngleUnit }],
      assumptions,
    };
    const run = runPlan({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      operations: [operation],
      knownQuantities: [resolution.fact],
      assumptions,
      requestedUnknowns: [resolution.label],
      precisionAndRounding: "Derived arithmetic uses IEEE-754 doubles from admitted engines; currency display rounded to 2 decimal places while unrounded value is retained.",
      resultStatus: "planned",
    }, { signal: request.signal });
    if (run.preValidationIssues.length || run.finalValidationIssues.length) {
      return earlyResult({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        status: "invalid",
        message: planIssuesMessage(run.preValidationIssues.length ? run.preValidationIssues : run.finalValidationIssues),
        facts: [resolution.fact],
        assumptions,
      });
    }
    if (run.failure) {
      return finalizeRunFailure({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        plan: run.plan,
        executions: run.executions,
        message: run.failure.message,
        facts: [resolution.fact],
        assumptions,
        unsupported: run.failure.unsupportedCapability,
        followUpNote: resolution.note,
      });
    }
    const execution = run.executions[0];
    if (!execution || !execution.ok) {
      return finalizeRunFailure({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        plan: run.plan,
        executions: run.executions,
        message: "The total-interest follow-up did not return a successful engine result.",
        facts: [resolution.fact],
        assumptions,
        followUpNote: resolution.note,
      });
    }
    const numericValue = typeof execution.answer.numericValue === "number" ? execution.answer.numericValue : resolution.computedInterest;
    let answer: EngineAnswer = execution.answer;
    if (resolution.currency) {
      const rounded = formatCurrency(numericValue, resolution.currency);
      answer = {
        ...execution.answer,
        text: rounded,
        roundedText: rounded,
        approximateText: formatNumber(numericValue),
        unit: resolution.currency,
        currency: resolution.currency,
        representation: `Derived arithmetic result from prior IEEE-754 value; currency display rounded to 2 decimal places; ${execution.answer.representation}`,
      };
    }
    const verification: VerificationResult = {
      ...execution.verification,
      details: [...execution.verification.details, resolution.verificationCheck],
    };
    const sessionEntry: SessionEntry = {
      id: nextSessionId(sessionEntries),
      originalQuestion: rawQuestion,
      normalizedQuestion,
      subject: "finance",
      selectedMethod: match.methodSummary,
      intentId: match.intentId,
      knownValues: sessionEntries[sessionEntries.length - 1]?.knownValues,
      currency: resolution.currency,
      resultValue: numericValue,
      resultText: answer.text,
      resultUnit: answer.unit,
      assumptions,
      operations: [operation],
      createdAt: Date.now(),
    };
    return finalizeSuccess({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      match,
      plan: run.plan,
      executions: run.executions,
      answer,
      verification,
      facts: [resolution.fact],
      assumptions,
      limitations,
      requestedQuantity: resolution.label,
      followUpNote: resolution.note,
      sessionEntry,
    });
  }

  let classification: IntentClassification;
  try {
    classification = classifyQuestion(normalizedQuestion, { override });
  } catch (error) {
    return invalidInputResult(rawQuestion, error instanceof Error ? error.message : "The question could not be classified.", normalizedQuestion);
  }

  if (classification.match.kind === "clarification" || classification.match.kind === "unsupported-domain" || classification.match.kind === "symbolic-unsupported") {
    const status = classification.match.kind === "clarification" ? "needs-clarification" : "unsupported";
    const missing = classification.missingInformation ?? classification.match.requiredInformation ?? [];
    const unsupported = classification.unsupported ?? classification.match.unsupported;
    const message = unsupported?.message ?? (missing.length ? `Missing required information: ${missing.join(" ")}` : classification.match.methodSummary);
    const facts = safeMentionFacts(normalizedQuestion);
    return earlyResult({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      status,
      message,
      facts,
      assumptions: classification.assumptions,
      missingInformation: missing,
      unsupported,
    });
  }

  if (classification.match.kind === "formula") {
    const profiles = classification.profiles ?? [];
    if (!profiles.length) {
      return earlyResult({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        status: "invalid",
        message: "The classifier selected a formula interpretation but did not supply a formula profile.",
      });
    }
    let context;
    try {
      context = createExtractionContext(normalizedQuestion);
    } catch (error) {
      if (error instanceof QuantityExtractionLimitError) {
        return invalidInputResult(rawQuestion, error.message, normalizedQuestion);
      }
      return invalidInputResult(rawQuestion, "Quantity extraction failed for this question.", normalizedQuestion);
    }
    const successes: { profile: (typeof profiles)[number]; values: FormulaValueMap }[] = [];
    const facts: ExtractedFact[] = [];
    const assumptions: string[] = [];
    const missing: string[] = [];
    let unsupported: UnsupportedCapability | undefined;
    let invalidMessage: string | undefined;
    for (const profile of profiles) {
      const outcome = extractProfileInputs(profile, context);
      facts.push(...outcome.facts);
      assumptions.push(...outcome.assumptions);
      if (outcome.ok) {
        successes.push({ profile, values: outcome.values });
        continue;
      }
      if (outcome.kind === "unsupported") {
        unsupported = outcome.unsupported;
      } else if (outcome.kind === "missing") {
        missing.push(...(outcome.missingInformation ?? []));
      } else {
        invalidMessage = outcome.message;
      }
    }
    const uniqueFacts = facts.filter((fact, index) => facts.findIndex((candidate) => candidate.label === fact.label && candidate.valueText === fact.valueText) === index);
    if (unsupported) {
      const missingAll = dedupe(missing);
      const finalMatch: IntentMatch = { ...classification.match, requiredInformation: missingAll.length ? missingAll : classification.match.requiredInformation, unsupported };
      const adjustedClassification: IntentClassification = { ...classification, match: finalMatch, unsupported };
      return earlyResult({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification: adjustedClassification,
        status: "unsupported",
        message: unsupported.message,
        facts: uniqueFacts,
        assumptions: dedupe(assumptions),
        unsupported,
      });
    }
    if (missing.length || invalidMessage) {
      const missingAll = dedupe(missing);
      if (missingAll.length) {
        const finalMatch: IntentMatch = { ...classification.match, requiredInformation: missingAll };
        const adjustedClassification: IntentClassification = { ...classification, match: finalMatch };
        return earlyResult({
          originalQuestion: rawQuestion,
          normalizedQuestion,
          classification: adjustedClassification,
          status: "needs-clarification",
          message: `Missing required information: ${missingAll.join(" ")}`,
          facts: uniqueFacts,
          assumptions: dedupe(assumptions),
          missingInformation: missingAll,
        });
      }
      return earlyResult({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        status: "invalid",
        message: invalidMessage ?? "One or more extracted quantities are invalid.",
        facts: uniqueFacts,
        assumptions: dedupe(assumptions),
      });
    }
    if (!successes.length) {
      return earlyResult({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        status: "invalid",
        message: "No formula inputs could be extracted from the question.",
        facts: uniqueFacts,
        assumptions: dedupe(assumptions),
      });
    }
    const currency = context.currency;
    const requestedRounding = detectRequestedRounding(normalizedQuestion);
    const allAssumptions = dedupe([
      ...assumptions,
      ...successes.flatMap((item) => item.profile.assumptions ?? []),
      ...successes.flatMap((item) => getKnowledgeFormula(item.profile.formulaId)?.assumptions ?? []),
      ...(requestedRounding !== undefined ? [`User requested rounded display to ${requestedRounding} decimal places.`] : []),
    ]);
    const operations: PlannedOperation[] = successes.map((item, index) => ({
      id: `op-${index + 1}`,
      kind: "formula",
      formulaId: item.profile.formulaId,
      values: item.values,
      ...(currency ? { currency } : {}),
      ...(requestedRounding !== undefined ? { roundingDecimals: requestedRounding } : {}),
      outputLabel: item.profile.objectiveLabel,
    }));
    const labels = successes.map((item) => item.profile.objectiveLabel);
    const equations = successes.flatMap((item) => {
      const expression = getKnowledgeFormula(item.profile.formulaId)?.expression;
      return expression ? [expression] : [];
    });
    const profileLimitations = successes.flatMap((item) => [
      ...(item.profile.limitations ?? []),
      ...(getKnowledgeFormula(item.profile.formulaId)?.limitations ?? []),
    ]);
    const planInput: PlanBuildInput = {
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      operations,
      knownQuantities: uniqueFacts,
      assumptions: allAssumptions,
      unitsAndCurrencies: dedupe([
        ...uniqueFacts.flatMap((fact) => [fact.unit ?? "", fact.currency ?? ""]),
        ...(currency ? [currency] : []),
      ]),
      equations,
      requestedUnknowns: labels,
      precisionAndRounding: currency
        ? "Admitted formula engine evaluates in IEEE-754 double; currency display is rounded to 2 decimal places while the unrounded double is preserved as the approximate value."
        : requestedRounding !== undefined
          ? `Admitted formula engine evaluates in IEEE-754 double; displayed result rounded to ${requestedRounding} decimal places while the unrounded double is preserved.`
          : "Admitted formula engine evaluates in IEEE-754 double precision (not arbitrary-precision decimal). Results are not symbolically rearranged.",
      resultStatus: "planned",
    };
    const run = runPlan(planInput, { signal: request.signal });
    if (run.preValidationIssues.length || run.finalValidationIssues.length) {
      return earlyResult({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        status: "invalid",
        message: planIssuesMessage(run.preValidationIssues.length ? run.preValidationIssues : run.finalValidationIssues),
        facts: uniqueFacts,
        assumptions: allAssumptions,
      });
    }
    if (run.failure) {
      return finalizeRunFailure({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        plan: run.plan,
        executions: run.executions,
        message: run.failure.message,
        facts: uniqueFacts,
        assumptions: allAssumptions,
        unsupported: run.failure.unsupportedCapability,
      });
    }
    const okExecutions = run.executions.filter((execution): execution is Extract<EngineExecution, { ok: true }> => execution.ok);
    if (okExecutions.length !== successes.length) {
      return finalizeRunFailure({
        originalQuestion: rawQuestion,
        normalizedQuestion,
        classification,
        plan: run.plan,
        executions: run.executions,
        message: "One or more formula operations did not return a result.",
        facts: uniqueFacts,
        assumptions: allAssumptions,
      });
    }
    const answers = okExecutions.map((execution) => execution.answer);
    const answer = combineAnswers(answers, labels);
    const verification = combineVerifications(okExecutions.map((execution) => execution.verification), labels);
    let sessionEntry: SessionEntry | undefined;
    if (successes.length === 1 && typeof answers[0].numericValue === "number") {
      const profile = successes[0].profile;
      const values = successes[0].values;
      sessionEntry = {
        id: nextSessionId(sessionEntries),
        originalQuestion: rawQuestion,
        normalizedQuestion,
        subject: profile.subject,
        selectedMethod: classification.match.methodSummary,
        intentId: classification.match.intentId,
        formulaId: profile.formulaId,
        formulaProfileId: profile.id,
        knownValues: values,
        knownLabels: formulaKnownLabels(profile.formulaId),
        currency,
        roundingDecimals: requestedRounding,
        resultValue: answers[0].numericValue,
        resultText: answer.text,
        resultUnit: answer.unit,
        assumptions: allAssumptions,
        operations,
        createdAt: Date.now(),
      };
    }
    return finalizeSuccess({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      plan: run.plan,
      executions: run.executions,
      answer,
      verification,
      facts: uniqueFacts,
      assumptions: allAssumptions,
      limitations: profileLimitations,
      requestedQuantity: labels.join(", "),
      sessionEntry,
    });
  }

  if (!classification.operations.length) {
    return earlyResult({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      status: "invalid",
      message: "The classifier did not produce a structured operation for this interpretation.",
    });
  }

  const operations: PlannedOperation[] = classification.operations.map((draft, index) => {
    const base = { ...draft, id: `op-${index + 1}` };
    if (draft.kind === "evaluate-expression") {
      const unit = /\b(?:radians?|rad)\b/i.test(request.question) ? "RAD"
        : /\b(?:gradians?|grads?|grad)\b/i.test(request.question) ? "GRAD"
        : /\b(?:degrees?|deg)\b|°/i.test(request.question) ? "DEG"
        : /\b(?:sin|cos|tan)\s*\([^)]*(?:π|\bpi\b)/i.test(draft.expression) ? "RAD" : "DEG";
      return { ...base, kind: "evaluate-expression", expression: draft.expression, angleUnit: request.angleUnit ?? draft.angleUnit ?? unit } as PlannedOperation;
    }
    if (draft.kind === "complex") return { ...base, kind: "complex", expression: draft.expression, angleUnit: draft.angleUnit ?? request.angleUnit ?? "RAD" } as PlannedOperation;
    if (draft.kind === "symbolic" && draft.operation === "trig-equation") {
      return { ...base, angleUnit: request.angleUnit ?? draft.angleUnit ?? "DEG" } as PlannedOperation;
    }
    return base as PlannedOperation;
  });
  let mentions;
  try {
    mentions = extractQuantityMentions(normalizedQuestion);
  } catch (error) {
    if (error instanceof QuantityExtractionLimitError) {
      return invalidInputResult(rawQuestion, error.message, normalizedQuestion);
    }
    return invalidInputResult(rawQuestion, "Quantity extraction failed for this question.", normalizedQuestion);
  }
  const facts = factsFromMentions(mentions);
  if (classification.equations?.length) {
    for (const equation of classification.equations) facts.push(makeFact("Equation", equation, { kind: "equation" }));
  }
  const assumptions = [...classification.assumptions];
  const hasEvaluate = operations.some((operation) => operation.kind === "evaluate-expression");
  const hasComplex = operations.some((operation) => operation.kind === "complex");
  if (hasEvaluate) assumptions.push(`Trigonometric angle unit for direct expression evaluation: ${request.angleUnit ?? "DEG"} (default DEG).`);
  if (hasComplex) assumptions.push(`Complex polar-angle unit: ${request.angleUnit ?? "RAD"} (default RAD).`);
  if (operations.some((operation) => operation.kind === "solve-equation" || operation.kind === "solve-system")) {
    assumptions.push("Polynomial coefficients are interpreted exactly as finite decimals/simple fractions; roots are returned exactly where the polynomial permits, otherwise as numerical/complex approximations.");
  }
  if (operations.some((operation) => operation.kind === "decimal")) {
    assumptions.push("Decimal operations use a bounded Decimal.js context; declared precision and rounding mode are applied explicitly and displayed currency rounding does not alter the stored unrounded result.");
  }
  if (operations.some((operation) => operation.kind === "symbolic")) {
    assumptions.push("Symbolic operations run through the bounded CortexJS Compute Engine adapter; only explicitly supported operations are attempted, and unsupported forms return an honest capability boundary instead of fabricated working.");
  }
  if (operations.some((operation) => operation.dependsOn?.length)) {
    assumptions.push("Dependent operations execute in declared order; each dependent expression substitutes the validated numeric result of its listed prerequisite operations only.");
  }
  const labels = operations.map((operation) => {
    switch (operation.kind) {
      case "evaluate-expression": return "Expression value";
      case "solve-equation": return "Equation solution";
      case "solve-system": return "System solution";
      case "substitute": return "Substituted value";
      case "complex": return "Complex value";
      case "matrix": return `Matrix ${operation.operation}`;
      case "vector": return `Vector ${operation.operation}`;
      case "conversion": return `Converted value`;
      case "formula": return operation.outputLabel ?? `Formula ${operation.formulaId}`;
      case "decimal": return operation.outputLabel ?? `Decimal ${operation.operation}`;
      case "symbolic": return operation.outputLabel ?? `Symbolic ${operation.operation}`;
    }
  });
  const planInput: PlanBuildInput = {
    originalQuestion: rawQuestion,
    normalizedQuestion,
    classification,
    operations,
    knownQuantities: facts,
    assumptions: dedupe(assumptions),
    requestedUnknowns: classification.requestedUnknowns ?? labels,
    equations: classification.equations,
    ...(operations.some((operation) => operation.kind === "decimal")
      ? { precisionAndRounding: "Decimal engine applies the operation's declared decimal precision and rounding mode; independent verification compares against exact rational arithmetic where available." }
      : operations.some((operation) => operation.kind === "symbolic")
        ? { precisionAndRounding: "Symbolic engine returns exact symbolic expressions where CortexJS supports them; numeric verification samples use bounded IEEE-754 double evaluation." }
        : {}),
    resultStatus: "planned",
  };
  const run = runPlan(planInput, { signal: request.signal });
  if (run.preValidationIssues.length || run.finalValidationIssues.length) {
    return earlyResult({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      status: "invalid",
      message: planIssuesMessage(run.preValidationIssues.length ? run.preValidationIssues : run.finalValidationIssues),
      facts,
      assumptions: dedupe(assumptions),
    });
  }
  if (run.failure) {
    return finalizeRunFailure({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      plan: run.plan,
      executions: run.executions,
      message: run.failure.message,
      facts,
      assumptions: dedupe(assumptions),
      unsupported: run.failure.unsupportedCapability,
    });
  }
  const okExecutions = run.executions.filter((execution): execution is Extract<EngineExecution, { ok: true }> => execution.ok);
  if (!okExecutions.length) {
    return finalizeRunFailure({
      originalQuestion: rawQuestion,
      normalizedQuestion,
      classification,
      plan: run.plan,
      executions: run.executions,
      message: "The selected engine did not return a successful result.",
      facts,
      assumptions: dedupe(assumptions),
    });
  }
  const answer = combineAnswers(okExecutions.map((execution) => execution.answer), labels);
  const verification = combineVerifications(okExecutions.map((execution) => execution.verification), labels);
  return finalizeSuccess({
    originalQuestion: rawQuestion,
    normalizedQuestion,
    classification,
    plan: run.plan,
    executions: run.executions,
    answer,
    verification,
    facts,
    assumptions: dedupe(assumptions),
    limitations: [],
    requestedQuantity: classification.match.objective,
  });
}

function FORMULA_PROFILE_LOOKUP(formulaId: string) {
  return FORMULA_PROFILES.find((profile) => profile.id === formulaId && profile.formulaId === formulaId)
    ?? FORMULA_PROFILES.find((profile) => profile.formulaId === formulaId && !profile.id.includes("blocked"));
}

export const UQS_ENGINE_IDS_FOR_DISPLAY = ENGINE_REGISTRY.map((descriptor) => descriptor.id);
