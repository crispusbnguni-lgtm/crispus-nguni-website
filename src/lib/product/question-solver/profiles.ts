import type {
  ExtractedFact,
  FormulaValueMap,
  QuantityMention,
  SubjectId,
  UnsupportedCapability,
  VerificationResult,
} from "./contracts.ts";
import { makeFact } from "./contracts.ts";
import { formatNumber, phrasePresent } from "./normalize.ts";
import { evaluateDerivativeAtPoint, evaluateExpressionAtPoint } from "./symbolic-engine.ts";
import {
  detectCurrency,
  extractQuantityMentions,
  findCurrencyAmountAfterAliases,
  findDatasetList,
  findDurationAfterAliases,
  findMentionNearAlias,
  findNumberAfterAliases,
  findPercentAfterAliases,
  mentionDurationYears,
} from "./quantities.ts";

export type ParameterValues = Record<string, number | number[]>;

export type ExtractionContext = {
  text: string;
  lower: string;
  mentions: QuantityMention[];
  currency?: string;
};

export function createExtractionContext(text: string): ExtractionContext {
  const mentions = extractQuantityMentions(text);
  return { text, lower: text.toLowerCase(), mentions, currency: detectCurrency(text, mentions) };
}

export type ParameterExtraction = {
  value?: number | number[];
  fact?: ExtractedFact;
  missing?: string;
  assumption?: string;
  unsupported?: UnsupportedCapability;
  invalid?: string;
};

export type ProfileParameter = {
  key: string;
  label: string;
  extract(context: ExtractionContext): ParameterExtraction;
};

export type ProfilePostProcessResult = {
  missingInformation?: readonly string[];
  unsupported?: UnsupportedCapability;
  invalidMessage?: string;
  assumptions?: readonly string[];
};

export type FormulaProfile = {
  id: string;
  formulaId: string;
  subject: SubjectId;
  topic: string;
  objectiveLabel: string;
  signals: readonly (readonly string[])[];
  alternativeSignals?: readonly (readonly (readonly string[])[])[];
  excludes?: readonly string[];
  parameters: readonly ProfileParameter[];
  assumptions?: readonly string[];
  limitations?: readonly string[];
  displayUnit?: string | ((values: FormulaValueMap) => string);
  postProcess?: (values: ParameterValues, context: ExtractionContext) => ProfilePostProcessResult;
  verify: (values: FormulaValueMap, result: number, outputUnit: string) => VerificationResult;
};

export type ProfileExtractionOutcome =
  | {
      ok: true;
      values: FormulaValueMap;
      facts: ExtractedFact[];
      assumptions: string[];
      currency?: string;
      displayUnit?: string;
    }
  | {
      ok: false;
      kind: "missing" | "unsupported" | "invalid";
      missingInformation?: string[];
      message?: string;
      unsupported?: UnsupportedCapability;
      facts: ExtractedFact[];
      assumptions: string[];
    };

function close(left: number, right: number, tolerance = 1e-9): boolean {
  return Math.abs(left - right) <= tolerance * Math.max(1, Math.abs(left), Math.abs(right));
}

function verified(method: string, details: readonly string[]): VerificationResult {
  return { verified: true, method, details };
}

function failedVerification(method: string, details: readonly string[], unavailableReason: string): VerificationResult {
  return { verified: false, method, details, unavailableReason };
}

function factFromMention(label: string, mention: QuantityMention, options: { value?: number; unit?: string; kind?: ExtractedFact["kind"] } = {}): ExtractedFact {
  const value = options.value ?? mention.value;
  const unit = options.unit ?? mention.unit;
  const valueText = mention.currency
    ? `${mention.currency} ${formatNumber(value)}`
    : unit === "%"
      ? `${formatNumber(value)}%`
      : unit
        ? `${formatNumber(value)} ${unit}`
        : formatNumber(value);
  return makeFact(label, valueText, {
    numericValue: value,
    unit,
    currency: mention.currency,
    kind: options.kind ?? (mention.currency ? "currency" : unit === "%" ? "percent" : unit ? "quantity" : "number"),
  });
}

function percentParameter(key: string, label: string, aliases: readonly string[]): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      let mention = aliases.length ? findPercentAfterAliases(context.text, context.mentions, aliases) : null;
      if (!mention) {
        const allPercent = context.mentions.filter((candidate) => candidate.kind === "percent");
        if (allPercent.length === 1) mention = allPercent[0];
      }
      if (!mention) return { missing: `${label} (%)` };
      return { value: mention.value, fact: factFromMention(label, mention, { kind: "percent" }) };
    },
  };
}

function currencyParameter(key: string, label: string, aliases: readonly string[]): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      let mention = findCurrencyAmountAfterAliases(context.text, context.mentions, aliases);
      if (!mention && aliases.length === 0) {
        mention = context.mentions.find((candidate) => candidate.currency) ?? context.mentions.find((candidate) => candidate.kind === "number" || candidate.kind === "word-number") ?? null;
      }
      if (!mention) {
        const currencyMentions = context.mentions.filter((candidate) => candidate.currency);
        if (currencyMentions.length === 1) mention = currencyMentions[0];
      }
      if (!mention) return { missing: `${label} amount` };
      return { value: mention.value, fact: factFromMention(label, mention) };
    },
  };
}

function numberParameter(key: string, label: string, aliases: readonly string[]): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      const mention = findNumberAfterAliases(context.text, context.mentions, aliases);
      if (!mention) return { missing: label };
      return { value: mention.value, fact: factFromMention(label, mention) };
    },
  };
}

function durationYearsParameter(key: string, label: string, aliases: readonly string[]): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      const mention = findDurationAfterAliases(context.text, context.mentions, aliases);
      if (!mention) return { missing: `${label} (duration in years)` };
      const years = mentionDurationYears(mention);
      if (years === null) return { missing: `${label} (duration in years)` };
      const assumption = mention.unit === "year" ? undefined : `Converted ${label} from ${mention.unit} to years using 1 year = 12 months = 52 weeks = 365 days.`;
      return {
        value: years,
        fact: factFromMention(label, mention, { value: years, unit: "year" }),
        assumption,
      };
    },
  };
}

function listParameter(key: string, label: string, markers?: readonly string[]): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      const selected = findDatasetList(context.text, context.mentions, markers);
      if (!selected.length) return { missing: `${label} (at least two numeric values)` };
      const values = selected.map((mention) => mention.value);
      const fact = makeFact(label, values.map((value) => formatNumber(value)).join(", "), { kind: "dataset" });
      return { value: values, fact };
    },
  };
}

type PhysicalSpec = {
  units: readonly string[];
  factors: Record<string, number>;
  baseUnit: string;
  dimension: string;
};

const LENGTH_SPEC: PhysicalSpec = {
  units: ["km", "m", "cm", "mm", "mi", "ft", "yd"],
  factors: { km: 1000, m: 1, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, yd: 0.9144 },
  baseUnit: "m",
  dimension: "length",
};
const MASS_SPEC: PhysicalSpec = {
  units: ["kg", "g", "mg", "t", "lb", "oz"],
  factors: { kg: 1, g: 0.001, mg: 0.000001, t: 1000, lb: 0.45359237, oz: 0.028349523125 },
  baseUnit: "kg",
  dimension: "mass",
};
const TIME_SPEC: PhysicalSpec = {
  units: ["second", "minute", "hour", "day", "week"],
  factors: { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800 },
  baseUnit: "s",
  dimension: "time",
};
const FORCE_SPEC: PhysicalSpec = {
  units: ["N", "kN", "lbf", "kgf"],
  factors: { N: 1, kN: 1000, lbf: 4.4482216152605, kgf: 9.80665 },
  baseUnit: "N",
  dimension: "force",
};
const BEAM_LOAD_SPEC: PhysicalSpec = {
  units: ["kN", "N", "lbf", "kgf"],
  factors: { kN: 1, N: 0.001, lbf: 0.0044482216152605, kgf: 0.00980665 },
  baseUnit: "kN",
  dimension: "force",
};
const AREA_SPEC: PhysicalSpec = {
  units: ["m2", "cm2", "km2", "ha", "acre", "ft2"],
  factors: { m2: 1, cm2: 0.0001, km2: 1_000_000, ha: 10_000, acre: 4046.8564224, ft2: 0.09290304 },
  baseUnit: "m²",
  dimension: "area",
};
const VOLUME_SPEC: PhysicalSpec = {
  units: ["m3", "cm3", "L", "mL", "galUS"],
  factors: { m3: 1, cm3: 0.000001, L: 0.001, mL: 0.000001, galUS: 0.003785411784 },
  baseUnit: "m³",
  dimension: "volume",
};
const SPEED_SPEC: PhysicalSpec = {
  units: ["m/s", "km/h", "mph", "ft/s", "knot"],
  factors: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, "ft/s": 0.3048, knot: 463 / 900 },
  baseUnit: "m/s",
  dimension: "speed",
};
const ACCELERATION_SPEC: PhysicalSpec = {
  units: ["m/s2", "m/s"],
  factors: { "m/s2": 1, "m/s": 1 },
  baseUnit: "m/s²",
  dimension: "acceleration",
};
const VOLTAGE_SPEC: PhysicalSpec = { units: ["V"], factors: { V: 1 }, baseUnit: "V", dimension: "voltage" };
const CURRENT_SPEC: PhysicalSpec = { units: ["A"], factors: { A: 1 }, baseUnit: "A", dimension: "current" };
const RESISTANCE_SPEC: PhysicalSpec = { units: ["ohm"], factors: { ohm: 1 }, baseUnit: "Ω", dimension: "resistance" };

function findPhysicalMention(context: ExtractionContext, aliases: readonly string[], spec: PhysicalSpec): QuantityMention | null {
  const allowed = spec.units;
  const nearAlias = aliases.length
    ? findMentionNearAlias(context.text, context.mentions, aliases, { units: allowed, window: 56 })
    : null;
  if (nearAlias) return nearAlias;
  const fallbackUnit = context.mentions.find((mention) => mention.unit !== undefined && allowed.includes(mention.unit));
  if (fallbackUnit) return fallbackUnit;
  if (aliases.length) {
    const plain = findMentionNearAlias(context.text, context.mentions, aliases, {
      kinds: ["number", "word-number"],
      window: 40,
    });
    if (plain && !plain.currency && plain.kind !== "percent") return plain;
  }
  return null;
}

function makePhysicalParameter(key: string, label: string, aliases: readonly string[], spec: PhysicalSpec): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      const mention = findPhysicalMention(context, aliases, spec);
      if (!mention) return { missing: `${label} (${spec.dimension}, e.g. ${spec.baseUnit})` };
      if (mention.currency || mention.kind === "percent") return { missing: `${label} (${spec.dimension}, e.g. ${spec.baseUnit})` };
      let factor = 1;
      let assumption: string | undefined;
      if (mention.unit && mention.unit in spec.factors) {
        factor = spec.factors[mention.unit];
        if (mention.unit !== spec.baseUnit && factor !== 1) assumption = `Converted ${label} from ${mention.unit} to ${spec.baseUnit}.`;
      } else if (!mention.unit) {
        assumption = `No unit was supplied for ${label}; the numeric value was interpreted in ${spec.baseUnit}.`;
      } else {
        return { missing: `${label} (${spec.dimension}, e.g. ${spec.baseUnit})` };
      }
      const converted = mention.value * factor;
      return {
        value: converted,
        fact: makeFact(label, `${formatNumber(converted)} ${spec.baseUnit}`, {
          numericValue: converted,
          unit: spec.baseUnit,
          kind: "quantity",
        }),
        assumption,
      };
    },
  };
}

function physicalParameter(key: string, label: string, aliases: readonly string[], spec: PhysicalSpec): ProfileParameter {
  return makePhysicalParameter(key, label, aliases, spec);
}

function circleRadiusParameter(): ProfileParameter {
  return {
    key: "radius",
    label: "Radius",
    extract(context) {
      const radius = makePhysicalParameter("radius", "Radius", ["radius", "r ="], LENGTH_SPEC).extract(context);
      if (radius.value !== undefined) return radius;
      const diameter = makePhysicalParameter("diameter", "Diameter", ["diameter"], LENGTH_SPEC).extract(context);
      if (typeof diameter.value === "number") {
        const converted = diameter.value / 2;
        return {
          value: converted,
          fact: makeFact("Radius", `${formatNumber(converted)} m`, { numericValue: converted, unit: "m", kind: "quantity" }),
          assumption: "Diameter was supplied; radius is half the diameter.",
        };
      }
      return { missing: "Radius or diameter (length)" };
    },
  };
}

function measureValues(values: FormulaValueMap, key: string): number[] {
  const value = values[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is number => typeof item === "number" && Number.isFinite(item));
}
function measureValue(values: FormulaValueMap, key: string): number {
  const value = values[key];
  return typeof value === "number" ? value : Number.NaN;
}

function sumSquaredDeviations(values: number[], center: number): number {
  return values.reduce((sum, value) => sum + (value - center) ** 2, 0);
}

const VERIFY_MEAN = (values: FormulaValueMap, result: number) => {
  const observations = measureValues(values, "values");
  const sum = observations.reduce((total, value) => total + value, 0);
  return close(result * observations.length, sum)
    ? verified("Sum consistency check", [`mean × count = ${formatNumber(result * observations.length)} matches the observation sum ${formatNumber(sum)}.`])
    : failedVerification("Sum consistency check", [`mean × count = ${formatNumber(result * observations.length)} does not match the observation sum ${formatNumber(sum)}.`], "Consistency check failed.");
};

const VERIFY_MEDIAN = (values: FormulaValueMap, result: number) => {
  const observations = [...measureValues(values, "values")].sort((left, right) => left - right);
  const middle = Math.floor(observations.length / 2);
  const expected = observations.length % 2 ? observations[middle] : (observations[middle - 1] + observations[middle]) / 2;
  return close(result, expected)
    ? verified("Ordered-position check", [`Sorted middle observation(s) give ${formatNumber(expected)}.`])
    : failedVerification("Ordered-position check", [`Sorted middle observation(s) give ${formatNumber(expected)}.`], "Consistency check failed.");
};

const VERIFY_RANGE = (values: FormulaValueMap, result: number) => {
  const observations = measureValues(values, "values");
  const span = Math.max(...observations) - Math.min(...observations);
  return close(result, span)
    ? verified("Extreme-value difference check", [`Maximum minus minimum equals ${formatNumber(span)}.`])
    : failedVerification("Extreme-value difference check", [`Maximum minus minimum equals ${formatNumber(span)}.`], "Consistency check failed.");
};

const VERIFY_SAMPLE_VARIANCE = (values: FormulaValueMap, result: number) => {
  const observations = measureValues(values, "values");
  const sum = observations.reduce((total, value) => total + value, 0);
  const mean = sum / observations.length;
  const totalSquares = sumSquaredDeviations(observations, mean);
  const recomposed = result * (observations.length - 1);
  return result >= 0 && close(recomposed, totalSquares)
    ? verified("Squared-deviation recomposition", [`Variance × (n − 1) = ${formatNumber(recomposed)} matches the sum of squared deviations ${formatNumber(totalSquares)}.`])
    : failedVerification("Squared-deviation recomposition", [`Variance × (n − 1) = ${formatNumber(recomposed)} versus squared-deviation sum ${formatNumber(totalSquares)}.`], "Consistency check failed.");
};

const VERIFY_POPULATION_VARIANCE = (values: FormulaValueMap, result: number) => {
  const observations = measureValues(values, "values");
  const sum = observations.reduce((total, value) => total + value, 0);
  const mean = sum / observations.length;
  const totalSquares = sumSquaredDeviations(observations, mean);
  const recomposed = result * observations.length;
  return result >= 0 && close(recomposed, totalSquares)
    ? verified("Squared-deviation recomposition", [`Variance × N = ${formatNumber(recomposed)} matches the sum of squared deviations ${formatNumber(totalSquares)}.`])
    : failedVerification("Squared-deviation recomposition", [`Variance × N = ${formatNumber(recomposed)} versus squared-deviation sum ${formatNumber(totalSquares)}.`], "Consistency check failed.");
};

const VERIFY_SAMPLE_SD = (values: FormulaValueMap, result: number) => {
  const variance = result * result;
  const check = VERIFY_SAMPLE_VARIANCE(values, variance);
  if (!check.verified) return check;
  return verified("Squared-deviation recomposition through variance", [`Standard deviation squared equals ${formatNumber(variance)}; variance × (n − 1) matches the sum of squared deviations.`]);
};

const VERIFY_POPULATION_SD = (values: FormulaValueMap, result: number) => {
  const variance = result * result;
  const check = VERIFY_POPULATION_VARIANCE(values, variance);
  if (!check.verified) return check;
  return verified("Squared-deviation recomposition through variance", [`Standard deviation squared equals ${formatNumber(variance)}; variance × N matches the sum of squared deviations.`]);
};

const VERIFY_GEOMETRIC_MEAN = (values: FormulaValueMap, result: number) => {
  const observations = measureValues(values, "values");
  if (result <= 0) return failedVerification("Log-product check", ["Geometric mean must be positive."], "Consistency check failed.");
  const left = observations.length * Math.log(result);
  const right = observations.reduce((total, value) => total + Math.log(value), 0);
  return close(left, right)
    ? verified("Log-product check", [`n × ln(result) = ${formatNumber(left)} matches Σ ln(value) = ${formatNumber(right)}.`])
    : failedVerification("Log-product check", [`n × ln(result) = ${formatNumber(left)} versus Σ ln(value) = ${formatNumber(right)}.`], "Consistency check failed.");
};

const VERIFY_HARMONIC_MEAN = (values: FormulaValueMap, result: number) => {
  const observations = measureValues(values, "values");
  if (result <= 0) return failedVerification("Reciprocal-sum check", ["Harmonic mean must be positive."], "Consistency check failed.");
  const reciprocalSum = observations.reduce((total, value) => total + 1 / value, 0);
  const expected = observations.length / reciprocalSum;
  return close(result, expected)
    ? verified("Reciprocal-sum check", [`n ÷ Σ(1/value) equals ${formatNumber(expected)}.`])
    : failedVerification("Reciprocal-sum check", [`n ÷ Σ(1/value) equals ${formatNumber(expected)}.`], "Consistency check failed.");
};

function unsupportedTimingProfile(formulaId: string, signals: readonly (readonly string[])[], alternatives?: FormulaProfile["alternativeSignals"]): FormulaProfile {
  return {
    id: `${formulaId}.annuity-due-blocked`,
    formulaId,
    subject: "finance",
    topic: "Annuity-due timing",
    objectiveLabel: "Calculate an annuity-due result",
    signals: [...signals, ["due", "beginning of each", "beginning of every", "in advance", "annuity-due"]],
    alternativeSignals: alternatives,
    parameters: [],
    postProcess() {
      return {
        unsupported: {
          capability: "annuity-due financial relation",
          code: "unsupported-annuity-timing",
          message: "Beginning-of-period (annuity-due) payment timing is recognized, but the admitted finance registry contains only ordinary-annuity (end-of-period) relations. No numerical result is fabricated.",
        },
      };
    },
    verify() {
      return failedVerification("Not executed", ["Annuity-due calculation was not executed."], "Formula not implemented.");
    },
  };
}

function loanTimingPostProcess(profileLabel: string): (values: ParameterValues, context: ExtractionContext) => ProfilePostProcessResult {
  return (_values, context) => {
    const due = /\bannuity[- ]due\b|\bbeginning of (?:each|every)|\bstart of (?:each|every)|\bin advance\b/i.test(context.text);
    if (due) {
      return {
        unsupported: {
          capability: "annuity-due payment timing",
          code: "unsupported-annuity-timing",
          message: `${profileLabel} timing is beginning-of-period (annuity due), but only end-of-period (ordinary annuity) relations are admitted.`,
        },
      };
    }
    const endTiming = /\bordinary annuity\b|\bannuity[- ]immediate\b|\bend of (?:each|every)|\bin arrears\b|\bat the end of\b/i.test(context.text);
    if (!endTiming) {
      return {
        missingInformation: [
          "Payment timing is not specified: state whether payments are made at the end of each period (ordinary annuity) or at the beginning of each period (annuity due).",
        ],
      };
    }
    if (/\bmonthly\b|\bquarterly\b|\bweekly\b|\bdaily\b|\bsemi-?annually\b|\bbi-?monthly\b/i.test(context.text)) {
      return {
        unsupported: {
          capability: "non-annual payment frequency conversion",
          code: "unsupported-payment-frequency",
          message: "This bounded universal profile supports annual payment periods only. Convert the annual rate to a per-period rate and use per-period values in the Mathematical Workbench.",
        },
      };
    }
    return {};
  };
}

function noNonAnnualFrequency(context: ExtractionContext): ProfilePostProcessResult {
  if (/\bmonthly\b|\bquarterly\b|\bweekly\b|\bdaily\b|\bsemi-?annually\b|\bbi-?monthly\b/i.test(context.text)) {
    return {
      unsupported: {
        capability: "non-annual annuity payment frequency conversion",
        code: "unsupported-payment-frequency",
        message: "This bounded universal profile supports annual payment periods only. Convert the annual rate to a per-period rate and use per-period values in the Mathematical Workbench.",
      },
    };
  }
  return {};
}

function detectRoundingRequest(text: string): number | undefined {
  const match = /\brounded?\s+(?:to\s+)?(\d+)\s+decimal\s+places?\b/i.exec(text);
  if (match) {
    const decimals = Number(match[1]);
    if (Number.isInteger(decimals) && decimals >= 0 && decimals <= 12) return decimals;
  }
  if (/\brounded\b/i.test(text)) return 2;
  return undefined;
}

type RegexNumberOptions = {
  missing: string;
  unit?: string;
  currency?: boolean;
  multiplier?: number;
  percentAsFraction?: boolean;
  integer?: boolean;
  min?: number;
  max?: number;
  exclusiveMin?: boolean;
  exclusiveMax?: boolean;
  assumption?: string;
  display?: (value: number) => string;
};

function makeNumberFact(label: string, value: number, options: { unit?: string; currency?: string; display?: string } = {}): ExtractedFact {
  const unit = options.unit;
  const display = options.display
    ?? (options.currency
      ? `${options.currency} ${formatNumber(value)}`
      : unit
        ? unit === "%"
          ? `${formatNumber(value)}%`
          : `${formatNumber(value)} ${unit}`
        : formatNumber(value));
  return makeFact(label, display, {
    numericValue: value,
    unit: options.currency ? undefined : unit,
    currency: options.currency,
    kind: options.currency ? "currency" : unit === "%" ? "percent" : unit ? "quantity" : "number",
  });
}

function aliasPattern(alias: string): RegExp {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped + "\\s*(?:of|=|is|:)?\\s*(?:[$€£]\\s*)?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(%)?", "i");
}

function regexNumberParameter(key: string, label: string, patterns: readonly (RegExp | string)[], options: RegexNumberOptions): ProfileParameter {
  return {
    key,
    label,
    extract(context) {
      for (const candidate of patterns) {
        const pattern = typeof candidate === "string" ? aliasPattern(candidate) : candidate;
        const match = pattern.exec(context.text);
        if (!match) continue;
        const raw = match[1];
        if (raw === undefined) continue;
        let value = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(value)) continue;
        const hasPercent = Boolean(match[2]?.includes("%")) || /%\s*$/.test(match[0]);
        if (options.percentAsFraction) {
          value = hasPercent ? value / 100 : value;
        }
        if (options.multiplier !== undefined) value *= options.multiplier;
        if (options.integer && !Number.isInteger(value)) {
          return { invalid: `${label} must be an integer.` };
        }
        if (options.min !== undefined && (options.exclusiveMin ? value <= options.min : value < options.min)) {
          return { invalid: `${label} must be ${options.exclusiveMin ? "greater than" : "at least"} ${options.min}.` };
        }
        if (options.max !== undefined && (options.exclusiveMax ? value >= options.max : value > options.max)) {
          return { invalid: `${label} must be ${options.exclusiveMax ? "less than" : "at most"} ${options.max}.` };
        }
        const unit = options.unit;
        const display = options.display?.(value);
        const fact = makeNumberFact(label, value, {
          unit: hasPercent && options.percentAsFraction && !options.currency && !unit ? undefined : unit,
          currency: options.currency ? context.currency ?? "USD" : undefined,
          display,
        });
        const assumption = [options.assumption, hasPercent && options.percentAsFraction ? `Converted ${label} from a percentage to a proportion.` : undefined].filter(Boolean).join(" ") || undefined;
        return { value, fact, assumption };
      }
      return { missing: options.missing };
    },
  };
}

type PreservedCircleRadius = { radius: number; unit: string; factor: number; assumption?: string };

