import { FORMULAS, calculate as calculateLegacy, type FormulaDomain } from "../formula-registry.ts";
import type { EngineId, FormulaValueMap, SubjectId } from "./contracts.ts";
import { getSpecialistKnowledgeFormula, specialistRegistrySummary } from "./specialist-formulas.ts";

export type KnowledgeVariable = {
  key: string;
  label: string;
  unit: string;
  kind?: "number" | "number-list";
  min?: number;
  max?: number;
  exclusiveMin?: boolean;
  exclusiveMax?: boolean;
  nonZero?: boolean;
  integer?: boolean;
  description: string;
};

export type KnowledgeFormulaFixture = { inputs: FormulaValueMap; expected: number };

export type KnowledgeFormula = {
  formulaId: string;
  subject: SubjectId;
  topic: string;
  objective: string;
  expression: string;
  alternativeExpressions: readonly string[];
  requiredVariables: readonly KnowledgeVariable[];
  optionalVariables: readonly KnowledgeVariable[];
  supportedUnknowns: readonly string[];
  unitDefinitions: readonly string[];
  assumptions: readonly string[];
  validityConditions: readonly string[];
  precisionRequirements: string;
  sources: readonly string[];
  compatibleEngines: readonly EngineId[];
  verificationMethods: readonly string[];
  exampleFixtures: readonly KnowledgeFormulaFixture[];
  versionHistory: readonly { version: number; note: string }[];
  limitations: readonly string[];
  outputUnit: string;
  legacyFormulaId?: string;
  calculate(inputs: FormulaValueMap): number;
};

const DOMAIN_SUBJECT: Record<FormulaDomain, SubjectId> = {
  mathematics: "mathematics",
  statistics: "statistics",
  geometry: "geometry",
  physics: "physics",
  engineering: "engineering",
  finance: "finance",
  investment: "investment",
  business: "business",
  trading: "trading",
  research: "research",
};

function legacyRecords(): KnowledgeFormula[] {
  return FORMULAS.map((formula) => ({
    formulaId: formula.id,
    subject: DOMAIN_SUBJECT[formula.domain],
    topic: formula.name,
    objective: `Calculate ${formula.name.toLowerCase()}.`,
    expression: formula.definition,
    alternativeExpressions: [],
    requiredVariables: formula.inputs.map((input) => ({
      key: input.key,
      label: input.label,
      unit: input.unit,
      kind: input.kind ?? "number",
      min: input.min,
      max: input.max,
      exclusiveMin: input.exclusiveMin,
      nonZero: input.nonZero,
      integer: input.integer,
      description: `${input.label} (${input.unit}).`,
    })),
    optionalVariables: [],
    supportedUnknowns: ["result"],
    unitDefinitions: formula.inputs.map((input) => `${input.key}: ${input.unit}`).concat(`output: ${formula.outputUnit}`),
    assumptions: formula.assumptions,
    validityConditions: formula.inputs.map((input) => {
      const conditions: string[] = [];
      if (input.min !== undefined) conditions.push(`${input.exclusiveMin ? ">" : "≥"} ${input.min}`);
      if (input.max !== undefined) conditions.push(`≤ ${input.max}`);
      if (input.integer) conditions.push("whole number");
      if (input.nonZero) conditions.push("nonzero");
      return `${input.label}: ${conditions.length ? conditions.join(", ") : "finite"}.`;
    }),
    precisionRequirements: formula.precision,
    sources: formula.provenance,
    compatibleEngines: ["formula-registry"],
    verificationMethods: ["Independent verification adapter availability is declared by the selected universal profile."],
    exampleFixtures: formula.referenceVectors.map((vector) => ({ inputs: vector.inputs, expected: vector.expected })),
    versionHistory: [{ version: formula.version, note: "Admitted Round 02 formula registry record; UQS knowledge metadata derived without changing the calculation implementation." }],
    limitations: [
      "Legacy Round 02 formula contract returns an IEEE-754 double and does not perform symbolic rearrangement automatically.",
      ...(formula.outputUnit === "currency" ? ["Currency output is rounded for financial display only when a currency context is present; stored value remains unrounded."] : []),
    ],
    outputUnit: formula.outputUnit,
    legacyFormulaId: formula.id,
    calculate: formula.calculate,
  }));
}

