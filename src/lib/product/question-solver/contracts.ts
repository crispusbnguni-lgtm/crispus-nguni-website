export const UQS_PLAN_VERSION = 1 as const;

export const UQS_LIMITS = {
  maxQuestionCharacters: 4000,
  maxExpressionCharacters: 512,
  maxOperationsPerPlan: 8,
  maxExtractedMentions: 128,
  maxDatasetValues: 1000,
  maxSessionEntries: 5,
  maxLatexDepth: 16,
  maxNumericLiteralCharacters: 128,
  maxPlanTextCharacters: 4000,
  maxPlanExecutionMs: 5000,
  maxDecimalPrecision: 100,
  maxSymbolicCharacters: 256,
} as const;

export type SubjectId =
  | "mathematics"
  | "statistics"
  | "probability"
  | "geometry"
  | "finance"
  | "investment"
  | "business"
  | "trading"
  | "physics"
  | "engineering"
  | "computer-science"
  | "actuarial"
  | "economics"
  | "research"
  | "unknown";

export const SUBJECT_LABELS: Record<SubjectId, string> = {
  mathematics: "Mathematics",
  statistics: "Statistics",
  probability: "Probability",
  geometry: "Geometry",
  finance: "Finance",
  investment: "Investment",
  business: "Business",
  trading: "Trading",
  physics: "Physics",
  engineering: "Engineering",
  "computer-science": "Computer science",
  actuarial: "Actuarial science",
  economics: "Economics",
  research: "Research methods",
  unknown: "Unclassified",
};

export type IntentKind =
  | "evaluate"
  | "solve-equation"
  | "solve-system"
  | "substitute"
  | "matrix"
  | "vector"
  | "complex"
  | "conversion"
  | "formula"
  | "decimal"
  | "symbolic"
  | "multipart"
  | "follow-up"
  | "symbolic-unsupported"
  | "clarification"
  | "unsupported-domain";

export type UnsupportedCapability = {
  capability: string;
  code: string;
  message: string;
};

export type IntentMatch = {
  kind: IntentKind;
  intentId: string;
  label: string;
  subject: SubjectId;
  topic: string;
  objective: string;
  methodSummary: string;
  matchedRule: string;
  unsupported?: UnsupportedCapability;
  requiredInformation?: readonly string[];
};

export type QuantityKind = "number" | "currency" | "percent" | "duration" | "unit" | "word-number";

export type QuantityMention = {
  kind: QuantityKind;
  text: string;
  value: number;
  unit?: string;
  currency?: string;
  index: number;
  end: number;
};

export type ExtractedFact = {
  label: string;
  valueText: string;
  numericValue?: number;
  unit?: string;
  currency?: string;
  key?: string;
  kind: "number" | "currency" | "percent" | "quantity" | "variable" | "equation" | "dataset" | "matrix" | "vector" | "rate";
};

export type FormulaValueMap = Record<string, number | number[]>;

export type DecimalRounding =
  | "ROUND_UP"
  | "ROUND_DOWN"
  | "ROUND_CEIL"
  | "ROUND_FLOOR"
  | "ROUND_HALF_UP"
  | "ROUND_HALF_DOWN"
  | "ROUND_HALF_EVEN"
  | "ROUND_HALF_CEIL"
  | "ROUND_HALF_FLOOR";

export type OperationBase = { id: string; dependsOn?: readonly string[] };

export type PlannedOperation = OperationBase & (
  | { kind: "evaluate-expression"; expression: string; angleUnit?: "DEG" | "RAD" | "GRAD"; unit?: string }
  | { kind: "solve-equation"; equation: string; variable?: string }
  | { kind: "solve-system"; equations: string; variables?: string[] }
  | { kind: "substitute"; expression: string; assignments: Record<string, string | number> }
  | { kind: "complex"; expression: string; angleUnit?: "DEG" | "RAD" | "GRAD" }
  | { kind: "matrix"; operation: "add" | "subtract" | "multiply" | "scalar" | "transpose" | "trace" | "determinant" | "inverse"; left: string; right?: string; scalar?: string }
  | { kind: "vector"; operation: "add" | "subtract" | "dot" | "cross" | "scalar" | "norm"; left: string; right?: string; scalar?: string }
  | { kind: "conversion"; value: string; from: string; to: string }
  | { kind: "formula"; formulaId: string; values: FormulaValueMap; currency?: string; roundingDecimals?: number; outputLabel?: string }
  | {
      kind: "decimal";
      operation: "evaluate" | "simple-interest" | "compound-interest" | "percent-of" | "round";
      expression?: string;
      principal?: string;
      ratePercent?: string;
      years?: string;
      compoundsPerYear?: number;
      percent?: string;
      value?: string;
      precision?: number;
      rounding?: DecimalRounding;
      decimalPlaces?: number;
      currency?: string;
      outputLabel?: string;
    }
  | {
      kind: "symbolic";
      operation: "simplify" | "expand" | "factor" | "derivative" | "partial-derivative" | "integral" | "definite-integral" | "limit" | "solve" | "rearrange" | "stationary-points" | "inequality" | "trig-equation" | "tangent-line" | "normal-line" | "vertex";
      expression: string;
      variable?: string;
      variable2?: string;
      lower?: string;
      upper?: string;
      angleUnit?: "DEG" | "RAD" | "GRAD";
      point?: string;
      direction?: "left" | "right" | "both";
      relation?: string;
      outputLabel?: string;
    }
);