function preservedCircleRadius(context: ExtractionContext): PreservedCircleRadius | null {
  const allowed = LENGTH_SPEC.units;
  const radius = findMentionNearAlias(context.text, context.mentions, ["radius", "r ="], { units: allowed, window: 56 });
  if (radius && radius.unit && radius.unit in LENGTH_SPEC.factors && radius.value > 0) {
    return { radius: radius.value, unit: radius.unit, factor: LENGTH_SPEC.factors[radius.unit] };
  }
  const diameter = findMentionNearAlias(context.text, context.mentions, ["diameter"], { units: allowed, window: 56 });
  if (diameter && diameter.unit && diameter.unit in LENGTH_SPEC.factors && diameter.value > 0) {
    return {
      radius: diameter.value / 2,
      unit: diameter.unit,
      factor: LENGTH_SPEC.factors[diameter.unit],
      assumption: "Diameter was supplied; radius is half the diameter.",
    };
  }
  return null;
}

function preservedCircleRadiusParameter(): ProfileParameter {
  return {
    key: "radius",
    label: "Radius",
    extract(context) {
      const found = preservedCircleRadius(context);
      if (!found) return { missing: "Radius or diameter (length)" };
      return {
        value: found.radius,
        fact: makeNumberFact("Radius", found.radius, { unit: found.unit }),
        assumption: found.assumption,
      };
    },
  };
}

function circleLengthScaleParameter(): ProfileParameter {
  return {
    key: "lengthScale",
    label: "Length unit scale",
    extract(context) {
      const found = preservedCircleRadius(context);
      if (found) return { value: found.factor };
      return { missing: "Radius or diameter (length)" };
    },
  };
}

type PreservedPythagoreanSides = { sideA: number; sideB: number; unit: string; factor: number; assumption?: string };

function preservedPythagoreanSides(context: ExtractionContext): PreservedPythagoreanSides | null {
  const allowed = LENGTH_SPEC.units;
  const lengthMentions = context.mentions.filter((mention) => !mention.currency && mention.unit !== undefined && allowed.includes(mention.unit));
  if (lengthMentions.length >= 2) {
    const first = lengthMentions[0];
    const second = lengthMentions[1];
    if (!first.unit || !second.unit) return null;
    const factor = LENGTH_SPEC.factors[first.unit];
    const secondFactor = LENGTH_SPEC.factors[second.unit];
    const converted = second.value * secondFactor / factor;
    return {
      sideA: first.value,
      sideB: converted,
      unit: first.unit,
      factor,
      assumption: first.unit !== second.unit ? `Converted side B from ${second.unit} to ${first.unit}.` : undefined,
    };
  }
  return null;
}

function pythagoreanSideParameter(key: "sideA" | "sideB"): ProfileParameter {
  return {
    key,
    label: key === "sideA" ? "Side A" : "Side B",
    extract(context) {
      const found = preservedPythagoreanSides(context);
      if (!found) return { missing: `${key === "sideA" ? "First leg" : "Second leg"} (length)` };
      const value = key === "sideA" ? found.sideA : found.sideB;
      return {
        value,
        fact: makeNumberFact(key === "sideA" ? "Side A" : "Side B", value, { unit: found.unit }),
        assumption: key === "sideB" ? found.assumption : undefined,
      };
    },
  };
}

function sideLengthScaleParameter(): ProfileParameter {
  return {
    key: "lengthScale",
    label: "Length unit scale",
    extract(context) {
      const found = preservedPythagoreanSides(context);
      if (found) return { value: found.factor };
      return { missing: "Triangle leg lengths" };
    },
  };
}

function lengthUnitFromFactor(factor: number): string {
  for (const [unit, value] of Object.entries(LENGTH_SPEC.factors)) {
    if (Math.abs(value - factor) <= 1e-12 * Math.max(1, Math.abs(value))) return unit;
  }
  return "m";
}

function unitsMatchScale(values: FormulaValueMap): string {
  return lengthUnitFromFactor(measureValue(values, "lengthScale") || 1);
}

function parseClinicalProbability(text: string, pattern: RegExp): number | null {
  const match = pattern.exec(text);
  if (!match) return null;
  const raw = Number(match[1]);
  if (!Number.isFinite(raw)) return null;
  const hasPercent = Boolean(match[2]?.includes("%")) || /%\s*$/.test(match[0]);
  if (hasPercent) return raw / 100;
  return raw;
}

function binomialCoefficientIndependent(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  const limit = Math.min(k, n - k);
  for (let index = 1; index <= limit; index++) {
    result = result * (n - limit + index) / index;
  }
  return result;
}

function permutationInputs(context: ExtractionContext): { n: number; r: number } | null {
  const partial = /\b(?:permutations?|arrangements?)\s+of\s+(\d+)\s+(?:objects?\s+|items?\s+|books?\s+)?(?:from|out of|chosen from|selected from)\s+(\d+)/i.exec(context.text)
    ?? /\b(?:arrange|choose|select|order)\s+(\d+)\s+(?:of|from)\s+(?:the\s+)?(\d+)/i.exec(context.text);
  if (partial) {
    const r = Number(partial[1]);
    const n = Number(partial[2]);
    if (Number.isInteger(n) && Number.isInteger(r) && n >= 0 && r >= 0) return { n, r };
  }
  const total = /(\d+)\s+(?:distinct\s+|different\s+)?(?:books?|objects?|items?|people|students?|letters?|digits?|tasks?)\b/i.exec(context.text);
  if (!total) return null;
  const n = Number(total[1]);
  if (!Number.isInteger(n) || n < 0) return null;
  return { n, r: n };
}

type NewtonInputs =
  | { ok: true; expression: string; x0: number; functionValue: number; derivativeValue: number }
  | { ok: false; missing?: string; unsupported?: { capability: string; code: string; message: string } };

function newtonInputs(context: ExtractionContext): NewtonInputs {
  const expressionMatch = /f\s*\(\s*x\s*\)\s*=\s*([^,;]+?)(?=\s+(?:starting|with|using|and)\b|[.;]|$)/i.exec(context.text);
  if (!expressionMatch) return { ok: false, missing: "Function definition f(x) = ..." };
  const expression = expressionMatch[1].trim();
  const x0Match = /(?:starting\s+(?:from|at)\s*(?:x\s*_?\s*\{?\s*0\s*\}?\s*=\s*)?|x\s*_?\s*\{?\s*0\s*\}?\s*=\s*)([-+]?\d*\.?\d+)/i.exec(context.text);
  if (!x0Match) return { ok: false, missing: "Starting value x_0" };
  const x0 = Number(x0Match[1]);
  if (!Number.isFinite(x0)) return { ok: false, missing: "Starting value x_0" };
  const functionValue = evaluateExpressionAtPoint(expression, "x", x0);
  const derivativeValue = evaluateDerivativeAtPoint(expression, "x", x0);
  if (functionValue === null || derivativeValue === null) {
    return {
      ok: false,
      unsupported: {
        capability: "symbolic derivative evaluation for Newton-Raphson",
        code: "unsupported-newton-expression",
        message: "The supplied function could not be parsed and differentiated by the bounded symbolic adapter.",
      },
    };
  }
  return { ok: true, expression, x0, functionValue, derivativeValue };
}

function parallelResistances(context: ExtractionContext): number[] {
  const values: number[] = [];
  const regex = /([0-9]+(?:\.[0-9]+)?)\s*-?\s*(?:ohms?|Ω)/gi;
  for (const match of context.text.matchAll(regex)) {
    const value = Number(match[1]);
    if (Number.isFinite(value)) values.push(value);
  }
  return values;
}

function parseResonantComponent(context: ExtractionContext, component: "inductance" | "capacitance"): { value: number; original: number; unit: string; factor: number } | null {
  const config = component === "inductance"
    ? {
        units: "mH|uH|µH|μH|nH|H",
        factors: { mH: 1e-3, uH: 1e-6, "µH": 1e-6, "μH": 1e-6, nH: 1e-9, H: 1 } as Record<string, number>,
        base: "H",
      }
    : {
        units: "mF|uF|µF|μF|nF|pF|F",
        factors: { mF: 1e-3, uF: 1e-6, "µF": 1e-6, "μF": 1e-6, nF: 1e-9, pF: 1e-12, F: 1 } as Record<string, number>,
        base: "F",
      };
  const pattern = new RegExp(`${component}\\s*(?:of|=|is|:)?\\s*([0-9]*\\.?[0-9]+)\\s*(${config.units})(?![A-Za-z])`, "i");
  const match = pattern.exec(context.text);
  if (!match) return null;
  const original = Number(match[1]);
  const unit = match[2];
  const factor = config.factors[unit];
  if (!Number.isFinite(original) || !factor) return null;
  return { value: original * factor, original, unit, factor };
}

function shannonProbabilities(context: ExtractionContext): number[] | { invalid: string } | null {
  const bracket = /\[([^\]]+)\]/.exec(context.text);
  const candidate = bracket ? bracket[1]
    : /(?:distribution|probabilities|probability vector)\s*(?:of|is|=|:)?\s*([0-9eE+\-.,\s]+)/i.exec(context.text)?.[1];
  if (!candidate) return null;
  const values = [...candidate.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map((match) => Number(match[0]));
  if (!values.length) return null;
  if (values.some((value) => !Number.isFinite(value) || value <= 0 || value > 1)) {
    return { invalid: "Every probability must lie in (0, 1]." };
  }
  const sum = values.reduce((total, value) => total + value, 0);
  if (Math.abs(sum - 1) > 1e-9) return { invalid: "Probabilities must sum to 1." };
  return values;
}

function compoundingFrequencyValue(context: ExtractionContext): number | null {
  const frequencies: ReadonlyArray<readonly [RegExp, number]> = [
    [/(?:compounded|convertible|compounding)\s+(?:annually|annual|yearly|once a year)/i, 1],
    [/(?:compounded|convertible|compounding)\s+(?:semi-?annually|twice a year|2 times a year)/i, 2],
    [/(?:compounded|convertible|compounding)\s+quarterly/i, 4],
    [/(?:compounded|convertible|compounding)\s+monthly/i, 12],
    [/(?:compounded|convertible|compounding)\s+weekly/i, 52],
    [/(?:compounded|convertible|compounding)\s+daily/i, 365],
  ];
  for (const [regex, value] of frequencies) if (regex.test(context.text)) return value;
  const times = /(\d+)\s+(?:times\s+)?(?:per|a)\s+year/i.exec(context.text) ?? /\bm\s*=\s*(\d+)/i.exec(context.text);
  if (times) {
    const value = Number(times[1]);
    if (Number.isInteger(value) && value >= 1) return value;
  }
  return null;
}

function parseCountToken(token: string): number {
  return Number(token.replace(/,/g, ""));
}

function excessLifeTableCounts(context: ExtractionContext): { lx: number; lxt: number } | null {
  const text = context.text;
  const lxMatch = /l\s*_?\s*\{?\s*x\s*\}?\s*(?:=|is|:)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)
    ?? /lives\s+at\s+age\s+x\s*(?:=|is|:)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)
    ?? /([0-9][0-9,]*)\s+lives\s+at\s+age\s+x\b/i.exec(text);
  const lxtMatch = /l\s*_?\s*\{?\s*x\s*\+\s*t\s*\}?\s*(?:=|is|:)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)
    ?? /lives\s+at\s+age\s+x\s*\+\s*t\s*(?:=|is|:)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)
    ?? /([0-9][0-9,]*)\s+lives\s+at\s+age\s+x\s*\+\s*t\b/i.exec(text);
  if (!lxMatch || !lxtMatch) return null;
  const lx = parseCountToken(lxMatch[1]);
  const lxt = parseCountToken(lxtMatch[1]);
  if (!Number.isFinite(lx) || !Number.isFinite(lxt)) return null;
  return { lx, lxt };
}

function conditionalSurvivalValues(context: ExtractionContext): { sx: number; sxt: number } | null {
  const text = context.text;
  const sxMatch = /S\s*\(\s*x\s*\)\s*(?:=|is|:)?\s*([0-9]*\.?[0-9]+)/i.exec(text);
  const sxtMatch = /S\s*\(\s*x\s*\+\s*t\s*\)\s*(?:=|is|:)?\s*([0-9]*\.?[0-9]+)/i.exec(text);
  if (!sxMatch || !sxtMatch) return null;
  const sx = Number(sxMatch[1]);
  const sxt = Number(sxtMatch[1]);
  if (!Number.isFinite(sx) || !Number.isFinite(sxt)) return null;
  return { sx, sxt };
}

function pooledProportionCounts(context: ExtractionContext): { x1: number; n1: number; x2: number; n2: number } | null {
  const text = context.text;
  const x1 = /\bx\s*_?\s*1\s*(?:=|is|:)?\s*(\d+)/i.exec(text);
  const n1 = /\bn\s*_?\s*1\s*(?:=|is|:)?\s*(\d+)/i.exec(text);
  const x2 = /\bx\s*_?\s*2\s*(?:=|is|:)?\s*(\d+)/i.exec(text);
  const n2 = /\bn\s*_?\s*2\s*(?:=|is|:)?\s*(\d+)/i.exec(text);
  if (x1 && n1 && x2 && n2) return { x1: Number(x1[1]), n1: Number(n1[1]), x2: Number(x2[1]), n2: Number(n2[1]) };
  const pairs = [...text.matchAll(/(\d+)\s+(?:successes?|successful(?:\s+cases)?|events?)\s+(?:in|out\s+of|from)\s+(?:a\s+sample\s+of\s+|samples?\s+of\s+)?(\d+)/gi)];
  if (pairs.length >= 2) return { x1: Number(pairs[0][1]), n1: Number(pairs[0][2]), x2: Number(pairs[1][1]), n2: Number(pairs[1][2]) };
  const ratios = [...text.matchAll(/(\d+)\s*\/\s*(\d+)/g)];
  if (ratios.length >= 2) return { x1: Number(ratios[0][1]), n1: Number(ratios[0][2]), x2: Number(ratios[1][1]), n2: Number(ratios[1][2]) };
  return null;
}

function confidenceLevelValue(context: ExtractionContext): { value: number; assumption?: string } | null {
  const match = /(?:confidence(?:\s+level)?|probability(?:\s+level)?|\bp\b)\s*(?:of|=|is|:)?\s*([0-9]*\.?[0-9]+)\s*(%)?/i.exec(context.text);
  if (!match) return null;
  const raw = Number(match[1]);
  if (!Number.isFinite(raw)) return null;
  const hasPercent = Boolean(match[2]) || /%/.test(match[0]);
  if (hasPercent) return { value: raw / 100, assumption: `Converted confidence level ${formatNumber(raw)}% to the probability ${formatNumber(raw / 100)}.` };
  if (raw > 1 && raw <= 100) return { value: raw / 100, assumption: `Interpreted confidence level ${formatNumber(raw)} as ${formatNumber(raw / 100)} (standard probability level convention).` };
  return { value: raw };
}

function expenseLoadingRatioValue(context: ExtractionContext): { value: number; assumption?: string } | null {
  const match = /(?:expense(?:s)?\s+)?(?:loading\s+(?:ratio|fraction)|loading)\s*(?:of|=|is|:)?\s*([0-9]*\.?[0-9]+)\s*(%)?/i.exec(context.text)
    ?? /\be\s*=\s*([0-9]*\.?[0-9]+)\s*(%)?/i.exec(context.text);
  if (!match) return null;
  const raw = Number(match[1]);
  if (!Number.isFinite(raw)) return null;
  const hasPercent = Boolean(match[2]) || /%/.test(match[0]);
  if (hasPercent) return { value: raw / 100, assumption: `Converted expense loading ${formatNumber(raw)}% to the fraction ${formatNumber(raw / 100)}.` };
  if (raw > 1 && raw < 100) return { value: raw / 100, assumption: `Interpreted expense loading value ${formatNumber(raw)} as ${formatNumber(raw / 100)} (percentage convention).` };
  return { value: raw };
}

function cashFlowList(context: ExtractionContext): number[] | null {
  const bracket = /\[([^\]]+)\]/.exec(context.text);
  const labelled = /(?:cash\s*flows?|CF\s*1|CF_1|payments?)\s*(?:of|are|=|:|series)?\s*([0-9][0-9eE+\-.,;\s]*)/i.exec(context.text)?.[1];
  const source = bracket?.[1] ?? labelled;
  if (!source) return null;
  const values = [...source.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map((match) => Number(match[0]));
  if (!values.length) return null;
  return values;
}