const OPENSTAX_FINANCE = "OpenStax Principles of Finance: https://openstax.org/details/books/principles-finance";
const OPENSTAX_STATS = "OpenStax Introductory Statistics 2e: https://openstax.org/details/books/introductory-statistics-2e";
const OPENSTAX_PHYSICS = "OpenStax University Physics Volume 1: https://openstax.org/details/books/university-physics-volume-1";
const MIT_OCW_6004 = "MIT OpenCourseWare 6.004 Computation Structures: https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/";
const INVESTOR_GOV = "Investor.gov compound interest calculator: https://www.investor.gov/financial-tools-calculators/calculators/compound-interest-calculator";

const NEW_KNOWLEDGE_FORMULAS: readonly KnowledgeFormula[] = [
  {
    formulaId: "finance.loan-payment",
    subject: "finance",
    topic: "Ordinary annuity loan repayment",
    objective: "Calculate the equal end-of-period loan payment.",
    expression: "payment = principal × r ÷ (1 − (1 + r)^−n), where r = ratePercent ÷ 100; if r = 0, payment = principal ÷ n",
    alternativeExpressions: ["payment = principal × r × (1 + r)^n ÷ ((1 + r)^n − 1)"],
    requiredVariables: [
      { key: "principal", label: "Loan principal", unit: "currency", min: 0, description: "Amount borrowed at the start." },
      { key: "ratePercent", label: "Rate per payment period", unit: "%", min: -100, exclusiveMin: true, description: "Interest rate per payment period as a percentage." },
      { key: "periods", label: "Number of payments", unit: "payments", min: 1, integer: true, description: "Positive whole number of equal payment periods." },
    ],
    optionalVariables: [],
    supportedUnknowns: ["payment"],
    unitDefinitions: ["principal: currency", "ratePercent: percent per payment period", "periods: whole payment count", "payment: currency per period"],
    assumptions: [
      "Equal payments occur at the end of each payment period (ordinary annuity).",
      "The interest rate is fixed for every period and is already expressed per payment period.",
      "No fees, insurance, taxes, prepayments or missed payments are modeled.",
    ],
    validityConditions: ["principal ≥ 0", "ratePercent > −100", "periods is a positive whole number"],
    precisionRequirements: "IEEE-754 double arithmetic; unrounded stored value; financial display rounds currency to 2 decimal places.",
    sources: [OPENSTAX_FINANCE, "Present value of an ordinary annuity solved algebraically for the level payment."],
    compatibleEngines: ["knowledge-formula", "formula-registry"],
    verificationMethods: ["Annuity present-value recomposition: payment × (1 − (1 + r)^−n) ÷ r equals principal."],
    exampleFixtures: [
      { inputs: { principal: 100, ratePercent: 0, periods: 4 }, expected: 25 },
      { inputs: { principal: 1000, ratePercent: 10, periods: 1 }, expected: 1100 },
    ],
    versionHistory: [{ version: 1, note: "Initial UQS knowledge formula derived from the ordinary-annuity present-value relation." }],
    limitations: [
      "Payment timing must be specified as period end; annuity-due payments require a different relation.",
      "Does not model variable rates, fees, tax, insurance, grace periods or irregular cash flows.",
      "Nominal annual rates for non-annual payment frequencies must be converted to a per-period rate explicitly.",
    ],
    outputUnit: "currency",
    calculate(inputs) {
      const principal = requireNumber(inputs, "principal");
      const ratePercent = requireNumber(inputs, "ratePercent");
      const periods = requireNumber(inputs, "periods");
      const r = ratePercent / 100;
      if (r === 0) return principal / periods;
      return principal * r / (1 - (1 + r) ** -periods);
    },
  },
  {
    formulaId: "probability.bayes-posterior",
    subject: "probability",
    topic: "Bayes' theorem posterior probability",
    objective: "Calculate P(A|B) from P(A), P(B|A) and P(B|not A).",
    expression: "P(A|B) = P(B|A)P(A) ÷ (P(B|A)P(A) + P(B|¬A)(1 − P(A)))",
    alternativeExpressions: ["Posterior odds = [P(A) ÷ (1 − P(A))] × [P(B|A) ÷ P(B|¬A)]; P(A|B) = odds ÷ (1 + odds)"],
    requiredVariables: [
      { key: "pA", label: "Prior probability P(A)", unit: "proportion", min: 0, max: 1, description: "Prior probability of A, as a fraction from 0 to 1." },
      { key: "pBGivenA", label: "Likelihood P(B|A)", unit: "proportion", min: 0, max: 1, description: "Probability of evidence B given A." },
      { key: "pBGivenNotA", label: "Likelihood P(B|not A)", unit: "proportion", min: 0, max: 1, description: "Probability of evidence B given A does not occur." },
    ],
    optionalVariables: [],
    supportedUnknowns: ["posterior probability"],
    unitDefinitions: ["pA, pBGivenA, pBGivenNotA, result: proportion in [0, 1]"],
    assumptions: [
      "A and ¬A form a two-event partition of the sample space.",
      "The supplied conditional probabilities describe the same evidence event B.",
      "The total probability of evidence B is positive.",
    ],
    validityConditions: ["0 ≤ pA ≤ 1", "0 ≤ pBGivenA ≤ 1", "0 ≤ pBGivenNotA ≤ 1", "P(B) = pBGivenA × pA + pBGivenNotA × (1 − pA) > 0"],
    precisionRequirements: "IEEE-754 double arithmetic; result is a dimensionless proportion, not a percentage unless converted.",
    sources: [OPENSTAX_STATS, "Bayes' theorem and the law of total probability for a binary partition."],
    compatibleEngines: ["knowledge-formula"],
    verificationMethods: ["Odds-form cross-check: prior odds multiplied by likelihood ratio and converted back to probability."],
    exampleFixtures: [
      { inputs: { pA: 0.3, pBGivenA: 0.6, pBGivenNotA: 0.2 }, expected: 0.5625 },
      { inputs: { pA: 0.5, pBGivenA: 0.8, pBGivenNotA: 0.2 }, expected: 0.8 },
    ],
    versionHistory: [{ version: 1, note: "Initial UQS knowledge formula for binary Bayes posterior probability." }],
    limitations: [
      "Only two complementary hypotheses (A and not A) are supported.",
      "Inputs are treated as exact given probabilities; uncertainty in the inputs is not propagated.",
      "Odds-form independent verification is unavailable at boundary probabilities where a likelihood or prior is 0 or 1; such results are reported as calculated only.",
    ],
    outputUnit: "proportion",
    calculate(inputs) {
      const pA = requireNumber(inputs, "pA");
      const pBGivenA = requireNumber(inputs, "pBGivenA");
      const pBGivenNotA = requireNumber(inputs, "pBGivenNotA");
      const numerator = pBGivenA * pA;
      const denominator = numerator + pBGivenNotA * (1 - pA);
      if (denominator <= 0) throw new RangeError("The evidence probability P(B) must be greater than zero.");
      return numerator / denominator;
    },
  },
  {
    formulaId: "computer-science.cpu-execution-time",
    subject: "computer-science",
    topic: "CPU execution time",
    objective: "Calculate program CPU execution time from instruction count, average CPI and clock rate.",
    expression: "time_ms = instructions × CPI ÷ clockRateHz × 1000",
    alternativeExpressions: ["CPU time (s) = instruction count × cycles per instruction ÷ clock frequency (Hz)"],
    requiredVariables: [
      { key: "instructions", label: "Instruction count", unit: "instructions", min: 0, description: "Dynamic instruction count executed." },
      { key: "cpi", label: "Average cycles per instruction", unit: "cycles/instruction", min: 0, description: "Average clock cycles per instruction." },
      { key: "clockRateHz", label: "Clock rate", unit: "Hz", min: 0, exclusiveMin: true, description: "Processor clock frequency in hertz." },
    ],
    optionalVariables: [],
    supportedUnknowns: ["execution time"],
    unitDefinitions: ["instructions: instructions", "cpi: cycles per instruction", "clockRateHz: hertz (cycles per second)", "output: milliseconds"],
    assumptions: [
      "One processor executes the program with the stated average CPI.",
      "Clock frequency is constant during execution.",
      "Average CPI already summarizes pipeline and memory behavior.",
    ],
    validityConditions: ["instructions ≥ 0", "cpi ≥ 0", "clockRateHz > 0"],
    precisionRequirements: "IEEE-754 double arithmetic; result reported in milliseconds.",
    sources: [MIT_OCW_6004, "Performance equation: CPU time = instruction count × CPI × clock cycle time."],
    compatibleEngines: ["knowledge-formula"],
    verificationMethods: ["Cycle-throughput round trip: execution time in seconds × clock rate ÷ CPI returns the original instruction count."],
    exampleFixtures: [
      { inputs: { instructions: 1_000_000, cpi: 1.5, clockRateHz: 2_000_000_000 }, expected: 0.75 },
      { inputs: { instructions: 2_000_000, cpi: 1, clockRateHz: 1_000_000_000 }, expected: 2 },
    ],
    versionHistory: [{ version: 1, note: "Initial UQS knowledge formula for single-processor average execution time." }],
    limitations: [
      "Single-processor average model only; multi-core speedup, I/O wait, power limits and detailed pipeline hazards are not modeled.",
      "Clock rate must be converted to hertz before use; the extraction profile handles GHz/MHz/kHz.",
    ],
    outputUnit: "ms",
    calculate(inputs) {
      const instructions = requireNumber(inputs, "instructions");
      const cpi = requireNumber(inputs, "cpi");
      const clockRateHz = requireNumber(inputs, "clockRateHz");
      return instructions * cpi / clockRateHz * 1000;
    },
  },
  {
    formulaId: "engineering.beam-right-reaction",
    subject: "engineering",
    topic: "Simply supported beam right reaction",
    objective: "Calculate the right support reaction for a simply supported beam carrying one vertical point load.",
    expression: "R_right = P × a ÷ L, where P is the point load, a is its distance from the left support, and L is the span",
    alternativeExpressions: ["Moment equilibrium about left support: R_right × L − P × a = 0"],
    requiredVariables: [
      { key: "load", label: "Point load", unit: "kN", min: 0, description: "Vertical downward point load magnitude." },
      { key: "distanceFromLeft", label: "Distance from left support", unit: "m", min: 0, description: "Horizontal distance from the left support to the load." },
      { key: "span", label: "Span length", unit: "m", min: 0, exclusiveMin: true, description: "Distance between the two supports." },
    ],
    optionalVariables: [],
    supportedUnknowns: ["right support reaction"],
    unitDefinitions: ["load: kN", "distanceFromLeft and span: m", "output: kN (upward magnitude)"],
    assumptions: [
      "Simply supported beam in static equilibrium with ideal pin and roller supports.",
      "One vertical point load acts between the supports; beam self-weight is negligible unless supplied as the point load.",
      "Right reaction is reported as an upward magnitude.",
    ],
    validityConditions: ["load ≥ 0", "span > 0", "0 ≤ distanceFromLeft ≤ span"],
    precisionRequirements: "IEEE-754 double arithmetic; reaction reported in kN without automatic rounding.",
    sources: [OPENSTAX_PHYSICS, "Static equilibrium: sum of moments about the left support equals zero."],
    compatibleEngines: ["knowledge-formula"],
    verificationMethods: ["Independent statics checks: moment sum about the left support equals zero and left reaction plus right reaction equals the applied load."],
    exampleFixtures: [
      { inputs: { load: 12, distanceFromLeft: 2, span: 6 }, expected: 4 },
      { inputs: { load: 10, distanceFromLeft: 3, span: 6 }, expected: 5 },
    ],
    versionHistory: [{ version: 1, note: "Initial UQS knowledge formula for one-point-load simply supported beam reactions." }],
    limitations: [
      "Single vertical point load only; distributed loads, applied moments, overhangs, moving loads, self-weight and statically indeterminate beams are not supported.",
      "Load must act between the supports.",
    ],
    outputUnit: "kN",
    calculate(inputs) {
      const load = requireNumber(inputs, "load");
      const distanceFromLeft = requireNumber(inputs, "distanceFromLeft");
      const span = requireNumber(inputs, "span");
      if (distanceFromLeft < 0 || distanceFromLeft > span) throw new RangeError("The point load must lie between the supports (0 ≤ distance from left ≤ span).");
      return load * distanceFromLeft / span;
    },
  },
  {
    formulaId: "finance.future-value-rate",
    subject: "finance",
    topic: "Compound growth rate implied by present and future amounts",
    objective: "Solve for the periodic compound rate given present value, future value and number of periods.",
    expression: "ratePercent = ((futureValue ÷ presentValue)^(1 ÷ periods) − 1) × 100",
    alternativeExpressions: ["From futureValue = presentValue × (1 + r)^periods, solve for r."],
    requiredVariables: [
      { key: "presentValue", label: "Present value", unit: "currency", min: 0, exclusiveMin: true, description: "Starting amount." },
      { key: "futureValue", label: "Future value", unit: "currency", min: 0, exclusiveMin: true, description: "Ending amount." },
      { key: "periods", label: "Periods", unit: "periods", min: 1, integer: true, description: "Positive whole number of compounding periods." },
    ],
    optionalVariables: [],
    supportedUnknowns: ["rate per period"],
    unitDefinitions: ["presentValue and futureValue: same currency", "periods: whole periods", "output: % per period"],
    assumptions: ["Single starting amount grows without deposits or withdrawals.", "The periodic rate is constant across all periods."],
    validityConditions: ["presentValue > 0", "futureValue > 0", "periods is a positive whole number"],
    precisionRequirements: "IEEE-754 double arithmetic; rate returned as percent per period.",
    sources: [INVESTOR_GOV, "Future value relation solved algebraically for the periodic rate."],
    compatibleEngines: ["knowledge-formula"],
    verificationMethods: ["Forward recomposition: presentValue × (1 + ratePercent ÷ 100)^periods equals futureValue."],
    exampleFixtures: [
      { inputs: { presentValue: 1000, futureValue: 1210, periods: 2 }, expected: 10 },
      { inputs: { presentValue: 100, futureValue: 144, periods: 2 }, expected: 20 },
    ],
    versionHistory: [{ version: 1, note: "Initial inverse orientation of the single-amount compound future-value relation." }],
    limitations: ["Supports the single-amount constant-rate relation only; cash-flow streams require other methods."],
    outputUnit: "% per period",
    calculate(inputs) {
      const presentValue = requireNumber(inputs, "presentValue");
      const futureValue = requireNumber(inputs, "futureValue");
      const periods = requireNumber(inputs, "periods");
      return ((futureValue / presentValue) ** (1 / periods) - 1) * 100;
    },
  },
  {
    formulaId: "finance.future-value-periods",
    subject: "finance",
    topic: "Compound growth periods implied by present and future amounts",
    objective: "Solve for the number of compound periods given present value, future value and periodic rate.",
    expression: "periods = ln(futureValue ÷ presentValue) ÷ ln(1 + ratePercent ÷ 100)",
    alternativeExpressions: ["From futureValue = presentValue × (1 + r)^periods, solve for periods."],
    requiredVariables: [
      { key: "presentValue", label: "Present value", unit: "currency", min: 0, exclusiveMin: true, description: "Starting amount." },
      { key: "futureValue", label: "Future value", unit: "currency", min: 0, exclusiveMin: true, description: "Ending amount." },
      { key: "ratePercent", label: "Rate per period", unit: "%", min: -100, exclusiveMin: true, description: "Periodic percentage rate; must be nonzero." },
    ],
    optionalVariables: [],
    supportedUnknowns: ["number of periods"],
    unitDefinitions: ["presentValue and futureValue: same currency", "ratePercent: % per period", "output: periods"],
    assumptions: ["Single starting amount grows without deposits or withdrawals.", "The periodic rate is constant and nonzero.", "Any fractional period returned by the logarithm is reported as a real-valued period count."],
    validityConditions: ["presentValue > 0", "futureValue > 0", "ratePercent > −100", "ratePercent ≠ 0"],
    precisionRequirements: "IEEE-754 double arithmetic via Math.log; fractional periods are approximate real values.",
    sources: [INVESTOR_GOV, "Future value relation solved algebraically for the number of periods using logarithms."],
    compatibleEngines: ["knowledge-formula"],
    verificationMethods: ["Forward recomposition: presentValue × (1 + ratePercent ÷ 100)^periods equals futureValue."],
    exampleFixtures: [
      { inputs: { presentValue: 1000, futureValue: 1210, ratePercent: 10 }, expected: 2 },
      { inputs: { presentValue: 100, futureValue: 133.1, ratePercent: 10 }, expected: 3 },
    ],
    versionHistory: [{ version: 1, note: "Initial inverse orientation of the single-amount compound future-value relation for time." }],
    limitations: ["Period count must be positive; a decreasing amount with a positive rate or increasing amount with a negative rate is rejected as inconsistent with positive elapsed periods."],
    outputUnit: "periods",
    calculate(inputs) {
      const presentValue = requireNumber(inputs, "presentValue");
      const futureValue = requireNumber(inputs, "futureValue");
      const ratePercent = requireNumber(inputs, "ratePercent");
      if (ratePercent === 0) throw new RangeError("The periodic rate must be nonzero to solve for a finite number of periods.");
      const periods = Math.log(futureValue / presentValue) / Math.log(1 + ratePercent / 100);
      if (!Number.isFinite(periods) || periods <= 0) throw new RangeError("The supplied amounts and rate do not correspond to a positive finite number of periods.");
      return periods;
    },
  },
];