export type EngineId =
  | "exact-rational"
  | "scientific-expression"
  | "equation-solver"
  | "simultaneous-solver"
  | "substitution"
  | "complex"
  | "matrix"
  | "vector"
  | "constants"
  | "conversions"
  | "formula-registry"
  | "knowledge-formula"
  | "decimal-high-precision"
  | "symbolic-compute-engine";

export type EngineDescriptor = {
  id: EngineId;
  label: string;
  operations: readonly PlannedOperation["kind"][];
  limits: readonly string[];
  representation: string;
  verificationCapabilities: readonly string[];
  available: true;
};

export type VerificationResult = {
  verified: boolean;
  method: string;
  details: readonly string[];
  unavailableReason?: string;
};

export type EngineAnswer = {
  text: string;
  numericValue?: number | number[];
  exactText?: string;
  approximateText?: string;
  roundedText?: string;
  unit?: string;
  currency?: string;
  representation: string;
  secondaryText?: string;
  latex?: string;
  valueText?: string;
};

export type EngineExecution =
  | {
      ok: true;
      engineId: EngineId;
      operationId: string;
      answer: EngineAnswer;
      steps: readonly string[];
      verification: VerificationResult;
    }
  | {
      ok: false;
      engineId: EngineId;
      operationId: string;
      code: string;
      message: string;
      steps: readonly string[];
      unsupportedCapability?: UnsupportedCapability;
    };

export type CalculationOperationRecord = {
  id: string;
  kind: PlannedOperation["kind"];
  engineId: EngineId;
  description: string;
  status: "planned" | "executed" | "verified" | "verification-flagged" | "unsupported" | "blocked" | "clarification";
  resultSummary?: string;
};

export type CalculationPlan = {
  version: typeof UQS_PLAN_VERSION;
  originalQuestion: string;
  normalizedQuestion: string;
  subject: SubjectId;
  subjectLabel: string;
  topic: string;
  intentId: string;
  intentLabel: string;
  objective: string;
  requestedUnknowns: readonly string[];
  knownQuantities: readonly ExtractedFact[];
  unitsAndCurrencies: readonly string[];
  equations: readonly string[];
  mathematicalDomain: string;
  assumptions: readonly string[];
  missingInformation: readonly string[];
  candidateMethods: readonly string[];
  selectedMethod: string;
  requiredEngineCapabilities: readonly string[];
  operations: readonly PlannedOperation[];
  operationRecords: readonly CalculationOperationRecord[];
  intermediateResults: readonly string[];
  precisionAndRounding: string;
  verificationRequirements: readonly string[];
  unsupportedCapabilities: readonly string[];
  resultStatus: "planned" | "solved" | "solved-with-verification-flag" | "needs-clarification" | "unsupported" | "invalid";
  engineIds: readonly EngineId[];
};

export type Explanation = {
  questionInterpretation: string;
  givenInformation: readonly string[];
  requiredQuantity: string;
  method: string;
  steps: readonly string[];
  finalAnswer: string;
  verification: string;
  assumptions: readonly string[];
  limitations: readonly string[];
};

export type SessionEntry = {
  id: number;
  originalQuestion: string;
  normalizedQuestion: string;
  subject: SubjectId;
  selectedMethod: string;
  intentId: string;
  formulaId?: string;
  formulaProfileId?: string;
  knownValues?: FormulaValueMap;
  knownLabels?: Record<string, string>;
  currency?: string;
  roundingDecimals?: number;
  resultValue?: number;
  resultText: string;
  resultUnit?: string;
  assumptions: readonly string[];
  operations: readonly PlannedOperation[];
  createdAt: number;
};

export type SessionContext = {
  entries: readonly SessionEntry[];
};

export type InterpretationOverride =
  | "auto"
  | "expression"
  | "equation"
  | "system"
  | "complex"
  | "matrix"
  | "vector"
  | "conversion"
  | "formula"
  | "decimal"
  | "symbolic";

export type UniversalQuestionRequest = {
  question: string;
  angleUnit?: "DEG" | "RAD" | "GRAD";
  override?: InterpretationOverride;
  session?: SessionContext;
  signal?: AbortSignal;
};

export type UniversalQuestionResult = {
  ok: boolean;
  status: "solved" | "solved-with-verification-flag" | "needs-clarification" | "unsupported" | "invalid";
  originalQuestion: string;
  normalizedQuestion: string;
  subject: SubjectId;
  subjectLabel: string;
  intent: IntentMatch;
  plan: CalculationPlan;
  explanation: Explanation;
  answer?: {
    text: string;
    exactText?: string;
    approximateText?: string;
    roundedText?: string;
    unit?: string;
    currency?: string;
    representation: string;
    latex?: string;
  };
  verification?: VerificationResult;
  sessionEntry?: SessionEntry;
  followUpNote?: string;
  missingInformation?: readonly string[];
  unsupported?: UnsupportedCapability;
};

export function makeFact(label: string, valueText: string, options: Partial<ExtractedFact> = {}): ExtractedFact {
  return { label, valueText, kind: options.kind ?? "quantity", ...options };
}