export const FORMULA_PROFILES: readonly FormulaProfile[] = [
  {
    id: "math.percentage-of",
    formulaId: "math.percentage-of",
    subject: "mathematics",
    topic: "Percentage of a value",
    objectiveLabel: "Find a percentage of a quantity",
    signals: [["percent", "percentage"]],
    excludes: ["percentage change", "percent change", "percentage increase", "percentage decrease", "effective annual", "nominal annual", "interest rate", "prevalence", "sensitivity", "specificity", "confidence", "margin of error", "paralleliz", "speedup", "credibility", "discount rate", "net present value", "annuity", "perpetuity", "resistance", "inductance", "capacitance", "stress", "memory access", "hit rate", "cache", "trapezoidal", "binomial", "exponential loss", "limited expected", "mortality", "entropy", "parallelizable", "dividend", "required return", "growth rate", "coupon", "yield to maturity", "yield per", "bond price", "macaulay", "modified duration"],
    parameters: [
      {
        key: "percentage",
        label: "Percentage",
        extract(context) {
          const percent = context.mentions.find((mention) => mention.kind === "percent");
          if (!percent) return { missing: "Percentage (%)" };
          return { value: percent.value, fact: factFromMention("Percentage", percent, { kind: "percent" }) };
        },
      },
      {
        key: "value",
        label: "Base value",
        extract(context) {
          const percent = context.mentions.find((mention) => mention.kind === "percent");
          const searchFrom = percent ? percent.end : 0;
          const ofPosition = context.lower.indexOf(" of ", searchFrom);
          const anchor = ofPosition >= 0 ? ofPosition + 4 : searchFrom;
          const mention = context.mentions.find((candidate) => candidate.index >= anchor && candidate.kind !== "percent");
          if (!mention) return { missing: "Base value" };
          return { value: mention.value, fact: factFromMention("Base value", mention) };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const value = measureValue(values, "value");
      const percentage = measureValue(values, "percentage");
      if (value === 0) {
        return close(result, 0)
          ? verified("Zero-base identity check", ["A percentage of zero is zero."])
          : failedVerification("Zero-base identity check", ["Result is nonzero for a zero base."], "Consistency check failed.");
      }
      const recovered = result / value * 100;
      return close(recovered, percentage)
        ? verified("Inverse percentage check", [`Result ÷ base × 100 = ${formatNumber(recovered)}% matches the supplied percentage ${formatNumber(percentage)}%.`])
        : failedVerification("Inverse percentage check", [`Result ÷ base × 100 = ${formatNumber(recovered)}% versus ${formatNumber(percentage)}%.`], "Consistency check failed.");
    },
  },
  {
    id: "math.percentage-change",
    formulaId: "math.percentage-change",
    subject: "mathematics",
    topic: "Percentage change",
    objectiveLabel: "Calculate percentage change between two values",
    signals: [["percentage change", "percent change", "percentage increase", "percentage decrease"]],
    parameters: [
      numberParameter("oldValue", "Old value", ["old value", "initial value", "original value", "from"]),
      numberParameter("newValue", "New value", ["new value", "final value", "changed to", "to"]),
    ],
    displayUnit: "%",
    verify(values, result) {
      const oldValue = measureValue(values, "oldValue");
      const newValue = measureValue(values, "newValue");
      const recovered = oldValue * (1 + result / 100);
      return close(recovered, newValue)
        ? verified("Relative-change recomposition", [`old × (1 + change ÷ 100) = ${formatNumber(recovered)} matches the new value.`])
        : failedVerification("Relative-change recomposition", [`old × (1 + change ÷ 100) = ${formatNumber(recovered)} versus ${formatNumber(newValue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "stats.arithmetic-mean",
    formulaId: "stats.arithmetic-mean",
    subject: "statistics",
    topic: "Arithmetic mean",
    objectiveLabel: "Find the arithmetic mean",
    signals: [["mean", "average"]],
    excludes: ["mean absolute", "mean squared", "root mean squared", "average speed", "average acceleration", "average power", "average velocity", "margin of error", "confidence interval", "standard deviation", "credibility", "premium", "memory access", "access time", "axial stress", "stress", "exponential loss", "limited expected", "paralleliz", "speedup"],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_MEAN,
  },
  {
    id: "stats.median",
    formulaId: "stats.median",
    subject: "statistics",
    topic: "Median",
    objectiveLabel: "Find the median",
    signals: [["median"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_MEDIAN,
  },
  {
    id: "stats.range",
    formulaId: "stats.range",
    subject: "statistics",
    topic: "Range",
    objectiveLabel: "Find the range",
    signals: [["range"]],
    excludes: ["interquartile", "iqr"],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_RANGE,
  },
  {
    id: "stats.sample-variance",
    formulaId: "stats.sample-variance",
    subject: "statistics",
    topic: "Sample variance",
    objectiveLabel: "Find the sample variance",
    signals: [["sample variance", "sample var"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_SAMPLE_VARIANCE,
  },
  {
    id: "stats.population-variance",
    formulaId: "stats.population-variance",
    subject: "statistics",
    topic: "Population variance",
    objectiveLabel: "Find the population variance",
    signals: [["population variance"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_POPULATION_VARIANCE,
  },
  {
    id: "stats.sample-standard-deviation",
    formulaId: "stats.sample-standard-deviation",
    subject: "statistics",
    topic: "Sample standard deviation",
    objectiveLabel: "Find the sample standard deviation",
    signals: [["sample standard deviation", "sample standard dev", "sample sd"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_SAMPLE_SD,
  },
  {
    id: "stats.population-standard-deviation",
    formulaId: "stats.population-standard-deviation",
    subject: "statistics",
    topic: "Population standard deviation",
    objectiveLabel: "Find the population standard deviation",
    signals: [["population standard deviation", "population standard dev", "population sd"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_POPULATION_SD,
  },
  {
    id: "math.geometric-mean",
    formulaId: "math.geometric-mean",
    subject: "mathematics",
    topic: "Geometric mean",
    objectiveLabel: "Find the geometric mean",
    signals: [["geometric mean"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_GEOMETRIC_MEAN,
  },
  {
    id: "math.harmonic-mean",
    formulaId: "math.harmonic-mean",
    subject: "mathematics",
    topic: "Harmonic mean",
    objectiveLabel: "Find the harmonic mean",
    signals: [["harmonic mean"]],
    parameters: [listParameter("values", "Values")],
    displayUnit: "",
    verify: VERIFY_HARMONIC_MEAN,
  },
  {
    id: "stats.sample-proportion",
    formulaId: "stats.sample-proportion",
    subject: "statistics",
    topic: "Sample proportion",
    objectiveLabel: "Find the observed sample proportion",
    signals: [["sample proportion", "proportion of successes", "observed proportion", "success proportion"]],
    parameters: [
      numberParameter("successes", "Successes", ["successes", "successful trials", "success count"]),
      numberParameter("trials", "Trials", ["trials", "total trials", "attempts", "sample size"]),
    ],
    displayUnit: "",
    verify(values, result) {
      const successes = measureValue(values, "successes");
      const trials = measureValue(values, "trials");
      return close(result * trials, successes)
        ? verified("Count recomposition", [`proportion × trials = ${formatNumber(result * trials)} matches the supplied success count.`])
        : failedVerification("Count recomposition", [`proportion × trials = ${formatNumber(result * trials)} versus ${formatNumber(successes)}.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.circle-area",
    formulaId: "geometry.circle-area",
    subject: "geometry",
    topic: "Circle area",
    objectiveLabel: "Find the area of a circle",
    signals: [["circle"], ["area"]],
    parameters: [preservedCircleRadiusParameter(), circleLengthScaleParameter()],
    displayUnit: (values) => `${unitsMatchScale(values)}²`,
    verify(values, result) {
      const radius = measureValue(values, "radius");
      if (radius === 0) return close(result, 0) ? verified("Zero-radius identity", ["A zero radius has zero area."]) : failedVerification("Zero-radius identity", ["Nonzero area for zero radius."], "Consistency check failed.");
      const recovered = result / (radius * radius);
      return close(recovered, Math.PI, 1e-9)
        ? verified("π-ratio check", [`Area ÷ radius² = ${formatNumber(recovered)} matches π.`])
        : failedVerification("π-ratio check", [`Area ÷ radius² = ${formatNumber(recovered)} versus π.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.circle-circumference",
    formulaId: "geometry.circle-circumference",
    subject: "geometry",
    topic: "Circle circumference",
    objectiveLabel: "Find the circumference of a circle",
    signals: [["circle"], ["circumference", "perimeter"]],
    parameters: [circleRadiusParameter()],
    displayUnit: "m",
    verify(values, result) {
      const radius = measureValue(values, "radius");
      if (radius === 0) return close(result, 0) ? verified("Zero-radius identity", ["A zero radius has zero circumference."]) : failedVerification("Zero-radius identity", ["Nonzero circumference for zero radius."], "Consistency check failed.");
      const recovered = result / (2 * radius);
      return close(recovered, Math.PI, 1e-9)
        ? verified("π-ratio check", [`Circumference ÷ (2 × radius) = ${formatNumber(recovered)} matches π.`])
        : failedVerification("π-ratio check", [`Circumference ÷ (2 × radius) = ${formatNumber(recovered)} versus π.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.rectangle-area",
    formulaId: "geometry.rectangle-area",
    subject: "geometry",
    topic: "Rectangle area",
    objectiveLabel: "Find the area of a rectangle",
    signals: [["rectangle", "rectangular"]],
    excludes: ["volume", "prism", "box", "cuboid"],
    parameters: [
      physicalParameter("length", "Length", ["length", "long"], LENGTH_SPEC),
      physicalParameter("width", "Width", ["width", "wide"], LENGTH_SPEC),
    ],
    displayUnit: "m²",
    verify(values, result) {
      const length = measureValue(values, "length");
      const width = measureValue(values, "width");
      if (length === 0 || width === 0) return close(result, 0) ? verified("Zero-dimension identity", ["A zero side gives zero rectangle area."]) : failedVerification("Zero-dimension identity", ["Nonzero area with a zero side."], "Consistency check failed.");
      return close(result / length, width)
        ? verified("Side-factor check", [`Area ÷ length = ${formatNumber(result / length)} matches width.`])
        : failedVerification("Side-factor check", [`Area ÷ length = ${formatNumber(result / length)} versus width ${formatNumber(width)}.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.triangle-area",
    formulaId: "geometry.triangle-area",
    subject: "geometry",
    topic: "Triangle area",
    objectiveLabel: "Find the area of a triangle",
    signals: [["triangle"], ["area"]],
    parameters: [
      physicalParameter("base", "Base", ["base"], LENGTH_SPEC),
      physicalParameter("height", "Perpendicular height", ["perpendicular height", "height"], LENGTH_SPEC),
    ],
    displayUnit: "m²",
    verify(values, result) {
      const base = measureValue(values, "base");
      const height = measureValue(values, "height");
      if (base === 0) return close(result, 0) ? verified("Zero-base identity", ["A zero base gives zero triangle area."]) : failedVerification("Zero-base identity", ["Nonzero area with zero base."], "Consistency check failed.");
      const recovered = result * 2 / base;
      return close(recovered, height)
        ? verified("Inverse-area check", [`2 × area ÷ base = ${formatNumber(recovered)} matches height.`])
        : failedVerification("Inverse-area check", [`2 × area ÷ base = ${formatNumber(recovered)} versus height ${formatNumber(height)}.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.rectangular-prism-volume",
    formulaId: "geometry.rectangular-prism-volume",
    subject: "geometry",
    topic: "Rectangular prism volume",
    objectiveLabel: "Find the volume of a rectangular prism",
    signals: [["rectangular prism", "cuboid", "rectangular box", "box-shaped", "prism"]],
    alternativeSignals: [[["volume"], ["length", "width", "height"]]],
    parameters: [
      physicalParameter("length", "Length", ["length"], LENGTH_SPEC),
      physicalParameter("width", "Width", ["width"], LENGTH_SPEC),
      physicalParameter("height", "Height", ["height"], LENGTH_SPEC),
    ],
    displayUnit: "m³",
    verify(values, result) {
      const length = measureValue(values, "length");
      const width = measureValue(values, "width");
      const height = measureValue(values, "height");
      const baseArea = length * width;
      if (baseArea === 0) return close(result, 0) ? verified("Zero-base identity", ["A zero base dimension gives zero volume."]) : failedVerification("Zero-base identity", ["Nonzero volume with a zero base dimension."], "Consistency check failed.");
      return close(result / baseArea, height)
        ? verified("Base-area check", [`Volume ÷ (length × width) = ${formatNumber(result / baseArea)} matches height.`])
        : failedVerification("Base-area check", [`Volume ÷ (length × width) = ${formatNumber(result / baseArea)} versus height ${formatNumber(height)}.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.cylinder-volume",
    formulaId: "geometry.cylinder-volume",
    subject: "geometry",
    topic: "Cylinder volume",
    objectiveLabel: "Find the volume of a right circular cylinder",
    signals: [["cylinder"], ["volume"]],
    parameters: [
      circleRadiusParameter(),
      physicalParameter("height", "Height", ["height"], LENGTH_SPEC),
    ],
    displayUnit: "m³",
    verify(values, result) {
      const radius = measureValue(values, "radius");
      const height = measureValue(values, "height");
      const baseArea = Math.PI * radius * radius;
      if (baseArea === 0) return close(result, 0) ? verified("Zero-base identity", ["A zero radius gives zero cylinder volume."]) : failedVerification("Zero-base identity", ["Nonzero volume with zero radius."], "Consistency check failed.");
      return close(result / baseArea, height)
        ? verified("Base-area check", [`Volume ÷ (π × radius²) = ${formatNumber(result / baseArea)} matches height.`])
        : failedVerification("Base-area check", [`Volume ÷ (π × radius²) = ${formatNumber(result / baseArea)} versus height.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.sphere-volume",
    formulaId: "geometry.sphere-volume",
    subject: "geometry",
    topic: "Sphere volume",
    objectiveLabel: "Find the volume of a sphere",
    signals: [["sphere"], ["volume"]],
    parameters: [circleRadiusParameter()],
    displayUnit: "m³",
    verify(values, result) {
      const radius = measureValue(values, "radius");
      const expected = 4 / 3 * Math.PI * radius ** 3;
      return close(result, expected)
        ? verified("Closed-form volume check", [`(4 ÷ 3) × π × radius³ equals ${formatNumber(expected)}.`])
        : failedVerification("Closed-form volume check", [`(4 ÷ 3) × π × radius³ equals ${formatNumber(expected)}.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.cone-volume",
    formulaId: "geometry.cone-volume",
    subject: "geometry",
    topic: "Cone volume",
    objectiveLabel: "Find the volume of a right circular cone",
    signals: [["cone"], ["volume"]],
    parameters: [circleRadiusParameter(), physicalParameter("height", "Perpendicular height", ["perpendicular height", "height"], LENGTH_SPEC)],
    displayUnit: "m³",
    verify(values, result) {
      const radius = measureValue(values, "radius");
      const height = measureValue(values, "height");
      const baseArea = Math.PI * radius * radius;
      if (baseArea === 0) return close(result, 0) ? verified("Zero-base identity", ["A zero radius gives zero cone volume."]) : failedVerification("Zero-base identity", ["Nonzero volume with zero radius."], "Consistency check failed.");
      const recovered = result * 3 / baseArea;
      return close(recovered, height)
        ? verified("Base-area check", [`3 × volume ÷ (π × radius²) = ${formatNumber(recovered)} matches height.`])
        : failedVerification("Base-area check", [`3 × volume ÷ (π × radius²) = ${formatNumber(recovered)} versus height ${formatNumber(height)}.`], "Consistency check failed.");
    },
  },
  {
    id: "geometry.pythagorean-hypotenuse",
    formulaId: "geometry.pythagorean-hypotenuse",
    subject: "geometry",
    topic: "Pythagorean hypotenuse",
    objectiveLabel: "Find the hypotenuse of a right triangle",
    signals: [["pythagorean", "hypotenuse"]],
    alternativeSignals: [[["right triangle"], ["hypotenuse", "missing side", "longest side"]]],
    parameters: [
      pythagoreanSideParameter("sideA"),
      pythagoreanSideParameter("sideB"),
      sideLengthScaleParameter(),
    ],
    displayUnit: (values) => unitsMatchScale(values),
    verify(values, result) {
      const sideA = measureValue(values, "sideA");
      const sideB = measureValue(values, "sideB");
      return close(result * result, sideA * sideA + sideB * sideB)
        ? verified("Pythagorean identity check", [`Hypotenuse² = ${formatNumber(result * result)} matches sideA² + sideB² = ${formatNumber(sideA * sideA + sideB * sideB)}.`])
        : failedVerification("Pythagorean identity check", [`Hypotenuse² = ${formatNumber(result * result)} versus sideA² + sideB² = ${formatNumber(sideA * sideA + sideB * sideB)}.`], "Consistency check failed.");
    },
  },
  {
    id: "physics.force",
    formulaId: "physics.force",
    subject: "physics",
    topic: "Force from mass and acceleration",
    objectiveLabel: "Calculate net force from mass and acceleration",
    signals: [["force"]],
    alternativeSignals: [[["mass"], ["acceleration", "accelerates"]]],
    parameters: [
      physicalParameter("mass", "Mass", ["mass"], MASS_SPEC),
      physicalParameter("acceleration", "Acceleration", ["acceleration", "accelerates at"], ACCELERATION_SPEC),
    ],
    displayUnit: "N",
    verify(values, result) {
      const mass = measureValue(values, "mass");
      if (mass === 0) return close(result, 0) ? verified("Zero-mass identity", ["Zero mass gives zero net force."]) : failedVerification("Zero-mass identity", ["Nonzero force for zero mass."], "Consistency check failed.");
      const acceleration = measureValue(values, "acceleration");
      return close(result / mass, acceleration)
        ? verified("Mass-acceleration factor check", [`Force ÷ mass = ${formatNumber(result / mass)} m/s² matches acceleration.`])
        : failedVerification("Mass-acceleration factor check", [`Force ÷ mass = ${formatNumber(result / mass)} versus acceleration ${formatNumber(acceleration)}.`], "Consistency check failed.");
    },
  },
  {
    id: "physics.average-speed",
    formulaId: "physics.average-speed",
    subject: "physics",
    topic: "Average speed",
    objectiveLabel: "Calculate average speed from distance and elapsed time",
    signals: [["speed", "velocity"]],
    alternativeSignals: [[["distance"], ["elapsed time", "time", "hours", "minutes", "seconds"]]],
    parameters: [
      physicalParameter("distance", "Distance", ["distance", "travels", "covers"], LENGTH_SPEC),
      physicalParameter("time", "Elapsed time", ["elapsed time", "time", "in", "over"], TIME_SPEC),
    ],
    displayUnit: "m/s",
    verify(values, result) {
      const time = measureValue(values, "time");
      const distance = measureValue(values, "distance");
      return close(result * time, distance)
        ? verified("Distance recomposition", [`Average speed × elapsed time = ${formatNumber(result * time)} m matches distance.`])
        : failedVerification("Distance recomposition", [`Average speed × elapsed time = ${formatNumber(result * time)} versus distance ${formatNumber(distance)}.`], "Consistency check failed.");
    },
  },
  {
    id: "physics.density",
    formulaId: "physics.density",
    subject: "physics",
    topic: "Density",
    objectiveLabel: "Calculate density from mass and volume",
    signals: [["density"]],
    parameters: [
      physicalParameter("mass", "Mass", ["mass"], MASS_SPEC),
      physicalParameter("volume", "Volume", ["volume", "occupies"], VOLUME_SPEC),
    ],
    displayUnit: "kg/m³",
    verify(values, result) {
      const volume = measureValue(values, "volume");
      const mass = measureValue(values, "mass");
      return close(result * volume, mass)
        ? verified("Mass recomposition", [`Density × volume = ${formatNumber(result * volume)} kg matches mass.`])
        : failedVerification("Mass recomposition", [`Density × volume = ${formatNumber(result * volume)} versus mass ${formatNumber(mass)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.pressure",
    formulaId: "engineering.pressure",
    subject: "engineering",
    topic: "Pressure",
    objectiveLabel: "Calculate pressure from normal force and area",
    signals: [["pressure"]],
    parameters: [
      physicalParameter("force", "Normal force", ["normal force", "force"], FORCE_SPEC),
      physicalParameter("area", "Area", ["area", "surface area"], AREA_SPEC),
    ],
    displayUnit: "Pa",
    verify(values, result) {
      const area = measureValue(values, "area");
      const force = measureValue(values, "force");
      return close(result * area, force)
        ? verified("Force recomposition", [`Pressure × area = ${formatNumber(result * area)} N matches normal force.`])
        : failedVerification("Force recomposition", [`Pressure × area = ${formatNumber(result * area)} versus force ${formatNumber(force)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.work",
    formulaId: "engineering.work",
    subject: "engineering",
    topic: "Work by a constant force",
    objectiveLabel: "Calculate work done by a constant force",
    signals: [["work"]],
    excludes: ["circuit", "electrical"],
    parameters: [
      physicalParameter("force", "Force", ["force"], FORCE_SPEC),
      physicalParameter("displacement", "Displacement", ["displacement", "distance", "moves", "over"], LENGTH_SPEC),
      {
        key: "angleDegrees",
        label: "Angle between force and displacement",
        extract(context) {
          const mention = findMentionNearAlias(context.text, context.mentions, ["angle", "at an angle", "at"], { units: ["degree", "rad", "grad"], window: 40 });
          if (!mention) {
            if (/\b(?:no angle|parallel|along the displacement|same direction)\b/i.test(context.text)) {
              return { value: 0, fact: makeFact("Angle between force and displacement", "0°", { numericValue: 0, unit: "°", kind: "quantity" }) };
            }
            return {
              value: 0,
              fact: makeFact("Angle between force and displacement", "0° (assumed parallel)", { numericValue: 0, unit: "°", kind: "quantity" }),
              assumption: "No angle was supplied; force was assumed parallel to displacement (0°).",
            };
          }
          const convert = mention.unit === "rad" ? 180 / Math.PI : mention.unit === "grad" ? 0.9 : 1;
          const degrees = mention.value * convert;
          return {
            value: degrees,
            fact: makeFact("Angle between force and displacement", `${formatNumber(degrees)}°`, { numericValue: degrees, unit: "°", kind: "quantity" }),
            assumption: mention.unit === "degree" ? undefined : `Converted angle from ${mention.unit} to degrees.`,
          };
        },
      },
    ],
    displayUnit: "J",
    verify(values, result) {
      const force = measureValue(values, "force");
      const displacement = measureValue(values, "displacement");
      const angle = measureValue(values, "angleDegrees");
      const expected = force * displacement * Math.cos(angle * Math.PI / 180);
      return close(result, expected)
        ? verified("Force-displacement recomposition", [`Force × displacement × cos(angle°) = ${formatNumber(expected)} J matches work.`])
        : failedVerification("Force-displacement recomposition", [`Force × displacement × cos(angle°) = ${formatNumber(expected)} J.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.power",
    formulaId: "engineering.power",
    subject: "engineering",
    topic: "Average power",
    objectiveLabel: "Calculate average power from work and time",
    signals: [["power"]],
    alternativeSignals: [[["work", "energy"], ["time", "seconds", "minutes", "hours"]]],
    excludes: ["electrical power", "voltage", "current"],
    parameters: [
      physicalParameter("work", "Work", ["work", "work of", "energy", "energy of"], { units: ["J", "kJ", "kWh"], factors: { J: 1, kJ: 1000, kWh: 3_600_000 }, baseUnit: "J", dimension: "energy" }),
      physicalParameter("time", "Elapsed time", ["elapsed time", "time", "in", "over"], TIME_SPEC),
    ],
    displayUnit: "W",
    verify(values, result) {
      const time = measureValue(values, "time");
      const work = measureValue(values, "work");
      return close(result * time, work)
        ? verified("Energy recomposition", [`Power × elapsed time = ${formatNumber(result * time)} J matches work.`])
        : failedVerification("Energy recomposition", [`Power × elapsed time = ${formatNumber(result * time)} versus work ${formatNumber(work)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.kinetic-energy",
    formulaId: "engineering.kinetic-energy",
    subject: "engineering",
    topic: "Kinetic energy",
    objectiveLabel: "Calculate classical translational kinetic energy",
    signals: [["kinetic energy"]],
    parameters: [
      physicalParameter("mass", "Mass", ["mass"], MASS_SPEC),
      physicalParameter("speed", "Speed", ["speed", "velocity", "moving at", "at"], SPEED_SPEC),
    ],
    displayUnit: "J",
    verify(values, result) {
      const mass = measureValue(values, "mass");
      const speed = measureValue(values, "speed");
      if (mass === 0) return close(result, 0) ? verified("Zero-mass identity", ["Zero mass gives zero kinetic energy."]) : failedVerification("Zero-mass identity", ["Nonzero kinetic energy for zero mass."], "Consistency check failed.");
      const recovered = Math.sqrt(2 * result / mass);
      return close(Math.abs(recovered), Math.abs(speed))
        ? verified("Speed recomposition", [`√(2 × energy ÷ mass) = ${formatNumber(recovered)} m/s matches speed magnitude.`])
        : failedVerification("Speed recomposition", [`√(2 × energy ÷ mass) = ${formatNumber(recovered)} versus speed ${formatNumber(speed)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.gravitational-potential-energy",
    formulaId: "engineering.gravitational-potential-energy",
    subject: "engineering",
    topic: "Gravitational potential energy change",
    objectiveLabel: "Calculate gravitational potential energy change",
    signals: [["gravitational potential energy", "potential energy"]],
    excludes: ["elastic", "spring"],
    parameters: [
      physicalParameter("mass", "Mass", ["mass"], MASS_SPEC),
      physicalParameter("g", "Gravitational field strength", ["gravitational field strength", "gravity", "acceleration due to gravity", "g ="], ACCELERATION_SPEC),
      physicalParameter("height", "Height change", ["height change", "height", "lifted", "raised"], LENGTH_SPEC),
    ],
    displayUnit: "J",
    verify(values, result) {
      const mass = measureValue(values, "mass");
      const g = measureValue(values, "g");
      const height = measureValue(values, "height");
      const expected = mass * g * height;
      return close(result, expected)
        ? verified("Energy-factor recomposition", [`mass × g × height = ${formatNumber(expected)} J matches result.`])
        : failedVerification("Energy-factor recomposition", [`mass × g × height = ${formatNumber(expected)} J.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.ohms-law-current",
    formulaId: "engineering.ohms-law-current",
    subject: "engineering",
    topic: "Ohm's law current",
    objectiveLabel: "Calculate current from voltage and resistance",
    signals: [["current"]],
    alternativeSignals: [[["voltage"], ["resistance", "resistor"]]],
    excludes: ["alternating current", "direct current motor"],
    parameters: [
      physicalParameter("voltage", "Voltage", ["voltage", "potential difference", "across"], VOLTAGE_SPEC),
      physicalParameter("resistance", "Resistance", ["resistance", "resistor"], RESISTANCE_SPEC),
    ],
    displayUnit: "A",
    verify(values, result) {
      const voltage = measureValue(values, "voltage");
      const resistance = measureValue(values, "resistance");
      return close(result * resistance, voltage)
        ? verified("Ohm's law recomposition", [`Current × resistance = ${formatNumber(result * resistance)} V matches voltage.`])
        : failedVerification("Ohm's law recomposition", [`Current × resistance = ${formatNumber(result * resistance)} versus voltage ${formatNumber(voltage)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.electrical-power",
    formulaId: "engineering.electrical-power",
    subject: "engineering",
    topic: "Electrical power",
    objectiveLabel: "Calculate electrical power from voltage and current",
    signals: [["power"]],
    alternativeSignals: [[["voltage"], ["current"]]],
    parameters: [
      physicalParameter("voltage", "Voltage", ["voltage", "potential difference", "across"], VOLTAGE_SPEC),
      physicalParameter("current", "Current", ["current"], CURRENT_SPEC),
    ],
    displayUnit: "W",
    verify(values, result) {
      const voltage = measureValue(values, "voltage");
      const current = measureValue(values, "current");
      if (voltage === 0) {
        return close(result, 0)
          ? verified("Zero-voltage identity", ["Zero voltage gives zero electrical power."])
          : failedVerification("Zero-voltage identity", ["Nonzero power with zero voltage."], "Consistency check failed.");
      }
      return close(result / voltage, current)
        ? verified("Current-factor check", [`Power ÷ voltage = ${formatNumber(result / voltage)} A matches current.`])
        : failedVerification("Current-factor check", [`Power ÷ voltage = ${formatNumber(result / voltage)} versus current ${formatNumber(current)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.acceleration",
    formulaId: "engineering.acceleration",
    subject: "engineering",
    topic: "Average acceleration",
    objectiveLabel: "Calculate average acceleration from velocity change and time",
    signals: [["acceleration"]],
    alternativeSignals: [[["initial velocity", "initial speed"], ["final velocity", "final speed"]]],
    parameters: [
      {
        key: "initialVelocity",
        label: "Initial velocity",
        extract(context) {
          if (/\b(?:starts from rest|from rest|initially at rest)\b/i.test(context.text)) {
            return { value: 0, fact: makeFact("Initial velocity", "0 m/s (starts from rest)", { numericValue: 0, unit: "m/s", kind: "quantity" }) };
          }
          return makePhysicalParameter("initialVelocity", "Initial velocity", ["initial velocity", "initial speed", "starts at"], SPEED_SPEC).extract(context);
        },
      },
      physicalParameter("finalVelocity", "Final velocity", ["final velocity", "final speed", "reaches"], SPEED_SPEC),
      physicalParameter("time", "Elapsed time", ["elapsed time", "time", "in", "over"], TIME_SPEC),
    ],
    displayUnit: "m/s²",
    verify(values, result) {
      const time = measureValue(values, "time");
      const initial = measureValue(values, "initialVelocity");
      const final = measureValue(values, "finalVelocity");
      return close(initial + result * time, final)
        ? verified("Velocity-change recomposition", [`initial velocity + acceleration × time = ${formatNumber(initial + result * time)} m/s matches final velocity.`])
        : failedVerification("Velocity-change recomposition", [`initial velocity + acceleration × time = ${formatNumber(initial + result * time)} versus ${formatNumber(final)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.beam-right-reaction",
    formulaId: "engineering.beam-right-reaction",
    subject: "engineering",
    topic: "Simply supported beam right reaction",
    objectiveLabel: "Find the right support reaction of a simply supported beam",
    signals: [["simply supported beam", "beam"], ["reaction", "support reaction"], ["right support", "right reaction", "right-hand support"]],
    parameters: [
      physicalParameter("span", "Span length", ["length of", "span", "length"], LENGTH_SPEC),
      physicalParameter("load", "Point load", ["point load", "load"], BEAM_LOAD_SPEC),
      physicalParameter("distanceFromLeft", "Distance from left support", ["from its left support", "from the left support", "from left support", "from its left end", "from the left end", "distance from left"], LENGTH_SPEC),
    ],
    displayUnit: "kN",
    verify(values, result) {
      const load = measureValue(values, "load");
      const distance = measureValue(values, "distanceFromLeft");
      const span = measureValue(values, "span");
      const momentResidual = result * span - load * distance;
      const leftReaction = load - result;
      const forceResidual = leftReaction + result - load;
      const scale = Math.max(1, Math.abs(load * span), Math.abs(load * distance));
      const momentOk = Math.abs(momentResidual) <= 1e-9 * scale;
      const forceOk = Math.abs(forceResidual) <= 1e-9 * Math.max(1, Math.abs(load));
      return momentOk && forceOk
        ? verified(
            "Static equilibrium checks",
            [
              `Moments about the left support: R_right × L − P × a = ${formatNumber(momentResidual)} kN·m (zero within tolerance).`,
              `Vertical force balance: R_left = ${formatNumber(leftReaction)} kN and R_left + R_right = ${formatNumber(leftReaction + result)} kN equals the load.`,
            ],
          )
        : failedVerification(
            "Static equilibrium checks",
            [`Moment residual ${formatNumber(momentResidual)} kN·m; force residual ${formatNumber(forceResidual)} kN.`],
            "Equilibrium checks did not close within tolerance.",
          );
    },
  },
  {
    id: "computer-science.cpu-execution-time",
    formulaId: "computer-science.cpu-execution-time",
    subject: "computer-science",
    topic: "CPU execution time",
    objectiveLabel: "Calculate program execution time",
    signals: [["execution time", "cpu time"]],
    alternativeSignals: [[["instructions"], ["cpi", "cycles per instruction"], ["ghz", "mhz", "khz", "hz", "clock rate", "clock frequency"]]],
    parameters: [
      {
        key: "instructions",
        label: "Instruction count",
        extract(context) {
          const keyword = /\binstructions?\b/i.exec(context.text);
          if (!keyword) return { missing: "Instruction count" };
          const candidates = context.mentions.filter((mention) => mention.end <= keyword.index && keyword.index - mention.end <= 28 && (mention.kind === "number" || mention.kind === "word-number" || (mention.kind === "unit" && !mention.currency)));
          const mention = candidates.at(-1);
          if (!mention) return { missing: "Instruction count" };
          if (mention.unit && !["billion", "million", "thousand"].includes(mention.unit)) return { missing: "Instruction count (plain count or scale words)" };
          return { value: mention.value, fact: factFromMention("Instruction count", mention, { unit: "instructions" }) };
        },
      },
      numberParameter("cpi", "Average CPI", ["average cpi", "avg cpi", "cpi", "cycles per instruction"]),
      {
        key: "clockRateHz",
        label: "Clock rate",
        extract(context) {
          const allowed = ["Hz", "kHz", "MHz", "GHz"];
          const factors: Record<string, number> = { Hz: 1, kHz: 1_000, MHz: 1_000_000, GHz: 1_000_000_000 };
          let mention = findMentionNearAlias(context.text, context.mentions, ["clock rate", "clock frequency", "processor runs at", "at", "running at"], { units: allowed, window: 48 });
          if (!mention) mention = context.mentions.find((candidate) => candidate.unit !== undefined && allowed.includes(candidate.unit)) ?? null;
          if (!mention || !mention.unit) return { missing: "Clock rate (Hz, kHz, MHz or GHz)" };
          const hz = mention.value * factors[mention.unit];
          return {
            value: hz,
            fact: makeFact("Clock rate", `${formatNumber(mention.value)} ${mention.unit}`, { numericValue: hz, unit: "Hz", kind: "quantity" }),
            assumption: mention.unit === "Hz" ? undefined : `Converted clock rate from ${mention.unit} to Hz.`,
          };
        },
      },
    ],
    displayUnit: "ms",
    verify(values, result) {
      const instructions = measureValue(values, "instructions");
      const cpi = measureValue(values, "cpi");
      const clockRateHz = measureValue(values, "clockRateHz");
      if (cpi === 0) {
        return close(result, 0)
          ? verified("Zero-CPI identity check", ["Zero cycles per instruction implies zero execution time."])
          : failedVerification("Zero-CPI identity check", ["Nonzero time with zero CPI."], "Consistency check failed.");
      }
      const estimatedCycles = (result / 1000) * clockRateHz;
      const recoveredInstructions = estimatedCycles / cpi;
      return close(recoveredInstructions, instructions)
        ? verified("Cycle-throughput round trip", [`Execution time (s) × clock rate ÷ CPI = ${formatNumber(recoveredInstructions)} instructions, matching the supplied instruction count.`])
        : failedVerification("Cycle-throughput round trip", [`Recovered instruction count ${formatNumber(recoveredInstructions)} versus ${formatNumber(instructions)}.`], "Consistency check failed.");
    },
  },
  {
    id: "probability.bayes-posterior",
    formulaId: "probability.bayes-posterior",
    subject: "probability",
    topic: "Bayes' theorem posterior probability",
    objectiveLabel: "Find the posterior probability P(A|B)",
    signals: [["bayes", "posterior", "p(a|b)"]],
    alternativeSignals: [
      [["p(a"], ["p(b|a", "p(b | a"]],
      [["prevalence"], ["sensitivity"], ["specificity"]],
    ],
    parameters: [
      {
        key: "pA",
        label: "P(A)",
        extract(context) {
          const match = /P\s*\(\s*A\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*(%)?/i.exec(context.text);
          if (match) {
            const value = match[2] ? Number(match[1]) / 100 : Number(match[1]);
            return { value, fact: makeFact("P(A)", formatNumber(value), { numericValue: value, kind: "number" }), assumption: match[2] ? "Converted percentage probability to a proportion." : undefined };
          }
          const prevalence = parseClinicalProbability(context.text, /prevalence\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i);
          if (prevalence !== null) {
            return { value: prevalence, fact: makeFact("P(A)", formatNumber(prevalence), { numericValue: prevalence, kind: "number" }), assumption: "Used the stated prevalence as the prior probability P(A)." };
          }
          return { missing: "Prior probability P(A)" };
        },
      },
      {
        key: "pBGivenA",
        label: "P(B|A)",
        extract(context) {
          const match = /P\s*\(\s*B\s*[|/]\s*A\s*\)\s*=\s*(\d+(?:\.\d+)?)\s*(%)?/i.exec(context.text);
          if (match) {
            const value = match[2] ? Number(match[1]) / 100 : Number(match[1]);
            return { value, fact: makeFact("P(B|A)", formatNumber(value), { numericValue: value, kind: "number" }), assumption: match[2] ? "Converted percentage probability to a proportion." : undefined };
          }
          const sensitivity = parseClinicalProbability(context.text, /sensitivity\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i);
          if (sensitivity !== null) {
            return { value: sensitivity, fact: makeFact("P(B|A)", formatNumber(sensitivity), { numericValue: sensitivity, kind: "number" }), assumption: "Used the stated test sensitivity as the likelihood P(B|A)." };
          }
          return { missing: "Likelihood P(B|A)" };
        },
      },
      {
        key: "pBGivenNotA",
        label: "P(B|not A)",
        extract(context) {
          const complement = "(?:A\\s*\\^\\s*c|A\\s*c\\b|A\\s*'|A\\s*ᶜ|A\\s*\\u1d9c|not\\s*A|¬\\s*A|A\\s+complement)";
          const regex = new RegExp(`P\\s*\\(\\s*B\\s*[|/]\\s*${complement}\\s*\\)\\s*=\\s*(\\d+(?:\\.\\d+)?)\\s*(%)?`, "i");
          const match = regex.exec(context.text);
          if (match) {
            const value = match[2] ? Number(match[1]) / 100 : Number(match[1]);
            return { value, fact: makeFact("P(B|not A)", formatNumber(value), { numericValue: value, kind: "number" }), assumption: match[2] ? "Converted percentage probability to a proportion." : undefined };
          }
          const specificity = parseClinicalProbability(context.text, /specificity\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i);
          if (specificity !== null) {
            const value = 1 - specificity;
            return { value, fact: makeFact("P(B|not A)", formatNumber(value), { numericValue: value, kind: "number" }), assumption: "Used the stated test specificity to compute the false-positive likelihood P(B|not A) = 1 − specificity." };
          }
          return { missing: "Likelihood P(B|not A)" };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const pA = measureValue(values, "pA");
      const pBGivenA = measureValue(values, "pBGivenA");
      const pBGivenNotA = measureValue(values, "pBGivenNotA");
      if (result < 0 || result > 1) return failedVerification("Posterior range and odds check", ["Posterior lies outside [0, 1]."], "Consistency check failed.");
      const interior = pA > 0 && pA < 1 && pBGivenA > 0 && pBGivenA < 1 && pBGivenNotA > 0 && pBGivenNotA < 1;
      if (!interior) {
        return failedVerification(
          "Odds-form independent cross-check",
          [`Posterior = ${formatNumber(result)} lies in the valid probability range, but the odds form is undefined at a boundary probability input.`],
          "Independent odds-form verification requires 0 < P(A) < 1 and 0 < P(B|A), P(B|not A) < 1; this boundary case was calculated but is not independently verified.",
        );
      }
      const odds = (pA / (1 - pA)) * (pBGivenA / pBGivenNotA);
      const recovered = odds / (1 + odds);
      return close(result, recovered)
        ? verified("Odds-form independent cross-check", [`Prior odds × likelihood ratio converted back to probability gives ${formatNumber(recovered)}, matching the posterior.`])
        : failedVerification("Odds-form independent cross-check", [`Odds form gives ${formatNumber(recovered)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.simple-interest",
    formulaId: "finance.simple-interest",
    subject: "finance",
    topic: "Simple interest",
    objectiveLabel: "Calculate simple interest",
    signals: [["simple interest"]],
    parameters: [
      currencyParameter("principal", "Principal", ["principal", "sum of", "invested", "loan of", "loan", "amount of"]),
      percentParameter("annualRatePercent", "Annual interest rate", ["annual interest rate", "annual rate", "interest rate", "rate of", "at"]),
      durationYearsParameter("years", "Years", ["over", "for", "after", "term of"]),
    ],
    postProcess(_values, context) {
      if (/\b(?:compounded|compound interest|accumulated value)\b/i.test(context.text)) {
        return {
          unsupported: {
            capability: "compound-interest relation inside simple-interest profile",
            code: "ambiguous-interest-method",
            message: "The question mentions both simple interest and compounding. Clarify which interest convention is intended.",
          },
        };
      }
      return {};
    },
    verify(values, result) {
      const principal = measureValue(values, "principal");
      const rate = measureValue(values, "annualRatePercent");
      const years = measureValue(values, "years");
      const total = principal + result;
      const recomposed = principal * (1 + rate / 100 * years);
      return close(total, recomposed)
        ? verified("Principal-plus-interest recomposition", [`principal + interest = ${formatNumber(total)} matches principal × (1 + rate × years).`])
        : failedVerification("Principal-plus-interest recomposition", [`principal + interest = ${formatNumber(total)} versus ${formatNumber(recomposed)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.compound-total",
    formulaId: "finance.compound-total",
    subject: "finance",
    topic: "Periodic compound growth",
    objectiveLabel: "Calculate accumulated value with periodic compounding",
    signals: [["compounded", "compounding", "compound interest"]],
    alternativeSignals: [[["quarterly", "monthly", "annually", "semi-annually", "semiannually", "daily", "weekly"]]],
    parameters: [
      currencyParameter("principal", "Principal", ["principal", "invested", "deposit of", "amount of", "value of", "of"]),
      percentParameter("annualRatePercent", "Annual interest rate", ["annual interest rate", "nominal annual rate", "interest rate", "annual rate", "rate of", "at"]),
      {
        key: "periodsPerYear",
        label: "Compounds per year",
        extract(context) {
          const patterns: readonly [RegExp, number, string][] = [
            [/\b(?:compounded|compounding|convertible)\s+(?:quarterly|four times a year|4 times a year)\b/i, 4, "quarterly"],
            [/\b(?:compounded|compounding)\s+(?:monthly|twelve times a year|12 times a year)\b/i, 12, "monthly"],
            [/\b(?:compounded|compounding)\s+(?:semi-?annually|twice a year|2 times a year)\b/i, 2, "semi-annually"],
            [/\b(?:compounded|compounding)\s+(?:weekly|52 times a year)\b/i, 52, "weekly"],
            [/\b(?:compounded|compounding)\s+(?:daily|365 times a year)\b/i, 365, "daily"],
            [/\b(?:compounded|compounding)\s+(?:annually|annual|yearly|once a year)\b/i, 1, "annually"],
          ];
          for (const [regex, value, label] of patterns) {
            if (regex.test(context.text)) {
              return { value, fact: makeFact("Compounds per year", `${value} (${label})`, { numericValue: value, kind: "number" }) };
            }
          }
          return { missing: "Compounding frequency (annually, semi-annually, quarterly, monthly, weekly or daily)" };
        },
      },
      durationYearsParameter("years", "Years", ["over", "for", "after", "in"]),
    ],
    verify(values, result) {
      const principal = measureValue(values, "principal");
      const rate = measureValue(values, "annualRatePercent");
      const periodsPerYear = measureValue(values, "periodsPerYear");
      const years = measureValue(values, "years");
      const recovered = result / (1 + rate / 100 / periodsPerYear) ** (periodsPerYear * years);
      return close(recovered, principal)
        ? verified("Discounting inverse check", [`Result discounted over ${formatNumber(periodsPerYear * years)} periods returns ${formatNumber(recovered)}, matching principal.`])
        : failedVerification("Discounting inverse check", [`Discounted result ${formatNumber(recovered)} versus principal ${formatNumber(principal)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.future-value",
    formulaId: "finance.future-value",
    subject: "finance",
    topic: "Future value of a single amount",
    objectiveLabel: "Calculate the accumulated or future value of a single amount",
    signals: [["future value", "accumulated value", "compound amount", "maturity value", "future amount"]],
    alternativeSignals: [[["invested", "invest"], ["grow", "grows", "accumulate", "after"], ["interest rate", "annual rate", "compounded"]]],
    excludes: ["annuity", "annuity-immediate", "payment", "loan", "rate increases"],
    parameters: [
      currencyParameter("presentValue", "Present amount", ["accumulated value of", "future value of", "present value of", "present amount", "principal", "invested", "investment of", "deposit of", "amount of", "of"]),
      percentParameter("ratePercent", "Rate per period", ["effective annual interest rate", "annual interest rate", "interest rate", "annual rate", "rate of", "at"]),
      durationYearsParameter("periods", "Periods", ["after", "for", "over", "in"]),
    ],
    verify(values, result) {
      const presentValue = measureValue(values, "presentValue");
      const rate = measureValue(values, "ratePercent");
      const periods = measureValue(values, "periods");
      const recovered = result / (1 + rate / 100) ** periods;
      return close(recovered, presentValue)
        ? verified("Discounting inverse check", [`Future value discounted over ${formatNumber(periods)} periods returns ${formatNumber(recovered)}, matching present amount.`])
        : failedVerification("Discounting inverse check", [`Discounted result ${formatNumber(recovered)} versus present amount ${formatNumber(presentValue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.future-value-rate",
    formulaId: "finance.future-value-rate",
    subject: "finance",
    topic: "Implied compound rate",
    objectiveLabel: "Find the periodic compound rate implied by present and future amounts",
    signals: [["future value rate", "implied rate", "interest rate", "rate of return", "find the rate", "determine the rate", "calculate the rate"]],
    alternativeSignals: [[["grows to", "grow to", "grew to", "accumulated to", "becomes", "reaches"], ["present value", "principal", "invested", "deposit", "beginning value", "initial amount"]]],
    excludes: ["simple interest", "real return", "dividend", "portfolio", "loan", "payment", "annuity"],
    parameters: [
      {
        key: "presentValue",
        label: "Present value",
        extract(context) {
          const values = context.mentions.filter((mention) => mention.currency || mention.kind === "number" || mention.kind === "word-number");
          const currencyValues = values.filter((mention) => mention.currency);
          const pool = currencyValues.length >= 2 ? currencyValues : values;
          if (pool.length < 2) return { missing: "Present value and future value" };
          return { value: pool[0].value, fact: factFromMention("Present value", pool[0]) };
        },
      },
      {
        key: "futureValue",
        label: "Future value",
        extract(context) {
          const values = context.mentions.filter((mention) => mention.currency || mention.kind === "number" || mention.kind === "word-number");
          const currencyValues = values.filter((mention) => mention.currency);
          const pool = currencyValues.length >= 2 ? currencyValues : values;
          if (pool.length < 2) return { missing: "Present value and future value" };
          return { value: pool[1].value, fact: factFromMention("Future value", pool[1]) };
        },
      },
      durationYearsParameter("periods", "Periods", ["after", "for", "over", "in"]),
    ],
    displayUnit: "% per period",
    verify(values, result) {
      const presentValue = measureValue(values, "presentValue");
      const futureValue = measureValue(values, "futureValue");
      const periods = measureValue(values, "periods");
      const recomposed = presentValue * (1 + result / 100) ** periods;
      return close(recomposed, futureValue)
        ? verified("Forward compound recomposition", [`presentValue × (1 + rate ÷ 100)^periods = ${formatNumber(recomposed)} matches future value.`])
        : failedVerification("Forward compound recomposition", [`Forward recomposition ${formatNumber(recomposed)} versus future value ${formatNumber(futureValue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.future-value-periods",
    formulaId: "finance.future-value-periods",
    subject: "finance",
    topic: "Implied compound periods",
    objectiveLabel: "Find the number of compound periods needed to reach a future value",
    signals: [["how long", "how many years", "how many periods", "number of periods", "time required", "periods required"]],
    alternativeSignals: [[["grow", "reach", "become", "accumulate"], ["interest rate", "rate of", "at", "compounded"], ["future value", "accumulated", "amount", "to"]]],
    excludes: ["annuity", "loan", "payment"],
    parameters: [
      {
        key: "presentValue",
        label: "Present value",
        extract(context) {
          const values = context.mentions.filter((mention) => mention.currency || mention.kind === "number" || mention.kind === "word-number");
          const currencyValues = values.filter((mention) => mention.currency);
          const pool = currencyValues.length >= 2 ? currencyValues : values;
          if (pool.length < 2) return { missing: "Present value and future value" };
          return { value: pool[0].value, fact: factFromMention("Present value", pool[0]) };
        },
      },
      {
        key: "futureValue",
        label: "Future value",
        extract(context) {
          const values = context.mentions.filter((mention) => mention.currency || mention.kind === "number" || mention.kind === "word-number");
          const currencyValues = values.filter((mention) => mention.currency);
          const pool = currencyValues.length >= 2 ? currencyValues : values;
          if (pool.length < 2) return { missing: "Present value and future value" };
          return { value: pool[1].value, fact: factFromMention("Future value", pool[1]) };
        },
      },
      percentParameter("ratePercent", "Rate per period", ["interest rate", "annual rate", "rate of", "at"]),
    ],
    displayUnit: "periods",
    verify(values, result) {
      const presentValue = measureValue(values, "presentValue");
      const futureValue = measureValue(values, "futureValue");
      const rate = measureValue(values, "ratePercent");
      const recomposed = presentValue * (1 + rate / 100) ** result;
      return close(recomposed, futureValue)
        ? verified("Forward compound recomposition", [`presentValue × (1 + rate ÷ 100)^periods = ${formatNumber(recomposed)} matches future value.`])
        : failedVerification("Forward compound recomposition", [`Forward recomposition ${formatNumber(recomposed)} versus future value ${formatNumber(futureValue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.present-value",
    formulaId: "finance.present-value",
    subject: "finance",
    topic: "Present value of a single amount",
    objectiveLabel: "Find the present value of a single future amount",
    signals: [["present value"]],
    excludes: ["annuity", "loan repayment", "payment stream"],
    parameters: [
      currencyParameter("futureValue", "Future amount", ["present value of", "future value", "future amount", "amount of", "receive", "worth", "of"]),
      percentParameter("ratePercent", "Rate per period", ["interest rate", "annual rate", "rate of", "at"]),
      durationYearsParameter("periods", "Periods", ["in", "after", "for", "over"]),
    ],
    verify(values, result) {
      const futureValue = measureValue(values, "futureValue");
      const rate = measureValue(values, "ratePercent");
      const periods = measureValue(values, "periods");
      const recomposed = result * (1 + rate / 100) ** periods;
      return close(recomposed, futureValue)
        ? verified("Forward accumulation check", [`Present value × (1 + rate ÷ 100)^periods = ${formatNumber(recomposed)} matches future amount.`])
        : failedVerification("Forward accumulation check", [`Forward accumulation ${formatNumber(recomposed)} versus future amount ${formatNumber(futureValue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.annuity-present-value",
    formulaId: "finance.annuity-present-value",
    subject: "finance",
    topic: "Ordinary annuity present value",
    objectiveLabel: "Find the present value of an ordinary annuity-immediate",
    signals: [["annuity"], ["present value"]],
    excludes: ["annuity due"],
    parameters: [
      currencyParameter("payment", "Payment per period", ["paying", "pays", "payment of", "payment", "deposit of", "withdrawal of", "receives"]),
      percentParameter("ratePercent", "Rate per period", ["interest rate", "annual rate", "rate of", "at"]),
      durationYearsParameter("periods", "Payment count", ["over", "for", "year", "years"]),
    ],
    postProcess: (values, context) => {
      const timing = loanTimingPostProcess("Payment stream")(values, context);
      if (timing.unsupported || timing.missingInformation) return timing;
      return noNonAnnualFrequency(context);
    },
    verify(values, result) {
      const payment = measureValue(values, "payment");
      const rate = measureValue(values, "ratePercent");
      const periods = measureValue(values, "periods");
      const r = rate / 100;
      const recovered = r === 0 ? result / periods : result * r / (1 - (1 + r) ** -periods);
      return close(recovered, payment)
        ? verified("Annuity payment inverse check", [`Solving the present-value relation for payment gives ${formatNumber(recovered)}, matching the supplied payment.`])
        : failedVerification("Annuity payment inverse check", [`Recovered payment ${formatNumber(recovered)} versus supplied payment ${formatNumber(payment)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.annuity-future-value",
    formulaId: "finance.annuity-future-value",
    subject: "finance",
    topic: "Ordinary annuity future value",
    objectiveLabel: "Find the future value of an ordinary annuity-immediate",
    signals: [["annuity"], ["future value", "accumulated value", "amount after"]],
    excludes: ["annuity due"],
    parameters: [
      currencyParameter("payment", "Payment per period", ["paying", "pays", "payment of", "payment", "deposit of", "deposits of", "contributing"]),
      percentParameter("ratePercent", "Rate per period", ["interest rate", "annual rate", "rate of", "at"]),
      durationYearsParameter("periods", "Payment count", ["over", "for", "year", "years"]),
    ],
    postProcess: (values, context) => {
      const timing = loanTimingPostProcess("Annuity payments")(values, context);
      if (timing.unsupported || timing.missingInformation) return timing;
      return noNonAnnualFrequency(context);
    },
    verify(values, result) {
      const payment = measureValue(values, "payment");
      const rate = measureValue(values, "ratePercent");
      const periods = measureValue(values, "periods");
      const r = rate / 100;
      const recovered = r === 0 ? result / periods : result * r / ((1 + r) ** periods - 1);
      return close(recovered, payment)
        ? verified("Annuity payment inverse check", [`Solving the future-value relation for payment gives ${formatNumber(recovered)}, matching the supplied payment.`])
        : failedVerification("Annuity payment inverse check", [`Recovered payment ${formatNumber(recovered)} versus supplied payment ${formatNumber(payment)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.loan-payment",
    formulaId: "finance.loan-payment",
    subject: "finance",
    topic: "Loan repayment (ordinary annuity)",
    objectiveLabel: "Find the equal end-of-period loan repayment",
    signals: [["loan", "borrow", "borrowed", "mortgage"], ["repayment", "repay", "repaid", "payment", "instalment", "installment"]],
    excludes: ["present value of", "annuity future value"],
    parameters: [
      currencyParameter("principal", "Loan principal", ["loan of", "loan principal", "loan", "principal", "borrows", "borrowed", "amount borrowed"]),
      percentParameter("ratePercent", "Annual interest rate", ["annual interest rate", "interest rate", "annual rate", "rate of", "at"]),
      durationYearsParameter("periods", "Number of payments", ["repaid over", "over", "for", "term of", "repayment period of"]),
    ],
    postProcess: loanTimingPostProcess("Loan repayment"),
    verify(values, result) {
      const principal = measureValue(values, "principal");
      const rate = measureValue(values, "ratePercent");
      const periods = measureValue(values, "periods");
      const r = rate / 100;
      const recovered = r === 0 ? result * periods : result * (1 - (1 + r) ** -periods) / r;
      return close(recovered, principal)
        ? verified("Loan balance present-value check", [`Present value of the equal repayments gives ${formatNumber(recovered)}, matching the loan principal.`])
        : failedVerification("Loan balance present-value check", [`Present value of repayments ${formatNumber(recovered)} versus principal ${formatNumber(principal)}.`], "Consistency check failed.");
    },
  },
  {
    id: "investment.holding-period-return",
    formulaId: "investment.holding-period-return",
    subject: "investment",
    topic: "Holding-period return",
    objectiveLabel: "Calculate the holding-period percentage return",
    signals: [["holding period return", "holding-period return", "holding period", "hpr"]],
    alternativeSignals: [[["beginning value", "initial value", "bought at", "purchase price"], ["ending value", "final value", "sold for", "sale price"]]],
    excludes: ["cagr", "compound annual", "real return", "dividend yield", "portfolio"],
    parameters: [
      currencyParameter("beginningValue", "Beginning value", ["beginning value", "initial value", "purchase price", "bought at", "bought for", "investment of"]),
      currencyParameter("endingValue", "Ending value", ["ending value", "final value", "sale price", "sold for", "sold at", "now worth"]),
    ],
    displayUnit: "%",
    verify(values, result) {
      const beginning = measureValue(values, "beginningValue");
      const ending = measureValue(values, "endingValue");
      const recovered = beginning * (1 + result / 100);
      return close(recovered, ending)
        ? verified("Ending-value recomposition", [`Beginning value × (1 + return ÷ 100) = ${formatNumber(recovered)} matches ending value.`])
        : failedVerification("Ending-value recomposition", [`Beginning value × (1 + return ÷ 100) = ${formatNumber(recovered)} versus ending value ${formatNumber(ending)}.`], "Consistency check failed.");
    },
  },
  {
    id: "investment.cagr",
    formulaId: "investment.cagr",
    subject: "investment",
    topic: "Compound annual growth rate",
    objectiveLabel: "Calculate compound annual growth rate (CAGR)",
    signals: [["cagr", "compound annual growth rate"]],
    parameters: [
      currencyParameter("beginningValue", "Beginning value", ["beginning value", "initial value", "starting value", "from"]),
      currencyParameter("endingValue", "Ending value", ["ending value", "final value", "ending", "to"]),
      durationYearsParameter("years", "Elapsed years", ["over", "in", "for", "years"]),
    ],
    displayUnit: "% per year",
    verify(values, result) {
      const beginning = measureValue(values, "beginningValue");
      const ending = measureValue(values, "endingValue");
      const years = measureValue(values, "years");
      const recovered = beginning * (1 + result / 100) ** years;
      return close(recovered, ending)
        ? verified("Annual-growth recomposition", [`Beginning value × (1 + CAGR ÷ 100)^years = ${formatNumber(recovered)} matches ending value.`])
        : failedVerification("Annual-growth recomposition", [`Beginning value × (1 + CAGR ÷ 100)^years = ${formatNumber(recovered)} versus ending value ${formatNumber(ending)}.`], "Consistency check failed.");
    },
  },
  {
    id: "investment.real-return",
    formulaId: "investment.real-return",
    subject: "investment",
    topic: "Real return",
    objectiveLabel: "Calculate real return from nominal return and inflation",
    signals: [["real return", "real rate of return"]],
    parameters: [
      percentParameter("nominalPercent", "Nominal return", ["nominal return", "nominal rate", "nominal", "return of"]),
      percentParameter("inflationPercent", "Inflation rate", ["inflation rate", "inflation", "cpi"]),
    ],
    displayUnit: "%",
    verify(values, result) {
      const nominal = measureValue(values, "nominalPercent");
      const inflation = measureValue(values, "inflationPercent");
      const left = (1 + result / 100) * (1 + inflation / 100);
      const right = 1 + nominal / 100;
      return close(left, right)
        ? verified("Fisher relation check", [`(1 + real) × (1 + inflation) = ${formatNumber(left)} matches (1 + nominal) = ${formatNumber(right)}.`])
        : failedVerification("Fisher relation check", [`(1 + real) × (1 + inflation) = ${formatNumber(left)} versus (1 + nominal) = ${formatNumber(right)}.`], "Consistency check failed.");
    },
  },
  {
    id: "investment.dividend-yield",
    formulaId: "investment.dividend-yield",
    subject: "investment",
    topic: "Dividend yield",
    objectiveLabel: "Calculate dividend yield",
    signals: [["dividend yield"]],
    parameters: [
      currencyParameter("annualDividend", "Annual dividend per share", ["annual dividend", "dividend per share", "dividend of", "dividend"]),
      currencyParameter("price", "Share price", ["share price", "price per share", "market price", "price of", "price", "trading at", "trades at"]),
    ],
    displayUnit: "%",
    verify(values, result) {
      const dividend = measureValue(values, "annualDividend");
      const price = measureValue(values, "price");
      const recovered = price * result / 100;
      return close(recovered, dividend)
        ? verified("Dividend recomposition", [`Share price × yield ÷ 100 = ${formatNumber(recovered)} matches annual dividend.`])
        : failedVerification("Dividend recomposition", [`Share price × yield ÷ 100 = ${formatNumber(recovered)} versus dividend ${formatNumber(dividend)}.`], "Consistency check failed.");
    },
  },
  {
    id: "business.gross-profit",
    formulaId: "business.gross-profit",
    subject: "business",
    topic: "Gross profit",
    objectiveLabel: "Calculate gross profit",
    signals: [["gross profit"]],
    excludes: ["margin", "gross profit margin"],
    parameters: [
      currencyParameter("revenue", "Revenue", ["revenue", "sales", "turnover", "sales of"]),
      currencyParameter("costOfGoodsSold", "Cost of goods sold", ["cost of goods sold", "cogs", "cost of sales"]),
    ],
    verify(values, result) {
      const revenue = measureValue(values, "revenue");
      const cost = measureValue(values, "costOfGoodsSold");
      return close(result + cost, revenue)
        ? verified("Profit-and-cost recomposition", [`Gross profit + cost of goods sold = ${formatNumber(result + cost)} matches revenue.`])
        : failedVerification("Profit-and-cost recomposition", [`Gross profit + cost of goods sold = ${formatNumber(result + cost)} versus revenue ${formatNumber(revenue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "business.gross-margin",
    formulaId: "business.gross-margin",
    subject: "business",
    topic: "Gross margin",
    objectiveLabel: "Calculate gross profit margin",
    signals: [["gross margin", "gross profit margin"]],
    parameters: [
      currencyParameter("revenue", "Revenue", ["revenue", "sales", "turnover", "sales of"]),
      currencyParameter("costOfGoodsSold", "Cost of goods sold", ["cost of goods sold", "cogs", "cost of sales"]),
    ],
    displayUnit: "%",
    verify(values, result) {
      const revenue = measureValue(values, "revenue");
      const cost = measureValue(values, "costOfGoodsSold");
      const recoveredProfit = revenue * result / 100;
      return close(recoveredProfit + cost, revenue)
        ? verified("Margin-profit recomposition", [`Revenue × margin ÷ 100 + cost = ${formatNumber(recoveredProfit + cost)} matches revenue.`])
        : failedVerification("Margin-profit recomposition", [`Revenue × margin ÷ 100 + cost = ${formatNumber(recoveredProfit + cost)} versus revenue ${formatNumber(revenue)}.`], "Consistency check failed.");
    },
  },
  {
    id: "business.markup",
    formulaId: "business.markup",
    subject: "business",
    topic: "Markup on cost",
    objectiveLabel: "Calculate markup on cost",
    signals: [["markup", "mark-up"]],
    parameters: [
      currencyParameter("sellingPrice", "Selling price", ["selling price", "sale price", "sells for", "selling at", "price"]),
      currencyParameter("cost", "Cost", ["cost price", "unit cost", "cost", "costs"]),
    ],
    displayUnit: "%",
    verify(values, result) {
      const sellingPrice = measureValue(values, "sellingPrice");
      const cost = measureValue(values, "cost");
      const recovered = cost * (1 + result / 100);
      return close(recovered, sellingPrice)
        ? verified("Cost-markup recomposition", [`Cost × (1 + markup ÷ 100) = ${formatNumber(recovered)} matches selling price.`])
        : failedVerification("Cost-markup recomposition", [`Cost × (1 + markup ÷ 100) = ${formatNumber(recovered)} versus selling price ${formatNumber(sellingPrice)}.`], "Consistency check failed.");
    },
  },
  {
    id: "business.break-even-units",
    formulaId: "business.break-even-units",
    subject: "business",
    topic: "Break-even units",
    objectiveLabel: "Calculate break-even sales volume in units",
    signals: [["break-even", "break even", "breakeven"]],
    parameters: [
      currencyParameter("fixedCosts", "Fixed costs", ["fixed costs", "fixed cost", "fixed expenses", "overhead"]),
      currencyParameter("sellingPrice", "Selling price per unit", ["selling price per unit", "selling price", "price per unit", "unit price"]),
      currencyParameter("variableCost", "Variable cost per unit", ["variable cost per unit", "variable cost", "unit variable cost"]),
    ],
    displayUnit: "units",
    verify(values, result) {
      const fixedCosts = measureValue(values, "fixedCosts");
      const price = measureValue(values, "sellingPrice");
      const variableCost = measureValue(values, "variableCost");
      return close(result * (price - variableCost), fixedCosts)
        ? verified("Contribution-margin recomposition", [`Break-even units × (price − variable cost) = ${formatNumber(result * (price - variableCost))} matches fixed costs.`])
        : failedVerification("Contribution-margin recomposition", [`Break-even units × contribution = ${formatNumber(result * (price - variableCost))} versus fixed costs ${formatNumber(fixedCosts)}.`], "Consistency check failed.");
    },
  },
  {
    id: "math.permutations",
    formulaId: "math.permutations",
    subject: "mathematics",
    topic: "Permutations",
    objectiveLabel: "Count ordered arrangements of distinct objects",
    signals: [["distinct orders", "permutations", "arrangements", "arranged"]],
    alternativeSignals: [[["how many ways"], ["arrange", "arranged", "order"]]],
    excludes: ["combination", "combinations", "with replacement", "repetition", "circular", "identical", "indistinguishable"],
    parameters: [
      {
        key: "n",
        label: "Total objects",
        extract(context) {
          const counts = permutationInputs(context);
          if (!counts) return { missing: "Total number of distinct objects" };
          return {
            value: counts.n,
            fact: makeFact("Total objects", formatNumber(counts.n), { numericValue: counts.n, kind: "number" }),
          };
        },
      },
      {
        key: "r",
        label: "Selected objects",
        extract(context) {
          const counts = permutationInputs(context);
          if (!counts) return { missing: "Number of objects arranged" };
          return {
            value: counts.r,
            fact: makeFact("Selected objects", formatNumber(counts.r), { numericValue: counts.r, kind: "number" }),
          };
        },
      },
    ],
    displayUnit: "orders",
    verify(values, result) {
      const n = measureValue(values, "n");
      const r = measureValue(values, "r");
      if (!Number.isInteger(n) || !Number.isInteger(r) || r > n) {
        return failedVerification("Factorial-product check", ["Permutation count requires integers with 0 ≤ r ≤ n."], "Consistency check failed.");
      }
      let expected = 1;
      for (let index = 0; index < r; index += 1) expected *= n - index;
      return close(result, expected, 1e-12)
        ? verified("Factorial-product check", [`Direct product n(n−1)···(n−r+1) equals ${formatNumber(expected)}, matching the result.`])
        : failedVerification("Factorial-product check", [`Direct product equals ${formatNumber(expected)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "actuarial.effective-annual-rate",
    formulaId: "actuarial.effective-annual-rate",
    subject: "actuarial",
    topic: "Effective annual interest rate",
    objectiveLabel: "Convert a nominal annual rate to an effective annual rate",
    signals: [["effective annual"], ["nominal annual", "nominal rate", "nominal interest"]],
    excludes: ["annuity", "perpetuity", "present value", "future value", "payment", "premium", "mortality"],
    parameters: [
      regexNumberParameter("nominalRatePercent", "Nominal annual rate", [
        /nominal(?:\s+annual)?\s+(?:interest\s+)?rate\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i,
        /nominal[^.\d%]{0,30}?(\d+(?:\.\d+)?)\s*(%)/i,
      ], { missing: "Nominal annual interest rate (%)", unit: "%", assumption: "Nominal annual rate expressed in percent." }),
      {
        key: "compoundsPerYear",
        label: "Compounding frequency",
        extract(context) {
          const frequencies: ReadonlyArray<readonly [RegExp, number, string]> = [
            [/(?:compounded|convertible|compounding)\s+(?:annually|annual|yearly|once a year)/i, 1, "annually"],
            [/(?:compounded|convertible|compounding)\s+(?:semi-?annually|twice a year|2 times a year)/i, 2, "semi-annually"],
            [/(?:compounded|convertible|compounding)\s+quarterly/i, 4, "quarterly"],
            [/(?:compounded|convertible|compounding)\s+monthly/i, 12, "monthly"],
            [/(?:compounded|convertible|compounding)\s+weekly/i, 52, "weekly"],
            [/(?:compounded|convertible|compounding)\s+daily/i, 365, "daily"],
          ];
          for (const [regex, value, label] of frequencies) {
            if (regex.test(context.text)) {
              return { value, fact: makeFact("Compounding frequency", `${value} (${label})`, { numericValue: value, kind: "number" }) };
            }
          }
          const times = /(\d+)\s+(?:times\s+)?(?:per|a)\s+year/i.exec(context.text) ?? /\bm\s*=\s*(\d+)/i.exec(context.text);
          if (times) {
            const value = Number(times[1]);
            if (Number.isInteger(value) && value >= 1) {
              return { value, fact: makeFact("Compounding frequency", `${value} per year`, { numericValue: value, kind: "number" }) };
            }
          }
          return { missing: "Compounding frequency (annually, semi-annually, quarterly, monthly, weekly or daily)" };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const nominalRatePercent = measureValue(values, "nominalRatePercent");
      const m = measureValue(values, "compoundsPerYear");
      if (result <= -1) return failedVerification("Nominal-rate round trip", ["Effective rate is below −100%."], "Consistency check failed.");
      const recoveredNominal = m * ((1 + result) ** (1 / m) - 1) * 100;
      return close(recoveredNominal, nominalRatePercent, 1e-9)
        ? verified("Nominal-rate round trip", [`m × ((1 + i_eff)^(1/m) − 1) × 100 = ${formatNumber(recoveredNominal)}%, matching the nominal rate.`])
        : failedVerification("Nominal-rate round trip", [`Recovered nominal rate ${formatNumber(recoveredNominal)}% versus ${formatNumber(nominalRatePercent)}%.`], "Consistency check failed.");
    },
  },
  {
    id: "actuarial.annuity-due-pv",
    formulaId: "actuarial.annuity-due-pv",
    subject: "actuarial",
    topic: "Annuity-due present value",
    objectiveLabel: "Find the present value of beginning-of-period level payments",
    signals: [["present value"], ["beginning of", "start of", "annuity due", "annuity-due"]],
    excludes: ["perpetuity", "mortality", "term life", "net single premium", "future value"],
    parameters: [
      currencyParameter("payment", "Payment per period", ["payments of", "payment of", "paying", "pays", "payment"]),
      percentParameter("effectiveRatePercent", "Effective rate per period", ["effective annual interest", "effective annual", "interest rate", "interest", "at"]),
      regexNumberParameter("periods", "Payment count", [
        /(\d+)\s+(?:annual\s+|level\s+|equal\s+|yearly\s+)?(?:payments?|instalments?|installments?|periods?)/i,
        /(?:over|for)\s+(\d+)\s+years?/i,
        /\bn\s*=\s*(\d+)/i,
      ], { missing: "Number of payments", integer: true, min: 1 }),
    ],
    verify(values, result) {
      const payment = measureValue(values, "payment");
      const ratePercent = measureValue(values, "effectiveRatePercent");
      const periods = measureValue(values, "periods");
      const rate = ratePercent / 100;
      let direct = 0;
      for (let year = 0; year < periods; year += 1) direct += payment / (1 + rate) ** year;
      return close(result, direct, 1e-9)
        ? verified("Direct cash-flow discounting", [`Summing payment ÷ (1 + i)^t for t = 0…${formatNumber(periods - 1)} gives ${formatNumber(direct)}, matching the closed-form result.`])
        : failedVerification("Direct cash-flow discounting", [`Direct sum gives ${formatNumber(direct)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "actuarial.perpetuity-due-pv",
    formulaId: "actuarial.perpetuity-due-pv",
    subject: "actuarial",
    topic: "Perpetuity-due present value",
    objectiveLabel: "Find the present value of a perpetuity-due",
    signals: [["perpetuity"], ["beginning of", "start of", "at the start", "perpetuity-due", "perpetuity due", "due each year", "due annually"]],
    excludes: ["limited expected", "mortality", "premium"],
    parameters: [
      currencyParameter("payment", "Payment per period", ["paying", "pays", "payment of", "payment"]),
      percentParameter("effectiveRatePercent", "Effective rate per period", ["effective annual interest", "effective annual", "interest rate", "interest", "at"]),
    ],
    verify(values, result) {
      const payment = measureValue(values, "payment");
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      if (Math.abs(1 + rate) < 1e-15) return failedVerification("Perpetuity payment inverse check", ["Rate makes 1 + i zero."], "Consistency check failed.");
      const recovered = result * rate / (1 + rate);
      return close(recovered, payment)
        ? verified("Perpetuity payment inverse check", [`Present value × i ÷ (1 + i) = ${formatNumber(recovered)}, reproducing the payment.`])
        : failedVerification("Perpetuity payment inverse check", [`Recovered payment ${formatNumber(recovered)} versus ${formatNumber(payment)}.`], "Consistency check failed.");
    },
  },
  {
    id: "actuarial.term-life-net-single-premium",
    formulaId: "actuarial.term-life-net-single-premium",
    subject: "actuarial",
    topic: "Term life net single premium",
    objectiveLabel: "Find the net single premium of a term life policy",
    signals: [["term life", "term insurance"], ["net single premium", "single premium", "premium"]],
    excludes: ["credibility", "perpetuity", "annuity"],
    parameters: [
      currencyParameter("benefit", "Death benefit", ["pays", "benefit", "death benefit", "sum assured"]),
      regexNumberParameter("effectiveRatePercent", "Valuation rate", [
        /valuation\s+rate\s*(?:is|of|=|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i,
        /effective\s+annual[^%\d]{0,24}?(\d+(?:\.\d+)?)\s*(%)?/i,
        /interest\s+rate\s*(?:is|of|=|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i,
      ], { missing: "Valuation interest rate (%)", unit: "%" }),
      {
        key: "annualMortalityRates",
        label: "Annual mortality rates",
        extract(context) {
          const values: number[] = [];
          const qRegex = /\bq\s*(?:_\s*(?:\{[^}]*\}|[A-Za-z0-9]+))?\s*=\s*([0-9]*\.?[0-9]+)\s*(%)?/gi;
          for (const match of context.text.matchAll(qRegex)) {
            const raw = Number(match[1]);
            if (!Number.isFinite(raw)) continue;
            values.push(match[2] ? raw / 100 : raw);
          }
          if (!values.length) {
            const segment = /mortality\s+rates?\s*(?:are|of|:)?\s*([^\n.;]+)/i.exec(context.text)?.[1];
            if (segment) {
              for (const match of segment.matchAll(/([0-9]*\.?[0-9]+)\s*(%)?/g)) {
                const raw = Number(match[1]);
                if (Number.isFinite(raw)) values.push(match[2] ? raw / 100 : raw);
              }
            }
          }
          if (!values.length) return { missing: "Annual mortality rates q_x, q_{x+1}, ..." };
          if (values.some((value) => value < 0 || value > 1)) return { invalid: "Each annual mortality rate must lie in [0, 1]." };
          if (values.length > 200) return { invalid: "Too many mortality-rate entries." };
          return {
            value: values,
            fact: makeFact("Annual mortality rates", values.map((value) => formatNumber(value)).join(", "), { kind: "dataset" }),
          };
        },
      },
    ],
    verify(values, result) {
      const benefit = measureValue(values, "benefit");
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const mortalityRates = measureValues(values, "annualMortalityRates");
      let survival = 1;
      let premium = 0;
      const details: string[] = [];
      for (let year = 0; year < mortalityRates.length; year += 1) {
        const q = mortalityRates[year];
        const claim = benefit * survival * q / (1 + rate) ** (year + 1);
        premium += claim;
        details.push(`Year ${year + 1}: benefit × survival × q ÷ v^{-(year+1)} contribution = ${formatNumber(claim)}`);
        survival *= 1 - q;
      }
      return close(result, premium, 1e-9)
        ? verified("Year-by-year benefit discounting", [...details, `Sum of year contributions = ${formatNumber(premium)} matches the net single premium.`])
        : failedVerification("Year-by-year benefit discounting", [`Year-by-year sum gives ${formatNumber(premium)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "actuarial.exponential-limited-expected-value",
    formulaId: "actuarial.exponential-limited-expected-value",
    subject: "actuarial",
    topic: "Exponential limited expected value",
    objectiveLabel: "Find the limited expected value of an exponential loss",
    signals: [["exponential"], ["limited expected value", "limited expected", "limited expectation"]],
    excludes: ["entropy", "premium", "credibility"],
    parameters: [
      currencyParameter("meanLoss", "Mean loss", ["mean loss", "mean", "average loss", "loss mean"]),
      currencyParameter("limit", "Limit", ["limit of", "limit", "attachment", "cap"]),
    ],
    verify(values, result) {
      const meanLoss = measureValue(values, "meanLoss");
      const limit = measureValue(values, "limit");
      if (meanLoss <= 0) return failedVerification("Limit inverse check", ["Mean loss must be positive."], "Consistency check failed.");
      if (result >= meanLoss) return close(limit, 0) || limit > 100 * meanLoss
        ? verified("Limit inverse check", ["Limited expected value approaches the mean for a very large limit."])
        : failedVerification("Limit inverse check", ["Limited expected value reached the mean before the requested limit."], "Consistency check failed.");
      const recoveredLimit = -meanLoss * Math.log(1 - result / meanLoss);
      return close(recoveredLimit, limit, 1e-9)
        ? verified("Limit inverse check", [`−mean × ln(1 − LEV ÷ mean) = ${formatNumber(recoveredLimit)} reproduces the limit.`])
        : failedVerification("Limit inverse check", [`Recovered limit ${formatNumber(recoveredLimit)} versus ${formatNumber(limit)}.`], "Consistency check failed.");
    },
  },
  {
    id: "actuarial.buhlmann-credibility-premium",
    formulaId: "actuarial.buhlmann-credibility-premium",
    subject: "actuarial",
    topic: "Bühlmann credibility premium",
    objectiveLabel: "Find the Bühlmann credibility premium",
    signals: [["credibility premium", "credibility model", "bühlmann", "buhlmann", "credibility parameter", "credibility"]],
    excludes: ["annuity", "perpetuity", "mortality"],
    parameters: [
      regexNumberParameter("observations", "Observation count n", [/\bn\s*=\s*(\d+(?:\.\d+)?)/i, /(\d+)\s+observations?/i], { missing: "Number of observations n", integer: true, min: 1 }),
      regexNumberParameter("credibilityK", "Credibility parameter K", [/\bK\s*=\s*(\d+(?:\.\d+)?)/i, /credibility\s+(?:parameter|constant)\s*(?:K\s*)?(?:of|=|is)?\s*(\d+(?:\.\d+)?)/i], { missing: "Credibility parameter K", min: 0 }),
      currencyParameter("observedPremium", "Observed mean premium", ["observed mean premium", "observed premium", "observed mean", "observed"]),
      currencyParameter("priorPremium", "Prior mean premium", ["prior mean premium", "prior premium", "prior mean", "prior"]),
    ],
    verify(values, result) {
      const n = measureValue(values, "observations");
      const k = measureValue(values, "credibilityK");
      const observed = measureValue(values, "observedPremium");
      const prior = measureValue(values, "priorPremium");
      const z = n / (n + k);
      const recoveredObserved = z > 0 ? (result - (1 - z) * prior) / z : Number.NaN;
      return close(recoveredObserved, observed)
        ? verified("Credibility-weight inverse check", [`With Z = n ÷ (n + K) = ${formatNumber(z)}, solving for the observed mean gives ${formatNumber(recoveredObserved)}, matching the supplied premium.`])
        : failedVerification("Credibility-weight inverse check", [`Recovered observed mean ${formatNumber(recoveredObserved)} versus ${formatNumber(observed)}.`], "Consistency check failed.");
    },
  },
  {
    id: "stats.binomial-pmf",
    formulaId: "stats.binomial-pmf",
    subject: "statistics",
    topic: "Binomial probability mass",
    objectiveLabel: "Find a binomial probability P(X = k)",
    signals: [["binomial"]],
    excludes: ["negative binomial", "poisson"],
    parameters: [
      regexNumberParameter("trials", "Number of trials n", [/\bn\s*=\s*(\d+(?:\.\d+)?)/i, /(\d+)\s+trials?/i], { missing: "Number of trials n", integer: true, min: 0, max: 10000 }),
      regexNumberParameter("successes", "Successes k", [
        /P\s*\(\s*X\s*=\s*(\d+)\s*\)/i,
        /\bk\s*=\s*(\d+)/i,
        /(\d+)\s+successes?/i,
      ], { missing: "Number of successes k", integer: true, min: 0 }),
      regexNumberParameter("successProbability", "Success probability p", [
        /\bp\s*=\s*(\d*\.?\d+)\s*(%)?/i,
        /success\s+probability\s*(?:of|=|is|:)?\s*(\d*\.?\d+)\s*(%)?/i,
      ], { missing: "Success probability p", percentAsFraction: true, min: 0, max: 1 }),
    ],
    displayUnit: "",
    verify(values, result) {
      const n = measureValue(values, "trials");
      const k = measureValue(values, "successes");
      const p = measureValue(values, "successProbability");
      if (k > n) return failedVerification("Independent binomial term check", [`Success count ${formatNumber(k)} exceeds trial count ${formatNumber(n)}.`], "Success count cannot exceed trial count.");
      const coefficient = binomialCoefficientIndependent(n, k);
      const term = coefficient * p ** k * (1 - p) ** (n - k);
      return close(result, term, 1e-9)
        ? verified("Independent binomial term check", [`C(${formatNumber(n)}, ${formatNumber(k)}) × p^k × (1 − p)^(n−k) = ${formatNumber(term)} matches the result.`])
        : failedVerification("Independent binomial term check", [`Independent term evaluates to ${formatNumber(term)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "stats.normal-confidence-margin",
    formulaId: "stats.normal-confidence-margin",
    subject: "statistics",
    topic: "Normal confidence-interval margin of error",
    objectiveLabel: "Find the margin of error for a population mean",
    signals: [["margin of error"], ["standard deviation", "standard dev", "sigma"]],
    excludes: ["proportion", "paired", "difference of means", "sample size", "sample-size", "required sample"],
    parameters: [
      regexNumberParameter("criticalValue", "Critical value z", [
        /\bz\s*=\s*(\d+(?:\.\d+)?)/i,
        /critical\s+value\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)/i,
        /z[-\s]*score\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)/i,
      ], { missing: "Critical value z", exclusiveMin: true, min: 0 }),
      regexNumberParameter("standardDeviation", "Population standard deviation", [
        /standard\s+deviation\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)/i,
        /(?:sigma|σ)\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)/i,
      ], { missing: "Population standard deviation", exclusiveMin: true, min: 0 }),
      regexNumberParameter("sampleSize", "Sample size", [
        /sample\s+(?:of|size\s*(?:of|=|is|:)?)\s*(\d+)/i,
        /(\d+)\s+(?:observations?|samples?|items?|data points?)\b/i,
        /\bn\s*=\s*(\d+)/i,
      ], { missing: "Sample size n", integer: true, min: 1 }),
    ],
    displayUnit: "",
    verify(values, result) {
      const z = measureValue(values, "criticalValue");
      const sigma = measureValue(values, "standardDeviation");
      const n = measureValue(values, "sampleSize");
      const recoveredZ = result * Math.sqrt(n) / sigma;
      return close(recoveredZ, z, 1e-9)
        ? verified("Margin inverse check", [`Margin × √n ÷ standard deviation = ${formatNumber(recoveredZ)} reproduces the critical value z.`])
        : failedVerification("Margin inverse check", [`Recovered z = ${formatNumber(recoveredZ)} versus ${formatNumber(z)}.`], "Consistency check failed.");
    },
  },
  {
    id: "finance.net-present-value",
    formulaId: "finance.net-present-value",
    subject: "finance",
    topic: "Net present value",
    objectiveLabel: "Calculate the net present value of a cash-flow stream",
    signals: [["net present value", "npv"]],
    excludes: ["annuity", "perpetuity", "irr", "internal rate"],
    parameters: [
      currencyParameter("initialOutlay", "Initial outlay", ["initial outlay", "initial investment", "costs", "cost of", "investment costs", "outlay", "costs initially"]),
      regexNumberParameter("discountRatePercent", "Discount rate", [
        /discount\s+rate\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i,
        /(\d+(?:\.\d+)?)\s*%\s+discount\s+rate/i,
        /(?:at|using)\s+(\d+(?:\.\d+)?)\s*%\s*(?:discount|rate)/i,
        /required\s+return\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*(%)?/i,
      ], { missing: "Discount rate (%)", unit: "%", exclusiveMin: true, min: -100 }),
      {
        key: "cashFlows",
        label: "Future cash flows",
        extract(context) {
          const currencyMentions = context.mentions.filter((mention) => mention.currency);
          if (currencyMentions.length < 2) return { missing: "Cash-flow amounts after the initial outlay" };
          const outlay = findCurrencyAmountAfterAliases(context.text, context.mentions, ["initial outlay", "initial investment", "costs", "cost of", "investment costs", "outlay"]);
          const flows = currencyMentions.filter((mention) => mention !== outlay).map((mention) => mention.value);
          if (!flows.length) return { missing: "Cash-flow amounts after the initial outlay" };
          if (flows.length > 200) return { invalid: "Too many cash-flow periods for the bounded plan." };
          return {
            value: flows,
            fact: makeFact("Future cash flows", flows.map((value) => formatNumber(value)).join(", "), { kind: "dataset" }),
          };
        },
      },
    ],
    verify(values, result) {
      const outlay = measureValue(values, "initialOutlay");
      const rate = measureValue(values, "discountRatePercent") / 100;
      const flows = measureValues(values, "cashFlows");
      let discounted = 0;
      for (let index = flows.length - 1; index >= 0; index -= 1) discounted = (discounted + flows[index]) / (1 + rate);
      const expected = discounted - outlay;
      return close(result, expected, 1e-9)
        ? verified("Nested discounting cross-check", [`Backward nested discounting gives present value ${formatNumber(discounted)}; minus outlay = ${formatNumber(expected)}, matching NPV.`])
        : failedVerification("Nested discounting cross-check", [`Nested discounting gives NPV ${formatNumber(expected)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "engineering.axial-stress",
    formulaId: "engineering.axial-stress",
    subject: "engineering",
    topic: "Average axial stress",
    objectiveLabel: "Calculate average axial stress from force and area",
    signals: [["axial"], ["stress"]],
    excludes: ["shear stress", "bending stress", "torsional stress"],
    parameters: [
      {
        key: "force",
        label: "Axial force",
        extract(context) {
          const match = /(?:axial\s+(?:tensile\s+|compressive\s+)?)?force\s*(?:of|=|is|:)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(kN|lbf|kgf|N)\b/i.exec(context.text)
            ?? /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(kN|lbf|kgf|N)\b[^.]{0,30}\baxial/i.exec(context.text);
          if (!match) return { missing: "Axial force (N)" };
          const raw = Number(match[1].replace(/,/g, ""));
          const factors: Record<string, number> = { N: 1, kN: 1000, lbf: 4.4482216152605, kgf: 9.80665 };
          const factor = factors[match[2]];
          if (!Number.isFinite(raw) || !factor) return { missing: "Axial force (N)" };
          const newtons = raw * factor;
          return {
            value: newtons,
            fact: makeNumberFact("Axial force", newtons, { unit: "N" }),
            assumption: match[2] === "N" ? undefined : `Converted axial force from ${match[2]} to N.`,
          };
        },
      },
      {
        key: "area",
        label: "Cross-sectional area",
        extract(context) {
          const match = /area\s*(?:of|=|is|:)?\s*([0-9]*\.?[0-9]+)\s*(mm\s*\^\s*2|mm²|mm2|cm\s*\^\s*2|cm²|cm2|m\s*\^\s*2|m²|m2)/i.exec(context.text)
            ?? /([0-9]*\.?[0-9]+)\s*(mm\s*\^\s*2|mm²|mm2|cm\s*\^\s*2|cm²|cm2|m\s*\^\s*2|m²|m2)\s*(?:cross-sectional|area)/i.exec(context.text);
          if (!match) return { missing: "Cross-sectional area (m²)" };
          const raw = Number(match[1]);
          const unitKey = match[2].replace(/\s+/g, "").toLowerCase();
          const factors: Record<string, number> = { "mm^2": 1e-6, "mm²": 1e-6, mm2: 1e-6, "cm^2": 1e-4, "cm²": 1e-4, cm2: 1e-4, "m^2": 1, "m²": 1, m2: 1 };
          const factor = factors[unitKey];
          if (!Number.isFinite(raw) || !factor) return { missing: "Cross-sectional area (m²)" };
          const squareMeters = raw * factor;
          return {
            value: squareMeters,
            fact: makeNumberFact("Cross-sectional area", squareMeters, { unit: "m²" }),
            assumption: factor === 1 ? undefined : `Converted cross-sectional area from ${match[2]} to m².`,
          };
        },
      },
    ],
    displayUnit: "Pa",
    postProcess(_values, context) {
      const requestedKilo = /\b(?:stress|answer|result)\b[^.]{0,30}\b(?:in|as)\s+MPa\b/i.test(context.text);
      return requestedKilo ? { assumptions: ["Computed in SI pascals (Pa); the equivalent requested value in MPa is the pascal result divided by 1,000,000."] } : {};
    },
    verify(values, result) {
      const force = measureValue(values, "force");
      const area = measureValue(values, "area");
      const recomposed = result * area;
      return close(recomposed, force, 1e-9)
        ? verified("Force-area recomposition", [`Stress × area = ${formatNumber(recomposed)} N matches the applied axial force.`])
        : failedVerification("Force-area recomposition", [`Stress × area = ${formatNumber(recomposed)} N versus force ${formatNumber(force)} N.`], "Consistency check failed.");
    },
  },
  {
    id: "electrical.parallel-resistance-two",
    formulaId: "electrical.parallel-resistance-two",
    subject: "physics",
    topic: "Two parallel resistors",
    objectiveLabel: "Find the equivalent resistance of two parallel resistors",
    signals: [["parallel"], ["resistors", "resistor", "resistance"]],
    excludes: ["capacitor", "capacitance", "inductor", "inductance"],
    parameters: [
      {
        key: "resistance1",
        label: "First resistance",
        extract(context) {
          const values = parallelResistances(context);
          if (values.length > 2) {
            return { unsupported: { capability: "more than two parallel resistors", code: "unsupported-parallel-resistor-count", message: "This bounded profile supports exactly two parallel resistors." } };
          }
          if (!values.length) return { missing: "First resistance (ohms)" };
          return { value: values[0], fact: makeNumberFact("Resistance 1", values[0], { unit: "ohm" }) };
        },
      },
      {
        key: "resistance2",
        label: "Second resistance",
        extract(context) {
          const values = parallelResistances(context);
          if (values.length > 2) {
            return { unsupported: { capability: "more than two parallel resistors", code: "unsupported-parallel-resistor-count", message: "This bounded profile supports exactly two parallel resistors." } };
          }
          if (values.length < 2) return { missing: "Second resistance (ohms)" };
          return { value: values[1], fact: makeNumberFact("Resistance 2", values[1], { unit: "ohm" }) };
        },
      },
    ],
    displayUnit: "ohm",
    verify(values, result) {
      const r1 = measureValue(values, "resistance1");
      const r2 = measureValue(values, "resistance2");
      if (result <= 0 || r1 <= 0 || r2 <= 0) return failedVerification("Reciprocal-sum check", ["Resistances must be positive."], "Consistency check failed.");
      const reciprocal = 1 / r1 + 1 / r2;
      return close(1 / result, reciprocal, 1e-9)
        ? verified("Reciprocal-sum check", [`1 ÷ R_eq = ${formatNumber(1 / result)} matches 1 ÷ R1 + 1 ÷ R2 = ${formatNumber(reciprocal)}.`])
        : failedVerification("Reciprocal-sum check", [`1 ÷ R_eq = ${formatNumber(1 / result)} versus ${formatNumber(reciprocal)}.`], "Consistency check failed.");
    },
  },
  {
    id: "electrical.resonant-frequency",
    formulaId: "electrical.resonant-frequency",
    subject: "physics",
    topic: "LC resonant frequency",
    objectiveLabel: "Find the resonant frequency of an ideal LC circuit",
    signals: [["resonant frequency", "resonance frequency", "resonant"], ["inductance", "lc circuit", "capacitance"]],
    excludes: ["damped", "resistance", "bandwidth"],
    parameters: [
      {
        key: "inductance",
        label: "Inductance",
        extract(context) {
          const found = parseResonantComponent(context, "inductance");
          if (!found) return { missing: "Inductance (mH, uH, nH or H)" };
          return {
            value: found.value,
            fact: makeNumberFact("Inductance", found.value, { unit: "H" }),
            assumption: found.unit === "H" ? undefined : `Converted inductance from ${found.unit} to H.`,
          };
        },
      },
      {
        key: "capacitance",
        label: "Capacitance",
        extract(context) {
          const found = parseResonantComponent(context, "capacitance");
          if (!found) return { missing: "Capacitance (mF, uF, nF, pF or F)" };
          return {
            value: found.value,
            fact: makeNumberFact("Capacitance", found.value, { unit: "F" }),
            assumption: found.unit === "F" ? undefined : `Converted capacitance from ${found.unit} to F.`,
          };
        },
      },
    ],
    displayUnit: "Hz",
    verify(values, result) {
      const inductance = measureValue(values, "inductance");
      const capacitance = measureValue(values, "capacitance");
      const angular = 2 * Math.PI * result;
      const identity = angular * angular * inductance * capacitance;
      return close(identity, 1, 1e-9)
        ? verified("Angular-frequency identity check", [`(2πf)² × L × C = ${formatNumber(identity)} matches 1.`])
        : failedVerification("Angular-frequency identity check", [`(2πf)² × L × C = ${formatNumber(identity)} versus 1.`], "Consistency check failed.");
    },
  },
  {
    id: "numerical.trapezoidal-rule",
    formulaId: "numerical.trapezoidal-rule",
    subject: "mathematics",
    topic: "Composite trapezoidal rule",
    objectiveLabel: "Approximate an integral from equally spaced samples",
    signals: [["trapezoidal", "trapezoid"], ["rule", "approximate", "samples", "integral"]],
    excludes: ["simpson"],
    parameters: [
      regexNumberParameter("spacing", "Step spacing h", [
        /\bh\s*=\s*(\d*\.?\d+)/i,
        /spacing\s*(?:of|=|is|:)?\s*(\d*\.?\d+)/i,
        /step\s+size\s*(?:of|=|is|:)?\s*(\d*\.?\d+)/i,
      ], { missing: "Spacing h", exclusiveMin: true, min: 0 }),
      {
        key: "functionValues",
        label: "Sampled function values",
        extract(context) {
          const segment = /values?\s*(?:of|=|:|are)?\s*([0-9eE+\-.,;\s]+)/i.exec(context.text)?.[1];
          const source = segment ?? /\[([^\]]+)\]/.exec(context.text)?.[1];
          if (!source) return { missing: "Sampled function values" };
          const values = [...source.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map((match) => Number(match[0]));
          if (values.length < 2) return { missing: "At least two sampled function values" };
          if (values.length > 1000) return { invalid: "Too many sample values for the bounded plan." };
          return {
            value: values,
            fact: makeFact("Sampled function values", values.map((value) => formatNumber(value)).join(", "), { kind: "dataset" }),
          };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const h = measureValue(values, "spacing");
      const samples = measureValues(values, "functionValues");
      let piecewise = 0;
      for (let index = 0; index < samples.length - 1; index += 1) {
        piecewise += (samples[index] + samples[index + 1]) / 2 * h;
      }
      return close(result, piecewise, 1e-9)
        ? verified("Piecewise-trapezoid area check", [`Summing individual trapezoid areas gives ${formatNumber(piecewise)}, matching the composite rule.`])
        : failedVerification("Piecewise-trapezoid area check", [`Piecewise sum ${formatNumber(piecewise)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "numerical.newton-raphson-step",
    formulaId: "numerical.newton-raphson-step",
    subject: "mathematics",
    topic: "Newton-Raphson step",
    objectiveLabel: "Apply one Newton-Raphson iteration",
    signals: [["newton-raphson", "newton raphson", "newton's method", "newton method"], ["step", "starting from", "x_0", "x0"]],
    excludes: ["two steps", "three steps", "second iteration"],
    parameters: [
      {
        key: "x0",
        label: "Starting value x_0",
        extract(context) {
          const parsed = newtonInputs(context);
          if (!parsed.ok) {
            if (parsed.unsupported) return { unsupported: parsed.unsupported };
            return { missing: parsed.missing ?? "Starting value x_0" };
          }
          return { value: parsed.x0, fact: makeNumberFact("Starting value x_0", parsed.x0) };
        },
      },
      {
        key: "functionValue",
        label: "Function value f(x_0)",
        extract(context) {
          const parsed = newtonInputs(context);
          if (!parsed.ok) {
            if (parsed.unsupported) return { unsupported: parsed.unsupported };
            return { missing: parsed.missing ?? "Function definition f(x) = ..." };
          }
          return {
            value: parsed.functionValue,
            fact: makeFact("Function value f(x_0)", formatNumber(parsed.functionValue), { numericValue: parsed.functionValue, kind: "number" }),
            assumption: `Evaluated f(x) = ${parsed.expression} at x_0 = ${formatNumber(parsed.x0)} using the symbolic adapter.`,
          };
        },
      },
      {
        key: "derivativeValue",
        label: "Derivative value f'(x_0)",
        extract(context) {
          const parsed = newtonInputs(context);
          if (!parsed.ok) {
            if (parsed.unsupported) return { unsupported: parsed.unsupported };
            return { missing: parsed.missing ?? "Differentiable function definition f(x) = ..." };
          }
          if (Math.abs(parsed.derivativeValue) < 1e-14) {
            return { invalid: "The derivative f'(x_0) is zero, so this Newton-Raphson step is undefined." };
          }
          return {
            value: parsed.derivativeValue,
            fact: makeFact("Derivative value f'(x_0)", formatNumber(parsed.derivativeValue), { numericValue: parsed.derivativeValue, kind: "number" }),
            assumption: "Differentiated f(x) symbolically and evaluated f'(x_0) with the Compute Engine adapter.",
          };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const x0 = measureValue(values, "x0");
      const f = measureValue(values, "functionValue");
      const df = measureValue(values, "derivativeValue");
      const residual = f + df * (result - x0);
      if (Math.abs(residual) <= 1e-9 * Math.max(1, Math.abs(f), Math.abs(df * (result - x0)))) {
        return verified("Tangent-line residual check", [`f(x_0) + f'(x_0)(x_1 − x_0) = ${formatNumber(residual)}, confirming the root of the tangent line.`]);
      }
      return failedVerification("Tangent-line residual check", [`Tangent-line residual is ${formatNumber(residual)} instead of 0.`], "Consistency check failed.");
    },
  },
  {
    id: "computer-science.amdahl-speedup",
    formulaId: "computer-science.amdahl-speedup",
    subject: "computer-science",
    topic: "Amdahl's law speedup",
    objectiveLabel: "Find the theoretical speedup from parallelization",
    signals: [["speedup"], ["parallelizable", "parallelized", "parallel fraction", "parallel portion", "parallel"]],
    excludes: ["efficiency", "throughput"],
    parameters: [
      {
        key: "parallelFraction",
        label: "Parallelizable fraction",
        extract(context) {
          const percentPattern = /([0-9]*\.?[0-9]+)\s*%\s*(?:of\s+(?:its\s+|the\s+)?(?:execution\s+time\s+|work(?:load)?\s+|program\s+)?)?(?:is\s+)?paralleliz/i.exec(context.text);
          const fractionPattern = /(?:parallelizable|parallelized|parallel fraction|parallel portion)[^0-9%]{0,30}?([0-9]*\.?[0-9]+)\s*(%)?/i.exec(context.text)
            ?? /\bp\s*=\s*([0-9]*\.?[0-9]+)\s*(%)?/i.exec(context.text);
          const match = percentPattern ?? fractionPattern;
          if (!match) return { missing: "Parallelizable fraction (0–1 or percent)" };
          const raw = Number(match[1]);
          if (!Number.isFinite(raw)) return { missing: "Parallelizable fraction (0–1 or percent)" };
          const hasPercent = Boolean(match[2]?.includes("%")) || /%/.test(match[0]);
          const fraction = hasPercent ? raw / 100 : raw;
          if (fraction < 0 || fraction > 1) return { invalid: "Parallelizable fraction must lie between 0 and 1 (or 0% and 100%)." };
          return {
            value: fraction,
            fact: makeFact("Parallelizable fraction", hasPercent ? `${formatNumber(raw)}%` : formatNumber(raw), { numericValue: fraction, kind: hasPercent ? "percent" : "number" }),
            assumption: hasPercent ? `Converted ${formatNumber(raw)}% to the proportion ${formatNumber(fraction)}.` : undefined,
          };
        },
      },
      regexNumberParameter("processors", "Processor count", [
        /(\d+)\s+(?:processors?|cores?|cpus?|workers?)\b/i,
        /\bk\s*=\s*(\d+)/i,
      ], { missing: "Number of processors", integer: true, min: 1 }),
    ],
    displayUnit: "",
    verify(values, result) {
      const p = measureValue(values, "parallelFraction");
      const k = measureValue(values, "processors");
      if (result <= 0) return failedVerification("Alternative Amdahl-form check", ["Speedup must be positive."], "Consistency check failed.");
      const alternative = k === 1 ? 1 : k / (1 + (k - 1) * (1 - p));
      return close(result, alternative, 1e-9)
        ? verified("Alternative Amdahl-form check", [`k ÷ (1 + (k − 1)(1 − p)) = ${formatNumber(alternative)} matches the speedup.`])
        : failedVerification("Alternative Amdahl-form check", [`Alternative form ${formatNumber(alternative)} versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "computer-science.amat",
    formulaId: "computer-science.amat",
    subject: "computer-science",
    topic: "Average memory access time",
    objectiveLabel: "Calculate average memory access time from cache hit/miss times",
    signals: [["average memory access time", "memory access time", "amat"], ["hit rate", "hit time", "miss time"]],
    excludes: ["pipeline", "cycles per instruction"],
    parameters: [
      regexNumberParameter("hitRate", "Cache hit rate", [
        /hit\s+rate\s*(?:of|=|is|:)?\s*([0-9]*\.?[0-9]+)\s*(%)?/i,
        /\bh\s*=\s*([0-9]*\.?[0-9]+)\s*(%)?/i,
      ], { missing: "Cache hit rate", percentAsFraction: true, min: 0, max: 1 }),
      {
        key: "hitTime",
        label: "Cache hit time",
        extract(context) {
          const match = /hit\s+time\s*(?:of|=|is|:)?\s*([0-9]*\.?[0-9]+)\s*(ns|µs|μs|us|ms|s)?\b/i.exec(context.text);
          if (!match) return { missing: "Cache hit time (ns)" };
          const value = Number(match[1]);
          const unit = match[2] ?? "ns";
          const factors: Record<string, number> = { ns: 1, "µs": 1e3, "μs": 1e3, us: 1e3, ms: 1e6, s: 1e9 };
          const factor = factors[unit];
          if (!Number.isFinite(value) || !factor) return { missing: "Cache hit time (ns)" };
          const ns = value * factor;
          return {
            value: ns,
            fact: makeNumberFact("Cache hit time", ns, { unit: "ns" }),
            assumption: match[2] && unit !== "ns" ? `Converted cache hit time from ${unit} to ns.` : match[2] ? undefined : "No unit was supplied for hit time; assumed nanoseconds.",
          };
        },
      },
      {
        key: "missTime",
        label: "Cache miss time",
        extract(context) {
          const match = /miss\s+time\s*(?:of|=|is|:)?\s*([0-9]*\.?[0-9]+)\s*(ns|µs|μs|us|ms|s)?\b/i.exec(context.text);
          if (!match) return { missing: "Cache miss time (ns)" };
          const value = Number(match[1]);
          const unit = match[2] ?? "ns";
          const factors: Record<string, number> = { ns: 1, "µs": 1e3, "μs": 1e3, us: 1e3, ms: 1e6, s: 1e9 };
          const factor = factors[unit];
          if (!Number.isFinite(value) || !factor) return { missing: "Cache miss time (ns)" };
          const ns = value * factor;
          return {
            value: ns,
            fact: makeNumberFact("Cache miss time", ns, { unit: "ns" }),
            assumption: match[2] && unit !== "ns" ? `Converted cache miss time from ${unit} to ns.` : match[2] ? undefined : "No unit was supplied for miss time; assumed nanoseconds.",
          };
        },
      },
    ],
    displayUnit: "ns",
    verify(values, result) {
      const hitRate = measureValue(values, "hitRate");
      const hitTime = measureValue(values, "hitTime");
      const missTime = measureValue(values, "missTime");
      const weighted = hitRate * hitTime + (1 - hitRate) * missTime;
      if (!close(result, weighted, 1e-9)) {
        return failedVerification("Weighted-time recomposition", [`hit rate × hit time + miss rate × miss time = ${formatNumber(weighted)} versus ${formatNumber(result)}.`], "Consistency check failed.");
      }
      if (hitRate < 1) {
        const recoveredMiss = (result - hitRate * hitTime) / (1 - hitRate);
        return close(recoveredMiss, missTime, 1e-9)
          ? verified("Miss-time inverse check", [`Solving for miss time gives ${formatNumber(recoveredMiss)} ns, matching the supplied miss time.`])
          : failedVerification("Miss-time inverse check", [`Recovered miss time ${formatNumber(recoveredMiss)} versus ${formatNumber(missTime)}.`], "Consistency check failed.");
      }
      return verified("Hit-only boundary check", ["With a 100% hit rate, AMAT equals the had hit time."]);
    },
  },
  {
    id: "computer-science.binary-search-worst-comparisons",
    formulaId: "computer-science.binary-search-worst-comparisons",
    subject: "computer-science",
    topic: "Binary-search worst-case comparisons",
    objectiveLabel: "Find worst-case key comparisons for binary search",
    signals: [["binary search"], ["worst-case", "worst case", "comparisons", "elements", "sorted array"]],
    excludes: ["average-case", "best-case", "interpolation"],
    parameters: [
      regexNumberParameter("elements", "Number of elements", [
        /binary\s+search[^.]*?(\d[\d,]*)\s+elements?/i,
        /(\d[\d,]*)\s+(?:sorted\s+)?elements?\b/i,
        /array\s+of\s+(\d[\d,]*)/i,
      ], { missing: "Number of sorted elements", integer: true, min: 1 }),
    ],
    displayUnit: "comparisons",
    postProcess(_values, context) {
      if (/\b(?:average|best)[- ]case\b/i.test(context.text) && !/\bworst[- ]case\b/i.test(context.text)) {
        return {
          unsupported: {
            capability: "average-case or best-case binary-search analysis",
            code: "unsupported-binary-search-case",
            message: "This bounded profile computes only worst-case key comparisons; average-case analysis requires an additional search-cost distribution.",
          },
        };
      }
      return {};
    },
    verify(values, result) {
      const n = measureValue(values, "elements");
      const lower = 2 ** (result - 1);
      const upper = 2 ** result;
      return lower <= n && n < upper
        ? verified("Comparison-level capacity check", [`2^(${formatNumber(result)}−1) = ${formatNumber(lower)} ≤ n = ${formatNumber(n)} < ${formatNumber(upper)} = 2^${formatNumber(result)} confirms the comparison bound.`])
        : failedVerification("Comparison-level capacity check", [`Bounds 2^(C−1) ≤ ${formatNumber(n)} < 2^C fail for C = ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
  {
    id: "computer-science.shannon-entropy-bits",
    formulaId: "computer-science.shannon-entropy-bits",
    subject: "computer-science",
    topic: "Shannon entropy",
    objectiveLabel: "Calculate Shannon entropy in bits",
    signals: [["shannon entropy", "shannon", "entropy"], ["distribution", "probabilities", "probability vector"]],
    excludes: ["differential entropy", "joint entropy", "conditional entropy"],
    parameters: [
      {
        key: "probabilities",
        label: "Probability distribution",
        extract(context) {
          const parsed = shannonProbabilities(context);
          if (parsed === null) return { missing: "Probability distribution such as [0.6, 0.3, 0.1]" };
          if (!Array.isArray(parsed)) return { invalid: parsed.invalid };
          if (parsed.length > 1000) return { invalid: "Too many probabilities for the bounded plan." };
          return {
            value: parsed,
            fact: makeFact("Probability distribution", parsed.map((value) => formatNumber(value)).join(", "), { kind: "dataset" }),
          };
        },
      },
    ],
    displayUnit: "bits",
    verify(values, result) {
      const probabilities = measureValues(values, "probabilities");
      const natural = probabilities.reduce((total, p) => total - p * Math.log(p), 0);
      const bits = natural / Math.log(2);
      return close(result, bits, 1e-9)
        ? verified("Natural-log conversion check", [`−(∑ p ln p) ÷ ln 2 = ${formatNumber(bits)} bits matches the result.`])
        : failedVerification("Natural-log conversion check", [`Natural-log conversion gives ${formatNumber(bits)} bits versus ${formatNumber(result)}.`], "Consistency check failed.");
    },
  },
{
    id: "actuarial.nominal-rate",
    formulaId: "actuarial.nominal-rate",
    subject: "actuarial",
    topic: "Nominal annual interest rate",
    objectiveLabel: "Convert an effective annual rate to an equivalent nominal annual rate",
    signals: [["equivalent nominal", "to a nominal annual", "nominal annual rate convertible", "nominal annual", "nominal interest", "nominal rate"], ["effective annual", "effective rate", "effective interest", "equivalent nominal"]],
    excludes: ["annuity", "perpetuity", "present value", "mortality", "premium"],
    parameters: [
            regexNumberParameter("effectiveRatePercent", "Effective annual rate", [
        /effective\s+(?:annual\s+)?(?:interest\s+)?rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*effective(?:\s+annual)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
      ], { missing: "Effective annual interest rate (%)", unit: "%" }),
      {
        key: "compoundsPerYear",
        label: "Compounding frequency",
        extract(context) {
          const value = compoundingFrequencyValue(context);
          if (value === null) return { missing: "Compounding frequency (annually, semi-annually, quarterly, monthly, weekly or daily)" };
          return { value, fact: makeNumberFact("Compounding frequency", value, { unit: "per year" }) };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const effective = measureValue(values, "effectiveRatePercent") / 100;
      const m = measureValue(values, "compoundsPerYear");
      const recomposed = (1 + result / m) ** m - 1;
      return close(recomposed, effective, 1e-9)
        ? verified("Forward accumulation check", ["(1 + nominal ÷ m)^m − 1 = " + formatNumber(recomposed) + " matches the supplied effective annual rate."])
        : failedVerification("Forward accumulation check", ["Recomposed effective rate " + formatNumber(recomposed) + " versus " + formatNumber(effective) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.discount-factor",
    formulaId: "actuarial.discount-factor",
    subject: "actuarial",
    topic: "Discount factor",
    objectiveLabel: "Compute the one-year present-value discount factor",
    signals: [["discount factor", "present value factor", "present value of 1", "present value of one", "discount factor v"]],
    excludes: ["annuity", "perpetuity", "bond", "duration", "premium"],
    parameters: [
            regexNumberParameter("effectiveRatePercent", "Effective annual rate", [
        /effective\s+(?:annual\s+)?(?:interest\s+)?rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*effective(?:\s+annual)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
      ], { missing: "Effective annual interest rate (%)", unit: "%" }),
    ],
    displayUnit: "",
    verify(values, result) {
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const recomposed = result * (1 + rate);
      return close(recomposed, 1, 1e-9)
        ? verified("Discount-factor recomposition", ["(1 + i) × v = " + formatNumber(recomposed) + " matches 1."])
        : failedVerification("Discount-factor recomposition", ["(1 + i) × v = " + formatNumber(recomposed) + " versus 1."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.force-of-interest",
    formulaId: "actuarial.force-of-interest",
    subject: "actuarial",
    topic: "Force of interest",
    objectiveLabel: "Compute the constant force of interest from an effective annual rate",
    signals: [["force of interest", "force of interest delta", "constant force of interest"], ["effective annual", "effective rate", "effective interest"]],
    excludes: ["mortality", "survival", "insurance", "annuity", "premium"],
    parameters: [
            regexNumberParameter("effectiveRatePercent", "Effective annual rate", [
        /effective\s+(?:annual\s+)?(?:interest\s+)?rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*effective(?:\s+annual)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
      ], { missing: "Effective annual interest rate (%)", unit: "%" }),
    ],
    displayUnit: "per year",
    verify(values, result) {
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const recomposed = Math.exp(result) - 1;
      return close(recomposed, rate, 1e-9)
        ? verified("Exponential inverse check", ["exp(delta) − 1 = " + formatNumber(recomposed) + " reproduces the effective annual rate."])
        : failedVerification("Exponential inverse check", ["exp(delta) − 1 = " + formatNumber(recomposed) + " versus " + formatNumber(rate) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.perpetuity-immediate-pv",
    formulaId: "actuarial.perpetuity-immediate-pv",
    subject: "actuarial",
    topic: "Perpetuity-immediate present value",
    objectiveLabel: "Find the present value of a level perpetuity-immediate",
    signals: [["perpetuity"], ["immediate", "end of each", "end of every", "period end", "ordinary perpetuity", "end of the period"]],
    excludes: ["due", "beginning", "start", "increasing", "limited expected", "mortality", "premium"],
    parameters: [
            regexNumberParameter("payment", "Payment per period", ["payment of", "payment", "paying", "pays"], { missing: "Payment per period", currency: true }),
            regexNumberParameter("effectiveRatePercent", "Effective rate per period", [
        /effective\s+(?:rate|interest)\s+per\s+period\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /(?:interest|effective)\s+rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:per\s+(?:year|period|annum)|effective)/i,
      ], { missing: "Effective rate per period (%)", unit: "%", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const payment = measureValue(values, "payment");
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const recovered = result * rate;
      return close(recovered, payment, 1e-9)
        ? verified("Rate-times-PV check", ["i × PV = " + formatNumber(recovered) + " reproduces the level payment."])
        : failedVerification("Rate-times-PV check", ["Recovered payment " + formatNumber(recovered) + " versus " + formatNumber(payment) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.increasing-annuity-immediate-pv",
    formulaId: "actuarial.increasing-annuity-immediate-pv",
    subject: "actuarial",
    topic: "Increasing annuity-immediate present value",
    objectiveLabel: "Find the present value of linearly increasing period-end payments",
    signals: [["increasing annuity", "increasing payments", "payments increase", "arithmetic progression"], ["present value", "annuity-immediate", "end of each", "immediate"]],
    excludes: ["perpetuity", "mortality", "insurance", "premium", "credibility", "due"],
    parameters: [
            regexNumberParameter("basePayment", "Base payment", ["base payment", "first payment", "initial payment", "payment of", "payment"], { missing: "Base payment amount", currency: true }),
            regexNumberParameter("effectiveRatePercent", "Effective rate per period", [
        /effective\s+(?:rate|interest)\s+per\s+period\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /(?:interest|effective)\s+rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:per\s+(?:year|period|annum)|effective)/i,
      ], { missing: "Effective rate per period (%)", unit: "%", exclusiveMin: true, min: 0 }),
            regexNumberParameter("periods", "Payment count", [/(\d+)\s+(?:level\s+|equal\s+|annual\s+)?(?:payments?|instalments?|installments?|periods?|years?)\b/i, /(?:over|for)\s+(\d+)\s*(?:payments?|periods?|years?)\b/i, /\bn\s*=\s*(\d+)/i], { missing: "Number of payments", integer: true, min: 1 }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const base = measureValue(values, "basePayment");
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const n = measureValue(values, "periods");
      const v = 1 / (1 + rate);
      const d = rate / (1 + rate);
      const aDue = (1 - v ** n) / d;
      const closed = base * (aDue - n * v ** n) / rate;
      return close(result, closed, 1e-9)
        ? verified("Closed-form increasing-annuity cross-check", ["(Ia)_n = C × (a_due − n v^n) ÷ i = " + formatNumber(closed) + " matches the result."])
        : failedVerification("Closed-form increasing-annuity cross-check", ["Closed-form value " + formatNumber(closed) + " versus " + formatNumber(result) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.constant-force-survival",
    formulaId: "actuarial.constant-force-survival",
    subject: "actuarial",
    topic: "Constant-force survival probability",
    objectiveLabel: "Compute survival probability under constant force of mortality",
    signals: [["survival probability", "probability of surviving", "survival for", "survives"], ["force of mortality", "constant force", "constant hazard"]],
    excludes: ["life table", "l_x", "l_{", "survival function", "apv", "insurance", "premium", "var", "tvar"],
    parameters: [
            regexNumberParameter("forceOfMortality", "Force of mortality", ["force of mortality", "force of mortality mu", "hazard rate", "mu"], { missing: "Constant force of mortality", exclusiveMin: true, min: 0 }),
            regexNumberParameter("years", "Survival horizon", [/(\d+(?:\.\d+)?)\s*years?\b/i, /(?:for|over)\s+(\d+(?:\.\d+)?)\s*years?\b/i, /\bt\s*=\s*(\d+(?:\.\d+)?)/i], { missing: "Survival horizon in years", min: 0 }),
    ],
    displayUnit: "probability",
    verify(values, result) {
      const mu = measureValue(values, "forceOfMortality");
      const years = measureValue(values, "years");
      const cdf = 1 - Math.exp(-mu * years);
      return close(1 - result, cdf, 1e-9)
        ? verified("Exponential CDF complement check", ["1 − exp(−μt) = " + formatNumber(cdf) + " matches the complement of the survival result."])
        : failedVerification("Exponential CDF complement check", ["Exponential CDF " + formatNumber(cdf) + " versus 1 − result = " + formatNumber(1 - result) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.table-survival-probability",
    formulaId: "actuarial.table-survival-probability",
    subject: "actuarial",
    topic: "Survival probability from a life table",
    objectiveLabel: "Compute a survival probability from life-table lives",
    signals: [["survival probability", "probability", "survives", "survive"], ["life table", "lives", "l_x", "l_{x", "lives at age"]],
    excludes: ["force of mortality", "constant force", "survival function", "S(x)", "hazard"],
    parameters: [
      {
        key: "livesAtAgeX",
        label: "Lives at age x",
        extract(context) {
          const found = excessLifeTableCounts(context);
          if (!found) return { missing: "Life-table lives at age x (l_x)" };
          return { value: found.lx, fact: makeNumberFact("Lives at age x", found.lx, { unit: "lives" }) };
        },
      },
      {
        key: "livesAtAgeXPlusT",
        label: "Lives at age x+t",
        extract(context) {
          const found = excessLifeTableCounts(context);
          if (!found) return { missing: "Life-table lives at age x+t (l_{x+t})" };
          if (found.lxt > found.lx) return { invalid: "Lives at age x+t cannot exceed lives at age x." };
          return { value: found.lxt, fact: makeNumberFact("Lives at age x+t", found.lxt, { unit: "lives" }) };
        },
      },
    ],
    displayUnit: "probability",
    verify(values, result) {
      const lx = measureValue(values, "livesAtAgeX");
      const lxt = measureValue(values, "livesAtAgeXPlusT");
      const recomposed = result * lx;
      return close(recomposed, lxt, 1e-9)
        ? verified("Lives recomposition check", ["t p_x × l_x = " + formatNumber(recomposed) + " matches l_{x+t}."])
        : failedVerification("Lives recomposition check", ["Recomposed lives " + formatNumber(recomposed) + " versus " + formatNumber(lxt) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.conditional-survival-probability",
    formulaId: "actuarial.conditional-survival-probability",
    subject: "actuarial",
    topic: "Conditional survival probability",
    objectiveLabel: "Compute conditional survival from survival-function values",
    signals: [["conditional survival", "survival probability", "survives", "survive"], ["survival function", "S(x)", "S(x+t)", "from birth"]],
    excludes: ["force of mortality", "constant force", "life table", "l_x", "lives", "hazard"],
    parameters: [
      {
        key: "survivalAtAgeX",
        label: "Survival function at age x",
        extract(context) {
          const found = conditionalSurvivalValues(context);
          if (!found) return { missing: "Survival function value S(x)" };
          return { value: found.sx, fact: makeNumberFact("Survival function S(x)", found.sx) };
        },
      },
      {
        key: "survivalAtAgeXPlusT",
        label: "Survival function at age x+t",
        extract(context) {
          const found = conditionalSurvivalValues(context);
          if (!found) return { missing: "Survival function value S(x+t)" };
          if (found.sxt > found.sx) return { invalid: "S(x+t) cannot exceed S(x)." };
          return { value: found.sxt, fact: makeNumberFact("Survival function S(x+t)", found.sxt) };
        },
      },
    ],
    displayUnit: "probability",
    verify(values, result) {
      const sx = measureValue(values, "survivalAtAgeX");
      const sxt = measureValue(values, "survivalAtAgeXPlusT");
      const recomposed = result * sx;
      return close(recomposed, sxt, 1e-9)
        ? verified("Survival-function recomposition", ["t p_x × S(x) = " + formatNumber(recomposed) + " matches S(x+t)."])
        : failedVerification("Survival-function recomposition", ["Recomposed survival " + formatNumber(recomposed) + " versus " + formatNumber(sxt) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.whole-life-apv-constant-force",
    formulaId: "actuarial.whole-life-apv-constant-force",
    subject: "actuarial",
    topic: "Whole-life APV under constant force",
    objectiveLabel: "Find the continuous whole-life insurance APV per unit benefit",
    signals: [["whole life", "whole-life", "actuarial present value", "apv"], ["constant force", "force of mortality", "continuous"]],
    excludes: ["term life", "term-life", "n-year term", "annuity", "premium", "survival", "reserve"],
    parameters: [
            regexNumberParameter("forceOfMortality", "Force of mortality", ["force of mortality", "hazard rate", "mu"], { missing: "Constant force of mortality", exclusiveMin: true, min: 0 }),
            regexNumberParameter("effectiveRatePercent", "Effective annual rate", [
        /effective\s+(?:annual\s+)?(?:interest\s+)?rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*effective(?:\s+annual)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
      ], { missing: "Effective annual interest rate (%)", unit: "%" }),
    ],
    displayUnit: "",
    verify(values, result) {
      const mu = measureValue(values, "forceOfMortality");
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const delta = Math.log(1 + rate);
      const complement = delta / (mu + delta);
      return close(1 - result, complement, 1e-9)
        ? verified("Integral complement check", ["1 − A_x = delta ÷ (mu + delta) = " + formatNumber(complement) + " matches the closed-form integral identity."])
        : failedVerification("Integral complement check", ["delta ÷ (mu + delta) = " + formatNumber(complement) + " versus 1 − A_x = " + formatNumber(1 - result) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.term-life-apv-constant-force",
    formulaId: "actuarial.term-life-apv-constant-force",
    subject: "actuarial",
    topic: "Term-life APV under constant force",
    objectiveLabel: "Find the continuous n-year term-life APV per unit benefit",
    signals: [["term life", "term-life", "n-year term", "term insurance"], ["constant force", "force of mortality", "continuous", "apv"]],
    excludes: ["whole life", "whole-life", "annuity", "premium", "reserve"],
    parameters: [
            regexNumberParameter("forceOfMortality", "Force of mortality", ["force of mortality", "hazard rate", "mu"], { missing: "Constant force of mortality", exclusiveMin: true, min: 0 }),
            regexNumberParameter("effectiveRatePercent", "Effective annual rate", [
        /effective\s+(?:annual\s+)?(?:interest\s+)?rate\s*(?:of|=|is|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
        /([0-9]+(?:\.[0-9]+)?)\s*%\s*effective(?:\s+annual)?/i,
        /\bi\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(%)?/i,
      ], { missing: "Effective annual interest rate (%)", unit: "%" }),
            regexNumberParameter("termYears", "Term in years", [/(\d+(?:\.\d+)?)[-\s]*year\s+term\b/i, /(?:term|period)\s*(?:of|=|is|:)?\s*(\d+(?:\.\d+)?)\s*years?/i, /(\d+(?:\.\d+)?)\s*years?\b/i, /\bn\s*=\s*(\d+(?:\.\d+)?)/i], { missing: "Term length in years", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "",
    verify(values, result) {
      const mu = measureValue(values, "forceOfMortality");
      const rate = measureValue(values, "effectiveRatePercent") / 100;
      const n = measureValue(values, "termYears");
      const delta = Math.log(1 + rate);
      const sum = mu + delta;
      const whole = mu / sum;
      const recomposed = whole * (1 - Math.exp(-sum * n));
      return close(result, recomposed, 1e-9)
        ? verified("Integral closed-form recomposition", ["mu ÷ (mu + delta) × (1 − exp(−(mu + delta)n)) = " + formatNumber(recomposed) + " matches the term APV."])
        : failedVerification("Integral closed-form recomposition", ["Recomposed term APV " + formatNumber(recomposed) + " versus " + formatNumber(result) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.level-net-premium",
    formulaId: "actuarial.level-net-premium",
    subject: "actuarial",
    topic: "Level net premium",
    objectiveLabel: "Find the level annual net premium from NSP and annuity-due factor",
    signals: [["level net premium", "level annual net premium", "net premium"], ["annuity-due factor", "annuity due factor", "a_due", "single premium", "apv"]],
    excludes: ["gross premium", "expense loading", "reserve", "prospective"],
    parameters: [
            regexNumberParameter("netSinglePremium", "Net single premium", ["net single premium", "single premium", "nsp", "apv of benefits"], { missing: "Net single premium", currency: true }),
            regexNumberParameter("annuityDueFactor", "Annuity-due factor", ["annuity-due factor", "annuity due factor", "a_due", "factor"], { missing: "Annuity-due factor", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const nsp = measureValue(values, "netSinglePremium");
      const factor = measureValue(values, "annuityDueFactor");
      const recomposed = result * factor;
      return close(recomposed, nsp, 1e-9)
        ? verified("Equivalence-principle recomposition", ["P × a_due = " + formatNumber(recomposed) + " matches the net single premium."])
        : failedVerification("Equivalence-principle recomposition", ["P × a_due = " + formatNumber(recomposed) + " versus " + formatNumber(nsp) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.gross-premium-loading",
    formulaId: "actuarial.gross-premium-loading",
    subject: "actuarial",
    topic: "Gross premium with expense loading",
    objectiveLabel: "Gross up a net premium for proportional expenses",
    signals: [["gross premium", "expense loading", "expense-loaded premium", "gross up"]],
    excludes: ["reserve", "prospective", "annuity-due factor", "single premium"],
    parameters: [
            regexNumberParameter("netPremium", "Net premium", ["net premium", "net premium p", "premium"], { missing: "Net premium", currency: true }),
      {
        key: "expenseLoadingRatio",
        label: "Expense loading ratio",
        extract(context) {
          const found = expenseLoadingRatioValue(context);
          if (!found) return { missing: "Expense loading ratio" };
          if (found.value < 0 || found.value >= 1) return { invalid: "Expense loading ratio must be at least 0 and less than 1." };
          return { value: found.value, fact: makeNumberFact("Expense loading ratio", found.value), assumption: found.assumption };
        },
      },
    ],
    displayUnit: "currency",
    verify(values, result) {
      const net = measureValue(values, "netPremium");
      const e = measureValue(values, "expenseLoadingRatio");
      const recomposed = result * (1 - e);
      return close(recomposed, net, 1e-9)
        ? verified("Premium loading recomposition", ["G × (1 − e) = " + formatNumber(recomposed) + " recovers the net premium."])
        : failedVerification("Premium loading recomposition", ["G × (1 − e) = " + formatNumber(recomposed) + " versus " + formatNumber(net) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.prospective-net-premium-reserve",
    formulaId: "actuarial.prospective-net-premium-reserve",
    subject: "actuarial",
    topic: "Prospective net-premium reserve",
    objectiveLabel: "Find the prospective net-premium reserve",
    signals: [["prospective reserve", "net-premium reserve", "net premium reserve"], ["future benefits", "future premium", "reserve"]],
    excludes: ["gross premium", "expense loading"],
    parameters: [
            regexNumberParameter("apvFutureBenefits", "APV of future benefits", ["apv of future benefits", "future benefits", "apv"], { missing: "APV of future benefits", currency: true }),
            regexNumberParameter("annualNetPremium", "Annual net premium", ["annual net premium", "net premium", "premium"], { missing: "Annual net premium", currency: true }),
            regexNumberParameter("annuityDueFutureFactor", "Future annuity-due factor", ["future annuity-due factor", "annuity-due future factor", "annuity due factor", "a_due"], { missing: "Future annuity-due factor", min: 0 }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const apv = measureValue(values, "apvFutureBenefits");
      const premium = measureValue(values, "annualNetPremium");
      const factor = measureValue(values, "annuityDueFutureFactor");
      const recomposed = result + premium * factor;
      return close(recomposed, apv, 1e-9)
        ? verified("Prospective balance check", ["V + P × a_due = " + formatNumber(recomposed) + " matches future benefit APV."])
        : failedVerification("Prospective balance check", ["V + P × a_due = " + formatNumber(recomposed) + " versus " + formatNumber(apv) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.exponential-var",
    formulaId: "actuarial.exponential-var",
    subject: "actuarial",
    topic: "Exponential Value at Risk",
    objectiveLabel: "Find the exponential-loss VaR at probability p",
    signals: [["value at risk", "var", "quantile"], ["exponential", "mean loss", "theta"]],
    excludes: ["tail value", "tvar", "expected shortfall", "limited expected", "entropy", "credibility"],
    parameters: [
            regexNumberParameter("meanLoss", "Mean loss", ["mean loss", "mean", "theta"], { missing: "Exponential mean loss", currency: true }),
      {
        key: "confidenceLevel",
        label: "Confidence level p",
        extract(context) {
          const found = confidenceLevelValue(context);
          if (!found) return { missing: "Confidence level p in (0, 1)" };
          if (found.value <= 0 || found.value >= 1) return { invalid: "Confidence level must lie strictly between 0 and 1." };
          return { value: found.value, fact: makeNumberFact("Confidence level p", found.value), assumption: found.assumption };
        },
      },
    ],
    displayUnit: "currency",
    verify(values, result) {
      const theta = measureValue(values, "meanLoss");
      const p = measureValue(values, "confidenceLevel");
      const cdf = 1 - Math.exp(-result / theta);
      return close(cdf, p, 1e-9)
        ? verified("Inverse-survival quantile check", ["1 − exp(−VaR ÷ theta) = " + formatNumber(cdf) + " matches p."])
        : failedVerification("Inverse-survival quantile check", ["CDF at VaR = " + formatNumber(cdf) + " versus " + formatNumber(p) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.exponential-tvar",
    formulaId: "actuarial.exponential-tvar",
    subject: "actuarial",
    topic: "Exponential Tail Value at Risk",
    objectiveLabel: "Find the exponential-loss TVaR at probability p",
    signals: [["tail value at risk", "tvar", "expected shortfall", "conditional tail expectation"], ["exponential", "mean loss", "theta"]],
    excludes: ["limited expected", "entropy", "credibility"],
    parameters: [
            regexNumberParameter("meanLoss", "Mean loss", ["mean loss", "mean", "theta"], { missing: "Exponential mean loss", currency: true }),
      {
        key: "confidenceLevel",
        label: "Confidence level p",
        extract(context) {
          const found = confidenceLevelValue(context);
          if (!found) return { missing: "Confidence level p in (0, 1)" };
          if (found.value <= 0 || found.value >= 1) return { invalid: "Confidence level must lie strictly between 0 and 1." };
          return { value: found.value, fact: makeNumberFact("Confidence level p", found.value), assumption: found.assumption };
        },
      },
    ],
    displayUnit: "currency",
    verify(values, result) {
      const theta = measureValue(values, "meanLoss");
      const p = measureValue(values, "confidenceLevel");
      const varValue = -theta * Math.log(1 - p);
      const excess = result - varValue;
      return close(excess, theta, 1e-9)
        ? verified("Memoryless excess check", ["TVaR − VaR = " + formatNumber(excess) + " equals the exponential mean theta."])
        : failedVerification("Memoryless excess check", ["TVaR − VaR = " + formatNumber(excess) + " versus theta = " + formatNumber(theta) + "."], "Consistency check failed.");
    },
  },
{
    id: "actuarial.aggregate-expected-loss",
    formulaId: "actuarial.aggregate-expected-loss",
    subject: "actuarial",
    topic: "Expected aggregate loss",
    objectiveLabel: "Compute expected aggregate loss from frequency and severity",
    signals: [["expected aggregate loss", "aggregate expected loss", "expected aggregate"]],
    alternativeSignals: [[["expected claim", "expected frequency", "claim count", "expected number of claims"], ["expected severity", "average severity", "mean severity"]]],
    excludes: ["limited expected", "credibility", "premium", "var", "tvar"],
    parameters: [
            regexNumberParameter("expectedFrequency", "Expected claim frequency", ["expected frequency", "expected claim count", "expected number of claims", "claim count", "frequency"], { missing: "Expected claim frequency" }),
            regexNumberParameter("expectedSeverity", "Expected claim severity", ["expected severity", "average severity", "mean severity", "severity"], { missing: "Expected claim severity", currency: true }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const frequency = measureValue(values, "expectedFrequency");
      const severity = measureValue(values, "expectedSeverity");
      const recovered = frequency === 0 ? 0 : result / frequency;
      return close(recovered, severity, 1e-9)
        ? verified("Frequency-severity inverse check", ["Recovered expected severity = " + formatNumber(recovered) + " matches the supplied severity."])
        : failedVerification("Frequency-severity inverse check", ["Recovered severity " + formatNumber(recovered) + " versus " + formatNumber(severity) + "."], "Consistency check failed.");
    },
  },
{
    id: "stats.poisson-pmf",
    formulaId: "stats.poisson-pmf",
    subject: "statistics",
    topic: "Poisson probability mass",
    objectiveLabel: "Find a Poisson probability P(X = k)",
    signals: [["poisson"]],
    excludes: ["binomial", "negative binomial", "exponential"],
    parameters: [
            regexNumberParameter("meanRate", "Poisson mean rate", ["mean rate", "mean", "rate", "lambda"], { missing: "Poisson mean rate lambda", exclusiveMin: true, min: 0 }),
            regexNumberParameter("events", "Event count", [/P\s*\(\s*X\s*=\s*(\d+)\s*\)/i, /(\d+)\s+(?:events?|occurrences?|successes?)\b/i, /\bk\s*=\s*(\d+)/i], { missing: "Event count k", integer: true, min: 0 }),
    ],
    displayUnit: "probability",
    verify(values, result) {
      const lambda = measureValue(values, "meanRate");
      const k = measureValue(values, "events");
      let factorial = 1;
      for (let index = 2; index <= k; index += 1) factorial *= index;
      const direct = Math.exp(-lambda) * lambda ** k / factorial;
      return close(result, direct, 1e-9)
        ? verified("Direct factorial definition check", ["exp(−lambda) × lambda^k ÷ k! = " + formatNumber(direct) + " matches the result."])
        : failedVerification("Direct factorial definition check", ["Direct factorial evaluation " + formatNumber(direct) + " versus " + formatNumber(result) + "."], "Consistency check failed.");
    },
  },
{
    id: "stats.sample-size-for-mean",
    formulaId: "stats.sample-size-for-mean",
    subject: "statistics",
    topic: "Sample size for a mean interval",
    objectiveLabel: "Find the required continuous sample size for a mean margin of error",
    signals: [["sample size", "sample-size", "number of observations"], ["margin of error", "confidence", "standard deviation", "sigma"]],
    excludes: ["pooled", "proportion", "two-proportion", "variance"],
    parameters: [
            regexNumberParameter("criticalValue", "Critical value z", ["z", "critical value", "z-score"], { missing: "Critical value z", exclusiveMin: true, min: 0 }),
            regexNumberParameter("standardDeviation", "Standard deviation", ["standard deviation", "standard dev", "sigma"], { missing: "Population standard deviation", exclusiveMin: true, min: 0 }),
            regexNumberParameter("marginOfError", "Margin of error", ["margin of error", "error", "margin", "within"], { missing: "Desired margin of error", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "count",
    verify(values, result) {
      const z = measureValue(values, "criticalValue");
      const sigma = measureValue(values, "standardDeviation");
      const margin = measureValue(values, "marginOfError");
      const recomposed = z * sigma / Math.sqrt(result);
      return close(recomposed, margin, 1e-9)
        ? verified("Margin square-root reverse check", ["z × sigma ÷ sqrt(n) = " + formatNumber(recomposed) + " recovers the desired margin of error."])
        : failedVerification("Margin square-root reverse check", ["z × sigma ÷ sqrt(n) = " + formatNumber(recomposed) + " versus " + formatNumber(margin) + "."], "Consistency check failed.");
    },
  },
{
    id: "stats.pooled-proportion-se",
    formulaId: "stats.pooled-proportion-se",
    subject: "statistics",
    topic: "Pooled two-proportion standard error",
    objectiveLabel: "Find the pooled standard error for two proportions",
    signals: [["pooled"], ["standard error", "proportion", "two-proportion", "two proportions"]],
    alternativeSignals: [[["two proportions", "two-proportion"], ["standard error", "pooled"]]],
    excludes: ["sample size", "confidence interval margin", "binomial"],
    parameters: [
      {
        key: "successes1",
        label: "Successes in sample 1",
        extract(context) {
          const found = pooledProportionCounts(context);
          if (!found) return { missing: "Success count x1 for sample 1" };
          return { value: found.x1, fact: makeFact("Successes in sample 1", formatNumber(found.x1), { numericValue: found.x1, kind: "number" }) };
        },
      },
      {
        key: "sampleSize1",
        label: "Sample size 1",
        extract(context) {
          const found = pooledProportionCounts(context);
          if (!found) return { missing: "Sample size n1" };
          if (found.n1 <= 0 || found.x1 > found.n1) return { invalid: "Sample 1 requires n1 > 0 and 0 <= x1 <= n1." };
          return { value: found.n1, fact: makeFact("Sample size 1", formatNumber(found.n1), { numericValue: found.n1, kind: "number" }) };
        },
      },
      {
        key: "successes2",
        label: "Successes in sample 2",
        extract(context) {
          const found = pooledProportionCounts(context);
          if (!found) return { missing: "Success count x2 for sample 2" };
          return { value: found.x2, fact: makeFact("Successes in sample 2", formatNumber(found.x2), { numericValue: found.x2, kind: "number" }) };
        },
      },
      {
        key: "sampleSize2",
        label: "Sample size 2",
        extract(context) {
          const found = pooledProportionCounts(context);
          if (!found) return { missing: "Sample size n2" };
          if (found.n2 <= 0 || found.x2 > found.n2) return { invalid: "Sample 2 requires n2 > 0 and 0 <= x2 <= n2." };
          return { value: found.n2, fact: makeFact("Sample size 2", formatNumber(found.n2), { numericValue: found.n2, kind: "number" }) };
        },
      },
    ],
    displayUnit: "",
    verify(values, result) {
      const x1 = measureValue(values, "successes1");
      const n1 = measureValue(values, "sampleSize1");
      const x2 = measureValue(values, "successes2");
      const n2 = measureValue(values, "sampleSize2");
      const pooled = (x1 + x2) / (n1 + n2);
      const recomposed = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
      return close(result, recomposed, 1e-9)
        ? verified("Pooled-proportion recomposition", ["sqrt(p_pool(1 − p_pool)(1/n1 + 1/n2)) = " + formatNumber(recomposed) + " matches the result."])
        : failedVerification("Pooled-proportion recomposition", ["Recomposed SE " + formatNumber(recomposed) + " versus " + formatNumber(result) + "."], "Consistency check failed.");
    },
  },
{
    id: "finance.bond-price",
    formulaId: "finance.bond-price",
    subject: "finance",
    topic: "Fixed-rate bond price",
    objectiveLabel: "Price an annual-coupon bond at a constant yield",
    signals: [["bond price", "price of a bond", "price the bond", "value of a bond", "bond value"], ["coupon", "face value", "par value", "yield to maturity", "yield"]],
    excludes: ["macaulay", "modified duration", "duration", "dividend"],
    parameters: [
            regexNumberParameter("faceValue", "Face value", ["face value", "par value", "face", "par", "redemption value"], { missing: "Bond face value", currency: true }),
            regexNumberParameter("couponRatePercent", "Coupon rate", ["coupon rate", "annual coupon rate", "coupon"], { missing: "Annual coupon rate (%)", unit: "%", min: 0 }),
            regexNumberParameter("yieldPercent", "Yield to maturity", ["yield to maturity", "yield", "required yield", "market yield"], { missing: "Yield to maturity (%)", unit: "%", exclusiveMin: true, min: -100 }),
            regexNumberParameter("periods", "Years to maturity", [/(\d+)\s+years?\s+to\s+maturity\b/i, /(\d+)\s+years?\b/i, /periods?\s*(?:of|=|is|:)?\s*(\d+)\b/i], { missing: "Years to maturity", integer: true, min: 1 }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const face = measureValue(values, "faceValue");
      const couponPct = measureValue(values, "couponRatePercent");
      const y = measureValue(values, "yieldPercent") / 100;
      const n = measureValue(values, "periods");
      const coupon = face * couponPct / 100;
      let price = 0;
      for (let t = 1; t <= n; t += 1) price += coupon / (1 + y) ** t;
      price += face / (1 + y) ** n;
      return close(result, price, 1e-9)
        ? verified("Direct discounted cash-flow check", ["Sum of discounted coupons plus discounted face value = " + formatNumber(price) + " matches the bond price."])
        : failedVerification("Direct discounted cash-flow check", ["Direct cash-flow sum " + formatNumber(price) + " versus " + formatNumber(result) + "."], "Consistency check failed.");
    },
  },
{
    id: "finance.macaulay-duration",
    formulaId: "finance.macaulay-duration",
    subject: "finance",
    topic: "Macaulay duration",
    objectiveLabel: "Compute present-value-weighted average time to cash flows",
    signals: [["macaulay duration", "macaulay"], ["cash flows", "cash flow", "yield"]],
    excludes: ["modified duration", "convexity"],
    parameters: [
      {
        key: "cashFlows",
        label: "Cash flows",
        extract(context) {
          const values = cashFlowList(context);
          if (!values) return { missing: "Cash-flow list such as [100, 100, 1100]" };
          if (values.length > 500) return { invalid: "Too many cash-flow entries for the bounded plan." };
          return { value: values, fact: makeFact("Cash flows", values.map((value) => formatNumber(value)).join(", "), { kind: "dataset" }) };
        },
      },
            regexNumberParameter("yieldPercent", "Yield per period", ["yield", "yield per period", "interest rate"], { missing: "Yield per period (%)", unit: "%", exclusiveMin: true, min: -100 }),
    ],
    displayUnit: "years",
    verify(values, result) {
      const flows = measureValues(values, "cashFlows");
      const y = measureValue(values, "yieldPercent") / 100;
      let price = 0;
      let weighted = 0;
      for (let index = 0; index < flows.length; index += 1) {
        const pv = flows[index] / (1 + y) ** (index + 1);
        price += pv;
        weighted += (index + 1) * pv;
      }
      const direct = weighted / price;
      return close(result, direct, 1e-9)
        ? verified("PV-weighted time sum check", ["sum(t × PV_t) ÷ sum(PV_t) = " + formatNumber(direct) + " matches Macaulay duration."])
        : failedVerification("PV-weighted time sum check", ["Direct weighted duration " + formatNumber(direct) + " versus " + formatNumber(result) + "."], "Consistency check failed.");
    },
  },
{
    id: "finance.modified-duration",
    formulaId: "finance.modified-duration",
    subject: "finance",
    topic: "Modified duration",
    objectiveLabel: "Convert Macaulay duration to modified duration",
    signals: [["modified duration"], ["macaulay", "yield"]],
    excludes: ["macaulay duration directly"],
    parameters: [
            regexNumberParameter("macaulayDuration", "Macaulay duration", ["macaulay duration", "duration"], { missing: "Macaulay duration", min: 0 }),
            regexNumberParameter("yieldPercent", "Yield per period", ["yield", "yield per period", "interest rate"], { missing: "Yield per period (%)", unit: "%", exclusiveMin: true, min: -100 }),
    ],
    displayUnit: "years",
    verify(values, result) {
      const mac = measureValue(values, "macaulayDuration");
      const y = measureValue(values, "yieldPercent") / 100;
      const recomposed = result * (1 + y);
      return close(recomposed, mac, 1e-9)
        ? verified("Duration relationship check", ["D_mod × (1 + y) = " + formatNumber(recomposed) + " recovers Macaulay duration."])
        : failedVerification("Duration relationship check", ["D_mod × (1 + y) = " + formatNumber(recomposed) + " versus " + formatNumber(mac) + "."], "Consistency check failed.");
    },
  },
{
    id: "finance.dividend-discount-price",
    formulaId: "finance.dividend-discount-price",
    subject: "finance",
    topic: "Dividend discount model price",
    objectiveLabel: "Value a share under the constant-growth dividend discount model",
    signals: [["dividend discount", "constant growth", "dividend growth model", "gordon growth"], ["intrinsic value", "share price", "stock price", "price today", "next dividend", "d1"]],
    alternativeSignals: [[["next dividend", "dividend", "d1"], ["required return", "required rate of return", "growth rate", "intrinsic value", "share price"]]],
    excludes: ["bond", "duration"],
    parameters: [
            regexNumberParameter("nextDividend", "Next dividend D1", ["next dividend", "expected dividend", "dividend", "d1"], { missing: "Expected next dividend D1", currency: true }),
            regexNumberParameter("requiredReturnPercent", "Required return", ["required return", "required rate of return", "return", "discount rate"], { missing: "Required return (%)", unit: "%", exclusiveMin: true, min: -100 }),
            regexNumberParameter("growthRatePercent", "Dividend growth rate", ["growth rate", "dividend growth", "growth"], { missing: "Dividend growth rate (%)", unit: "%" }),
    ],
    displayUnit: "currency",
    verify(values, result) {
      const d1 = measureValue(values, "nextDividend");
      const r = measureValue(values, "requiredReturnPercent") / 100;
      const g = measureValue(values, "growthRatePercent") / 100;
      const recovered = d1 / result + g;
      return close(recovered, r, 1e-9)
        ? verified("Total-return recomposition", ["D1 ÷ P0 + g = " + formatNumber(recovered) + " reproduces the required return."])
        : failedVerification("Total-return recomposition", ["Recovered return " + formatNumber(recovered) + " versus " + formatNumber(r) + "."], "Consistency check failed.");
    },
  },
{
    id: "engineering.axial-strain",
    formulaId: "engineering.axial-strain",
    subject: "engineering",
    topic: "Engineering axial strain",
    objectiveLabel: "Compute normal strain from length change",
    signals: [["axial strain", "normal strain", "engineering strain"], ["length", "elongation", "change in length", "gauge length"]],
    excludes: ["stress", "young", "modulus", "reynolds", "capacitor"],
    parameters: [
            regexNumberParameter("changeInLength", "Change in length", ["change in length", "elongation", "extension", "delta l"], { missing: "Change in length" }),
            regexNumberParameter("originalLength", "Original length", ["original length", "gauge length", "initial length", "length"], { missing: "Original length", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "",
    verify(values, result) {
      const change = measureValue(values, "changeInLength");
      const original = measureValue(values, "originalLength");
      const recomposed = result * original;
      return close(recomposed, change, 1e-9)
        ? verified("Strain-length recomposition", ["epsilon × L0 = " + formatNumber(recomposed) + " recovers the change in length."])
        : failedVerification("Strain-length recomposition", ["epsilon × L0 = " + formatNumber(recomposed) + " versus " + formatNumber(change) + "."], "Consistency check failed.");
    },
  },
{
    id: "engineering.youngs-modulus",
    formulaId: "engineering.youngs-modulus",
    subject: "engineering",
    topic: "Young's modulus",
    objectiveLabel: "Compute Young's modulus from stress and strain",
    signals: [["young's modulus", "young modulus", "elastic modulus"], ["stress", "strain"]],
    excludes: ["reynolds", "capacitor", "axial stress only"],
    parameters: [
            regexNumberParameter("stress", "Stress", ["stress", "axial stress", "sigma"], { missing: "Axial stress", exclusiveMin: true, min: 0 }),
            regexNumberParameter("strain", "Strain", ["strain", "axial strain", "epsilon"], { missing: "Axial strain", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "Pa",
    verify(values, result) {
      const stress = measureValue(values, "stress");
      const strain = measureValue(values, "strain");
      const recomposed = result * strain;
      return close(recomposed, stress, 1e-9)
        ? verified("Stress-strain recomposition", ["E × epsilon = " + formatNumber(recomposed) + " recovers the supplied stress."])
        : failedVerification("Stress-strain recomposition", ["E × epsilon = " + formatNumber(recomposed) + " versus " + formatNumber(stress) + "."], "Consistency check failed.");
    },
  },
{
    id: "engineering.reynolds-number",
    formulaId: "engineering.reynolds-number",
    subject: "engineering",
    topic: "Reynolds number",
    objectiveLabel: "Compute the dimensionless Reynolds number for pipe flow",
    signals: [["reynolds number", "reynolds"], ["density", "velocity", "diameter", "viscosity"]],
    excludes: ["stress", "strain", "capacitor", "resonant"],
    parameters: [
            regexNumberParameter("density", "Density", ["density", "rho"], { missing: "Fluid density", exclusiveMin: true, min: 0 }),
            regexNumberParameter("velocity", "Mean velocity", ["mean velocity", "velocity", "speed"], { missing: "Mean velocity", min: 0 }),
            regexNumberParameter("diameter", "Pipe diameter", ["pipe diameter", "diameter"], { missing: "Pipe diameter", exclusiveMin: true, min: 0 }),
            regexNumberParameter("dynamicViscosity", "Dynamic viscosity", ["dynamic viscosity", "viscosity", "mu"], { missing: "Dynamic viscosity", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "",
    verify(values, result) {
      const density = measureValue(values, "density");
      const velocity = measureValue(values, "velocity");
      const diameter = measureValue(values, "diameter");
      const viscosity = measureValue(values, "dynamicViscosity");
      const recomposed = viscosity * result;
      const numerator = density * velocity * diameter;
      return close(recomposed, numerator, 1e-9)
        ? verified("Viscous-force inverse check", ["mu × Re = " + formatNumber(recomposed) + " matches rho × v × D."])
        : failedVerification("Viscous-force inverse check", ["mu × Re = " + formatNumber(recomposed) + " versus rho × v × D = " + formatNumber(numerator) + "."], "Consistency check failed.");
    },
  },
{
    id: "electrical.capacitor-energy",
    formulaId: "electrical.capacitor-energy",
    subject: "engineering",
    topic: "Charged capacitor energy",
    objectiveLabel: "Compute the energy stored in an ideal capacitor",
    signals: [["capacitor", "capacitance"], ["energy", "stored energy", "joules"]],
    excludes: ["resonant", "frequency", "inductance", "parallel resistor"],
    parameters: [
            regexNumberParameter("capacitance", "Capacitance", ["capacitance", "capacitor"], { missing: "Capacitance in farads", min: 0, multiplier: 1 }),
            regexNumberParameter("voltage", "Voltage", ["voltage across", "voltage", "potential difference", "volts"], { missing: "Voltage across capacitor" }),
    ],
    displayUnit: "J",
    verify(values, result) {
      const c = measureValue(values, "capacitance");
      const v = measureValue(values, "voltage");
      const recomposed = Math.sqrt(2 * result / c);
      return close(Math.abs(recomposed), Math.abs(v), 1e-9)
        ? verified("Energy-voltage inverse check", ["sqrt(2E ÷ C) = " + formatNumber(recomposed) + " recovers |V|."])
        : failedVerification("Energy-voltage inverse check", ["Recovered voltage " + formatNumber(recomposed) + " versus " + formatNumber(v) + "."], "Consistency check failed.");
    },
  },
{
    id: "computer-science.data-transfer-time",
    formulaId: "computer-science.data-transfer-time",
    subject: "computer-science",
    topic: "Data transfer time",
    objectiveLabel: "Compute ideal data transfer time from size and bandwidth",
    signals: [["transfer time", "transmission time", "data transfer"], ["bandwidth", "data size", "bytes"]],
    excludes: ["memory access", "speedup", "entropy", "binary search"],
    parameters: [
            regexNumberParameter("dataSizeBytes", "Data size", [/(\d[\d,]*)\s*bytes?\b/i, /(?:data\s+size|file\s+size|size)\s*(?:of|=|is|:)?\s*(\d[\d,]*)\s*(?:bytes?)?/i], { missing: "Data size in bytes", min: 0 }),
            regexNumberParameter("bandwidthBytesPerSecond", "Bandwidth", ["bandwidth", "transfer rate", "effective bandwidth"], { missing: "Bandwidth in bytes per second", exclusiveMin: true, min: 0 }),
    ],
    displayUnit: "seconds",
    verify(values, result) {
      const bytes = measureValue(values, "dataSizeBytes");
      const bandwidth = measureValue(values, "bandwidthBytesPerSecond");
      const recomposed = result * bandwidth;
      return close(recomposed, bytes, 1e-9)
        ? verified("Bandwidth-time recomposition", ["t × bandwidth = " + formatNumber(recomposed) + " recovers the data size."])
        : failedVerification("Bandwidth-time recomposition", ["t × bandwidth = " + formatNumber(recomposed) + " versus " + formatNumber(bytes) + " bytes."], "Consistency check failed.");
    },
  },
  {
    id: "math.weighted-mean",
    formulaId: "math.weighted-mean",
    subject: "statistics",
    topic: "Weighted mean",
    objectiveLabel: "Find the weighted mean",
    signals: [["weighted average", "weighted mean"]],
    parameters: [listParameter("values", "Values"), listParameter("weights", "Weights")],
    displayUnit: "",
    verify(values, result) {
      const xs = values.values, ws = values.weights;
      if (!Array.isArray(xs) || !Array.isArray(ws) || xs.length !== ws.length || !xs.length)
        return failedVerification("Weighted deviation balance", ["Missing paired values and weights."], "Invalid pairs.");
      const residual = xs.reduce((sum, x, i) => sum + (x - result) * ws[i], 0);
      return close(residual, 0, 1e-9 * Math.max(1, ...xs.map(Math.abs)) * Math.max(1, ...ws))
        ? verified("Weighted deviation balance", ["The weighted deviations from the mean sum to zero."])
        : failedVerification("Weighted deviation balance", ["Weighted deviations do not balance."], "Independent balance check failed.");
    },
  },
  unsupportedTimingProfile("finance.annuity-present-value", [["annuity"], ["present value"]]),
  unsupportedTimingProfile("finance.annuity-future-value", [["annuity"], ["future value", "accumulated value", "amount after"]]),
];

function signalPhrasePresent(lowerText: string, candidate: string): boolean {
  if (candidate === "percent" || candidate === "percentage") {
    return /%/.test(lowerText) || phrasePresent(lowerText, candidate);
  }
  if (candidate === "%") {
    return /%/.test(lowerText) || phrasePresent(lowerText, "percent") || phrasePresent(lowerText, "percentage");
  }
  return phrasePresent(lowerText, candidate);
}

export function profileMatches(profile: FormulaProfile, lowerText: string): { matched: boolean; score: number } {
  if (profile.excludes?.some((phrase) => phrasePresent(lowerText, phrase))) return { matched: false, score: 0 };
  let primaryScore = 0;
  let primaryMatched = true;
  for (const group of profile.signals) {
    const phrase = group.find((candidate) => signalPhrasePresent(lowerText, candidate));
    if (!phrase) {
      primaryMatched = false;
      break;
    }
    primaryScore += 10 + phrase.length;
  }
  let bestAlternative = 0;
  if (profile.alternativeSignals?.length) {
    for (const signalSet of profile.alternativeSignals) {
      let alternativeScore = 0;
      let setMatched = true;
      for (const group of signalSet) {
        const phrase = group.find((candidate) => signalPhrasePresent(lowerText, candidate));
        if (!phrase) {
          setMatched = false;
          break;
        }
        alternativeScore += 10 + phrase.length;
      }
      if (setMatched && alternativeScore > bestAlternative) bestAlternative = alternativeScore;
    }
  }
  if (primaryMatched) return { matched: true, score: primaryScore + bestAlternative + 100 };
  if (bestAlternative > 0) return { matched: true, score: bestAlternative };
  return { matched: false, score: 0 };
}

export function extractProfileInputs(profile: FormulaProfile, context: ExtractionContext): ProfileExtractionOutcome {
  const facts: ExtractedFact[] = [];
  const assumptions: string[] = [];
  const values: ParameterValues = {};
  const missing: string[] = [];
  for (const parameter of profile.parameters) {
    const extracted = parameter.extract(context);
    if (extracted.unsupported) {
      return { ok: false, kind: "unsupported", unsupported: extracted.unsupported, facts, assumptions };
    }
    if (extracted.invalid) {
      return { ok: false, kind: "invalid", message: extracted.invalid, facts, assumptions };
    }
    if (extracted.fact) facts.push(extracted.fact);
    if (extracted.assumption) assumptions.push(extracted.assumption);
    if (extracted.value === undefined) {
      missing.push(extracted.missing ?? `${parameter.label} is missing.`);
    } else {
      values[parameter.key] = extracted.value;
    }
  }
  if (missing.length) {
    return { ok: false, kind: "missing", missingInformation: missing, facts, assumptions };
  }
  if (profile.postProcess) {
    const processed = profile.postProcess(values, context);
    if (processed.assumptions) assumptions.push(...processed.assumptions);
    if (processed.unsupported) return { ok: false, kind: "unsupported", unsupported: processed.unsupported, facts, assumptions };
    if (processed.invalidMessage) return { ok: false, kind: "invalid", message: processed.invalidMessage, facts, assumptions };
    if (processed.missingInformation?.length) {
      return { ok: false, kind: "missing", missingInformation: [...processed.missingInformation], facts, assumptions };
    }
  }
  const formulaValues: FormulaValueMap = { ...values };
  const displayUnit = typeof profile.displayUnit === "function" ? profile.displayUnit(formulaValues) : profile.displayUnit;
  return { ok: true, values: formulaValues, facts, assumptions, currency: context.currency, displayUnit };
}

export function detectRequestedRounding(text: string): number | undefined {
  return detectRoundingRequest(text);
}