function requireNumber(inputs: FormulaValueMap, key: string): number {
  const value = inputs[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`A finite numeric input is required for ${key}.`);
  return value;
}

const LEGACY_RECORDS = legacyRecords();

export const FORMULA_KNOWLEDGE: readonly KnowledgeFormula[] = [...LEGACY_RECORDS, ...NEW_KNOWLEDGE_FORMULAS];

const KNOWLEDGE_BY_ID = new Map(FORMULA_KNOWLEDGE.map((record) => [record.formulaId, record]));

export function getKnowledgeFormula(formulaId: string): KnowledgeFormula | null {
  return KNOWLEDGE_BY_ID.get(formulaId) ?? getSpecialistKnowledgeFormula(formulaId);
}

export function legacyFormulaIds(): readonly string[] {
  return FORMULAS.map((formula) => formula.id);
}

export type KnowledgeFormulaResult =
  | { ok: true; formulaId: string; version: number; value: number; outputUnit: string; assumptions: readonly string[]; provenance: readonly string[]; record: KnowledgeFormula }
  | { ok: false; code: "unknown-formula" | "invalid-input" | "calculation-overflow"; message: string };

function validateKnowledgeInputs(record: KnowledgeFormula, inputs: FormulaValueMap): string | null {
  for (const variable of record.requiredVariables) {
    const value = inputs[variable.key];
    if (variable.kind === "number-list") {
      if (!Array.isArray(value) || value.length === 0 || value.length > 10_000 || value.some((item) => !Number.isFinite(item))) return `${variable.label} must contain 1 to 10,000 finite values.`;
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value)) return `${variable.label} must be a finite number.`;
    if (variable.min !== undefined && (variable.exclusiveMin ? value <= variable.min : value < variable.min)) return `${variable.label} is outside the permitted range.`;
    if (variable.max !== undefined && (variable.exclusiveMax ? value >= variable.max : value > variable.max)) return `${variable.label} is outside the permitted range.`;
    if (variable.nonZero && value === 0) return `${variable.label} must not be zero.`;
    if (variable.integer && !Number.isInteger(value)) return `${variable.label} must be a whole number.`;
  }
  return null;
}

export function calculateKnowledgeFormula(formulaId: string, inputs: FormulaValueMap): KnowledgeFormulaResult {
  const record = getKnowledgeFormula(formulaId);
  if (!record) return { ok: false, code: "unknown-formula", message: "That formula is not in the admitted knowledge registry." };
  if (record.legacyFormulaId) {
    const legacy = calculateLegacy(record.legacyFormulaId, inputs);
    if (!legacy.ok) return { ok: false, code: legacy.code, message: legacy.message };
    return {
      ok: true,
      formulaId,
      version: legacy.formulaVersion,
      value: legacy.value,
      outputUnit: legacy.unit,
      assumptions: record.assumptions,
      provenance: record.sources,
      record,
    };
  }
  const validationError = validateKnowledgeInputs(record, inputs);
  if (validationError) return { ok: false, code: "invalid-input", message: validationError };
  try {
    const value = record.calculate(inputs);
    if (!Number.isFinite(value)) return { ok: false, code: "calculation-overflow", message: "The result is outside the supported finite numeric range." };
    return { ok: true, formulaId, version: 1, value, outputUnit: record.outputUnit, assumptions: record.assumptions, provenance: record.sources, record };
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, code: "calculation-overflow", message: error.message };
    return { ok: false, code: "invalid-input", message: error instanceof Error ? error.message : "The inputs could not be calculated." };
  }
}

export { specialistRegistrySummary };

export function knowledgeRegistrySummary() {
  const legacyIds = new Set(legacyFormulaIds());
  return {
    totalRecords: FORMULA_KNOWLEDGE.length,
    legacyRecords: LEGACY_RECORDS.length,
    newKnowledgeRecords: FORMULA_KNOWLEDGE.filter((record) => !legacyIds.has(record.formulaId)).length,
    subjects: [...new Set(FORMULA_KNOWLEDGE.map((record) => record.subject))].sort(),
  };
}
