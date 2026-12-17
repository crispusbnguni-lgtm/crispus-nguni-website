import type { ExtractedFact, FormulaValueMap, SessionEntry, UnsupportedCapability } from "./contracts.ts";
import { makeFact } from "./contracts.ts";
import { extractQuantityMentions, mentionDurationYears } from "./quantities.ts";
import { formatNumber } from "./normalize.ts";
import { getKnowledgeFormula } from "./formula-knowledge.ts";
import { FORMULA_PROFILES, type FormulaProfile } from "./profiles.ts";

export type FollowUpMode = "parameter-change" | "total-interest";

export function detectFollowUpMode(normalizedQuestion: string): { mode: FollowUpMode; matchedRule: string } | null {
  const text = normalizedQuestion.trim();
  if (/\bwhat if\b/i.test(text)) return { mode: "parameter-change", matchedRule: "follow-up phrase: what if" };
  if (/\bwhat would\b[^.]*\bbe if\b/i.test(text)) return { mode: "parameter-change", matchedRule: "follow-up phrase: what would ... be if" };
  if (/^(?:and\s+)?(?:now|next|then|also)\b[^.]*\b(?:total interest|interest earned|interest paid|total cost|total repayment)\b/i.test(text)) {
    return { mode: "total-interest", matchedRule: "follow-up phrase: now calculate total interest" };
  }
  if (/\b(?:now|next|then|also)\b[^.]*\b(?:calculate|find|compute|determine)\b[^.]*\b(?:total interest|interest earned|interest paid)\b/i.test(text)) {
    return { mode: "total-interest", matchedRule: "follow-up phrase: now calculate total interest" };
  }
  if (/\b(?:recalculate|recompute|re-?run)\b/i.test(text)) return { mode: "parameter-change", matchedRule: "follow-up phrase: recalculate" };
  if (/^(?:now\s+|next\s+|then\s+)?(?:if|suppose|assume|take)\b[^.]*\b(?:rate|interest|principal|payment|term|period|years?|price|cost)\b[^.]*\b(?:increases?|decreases?|changes?|rises?|falls?|becomes?|is now|is set to|goes up|goes down)\b/i.test(text)) {
    return { mode: "parameter-change", matchedRule: "follow-up conditional: <parameter> <change>" };
  }
  if (/\b(?:using|with)\s+(?:a\s+|an\s+|the\s+)?(?:new|different|updated|revised)\s+(?:rate|interest|principal|payment|term|price|cost)\b/i.test(text)) {
    return { mode: "parameter-change", matchedRule: "follow-up phrase: new/reduced/different parameter" };
  }
  if (/\b(?:instead|same calculation|previous result|above result|prior result)\b/i.test(text)) {
    return { mode: "parameter-change", matchedRule: "follow-up anaphora" };
  }
  return null;
}

function latestEntry(session: readonly SessionEntry[] | undefined): SessionEntry | undefined {
  if (!session || !session.length) return undefined;
  return session[session.length - 1];
}

function labelForKey(key: string, formulaId: string, fallback: string): string {
  const record = getKnowledgeFormula(formulaId);
  const variable = record?.requiredVariables.find((candidate) => candidate.key === key);
  return variable?.label ?? fallback;
}

function findProfileForEntry(entry: SessionEntry): FormulaProfile | undefined {
  return (
    FORMULA_PROFILES.find((profile) => profile.id === entry.formulaProfileId && profile.formulaId === entry.formulaId) ??
    FORMULA_PROFILES.find((profile) => profile.id === entry.formulaId) ??
    FORMULA_PROFILES.find((profile) => profile.formulaId === entry.formulaId && !profile.id.includes("blocked"))
  );
}

const PARAMETER_GROUPS: ReadonlyArray<{ pattern: RegExp; keys: readonly string[]; keyPattern: RegExp; label: string }> = [
  { pattern: /\b(?:interest rate|annual rate|rate)\b/i, keys: ["ratePercent", "annualRatePercent", "nominalPercent"], keyPattern: /rate/i, label: "rate" },
  { pattern: /\b(?:principal|present value|present amount|investment|deposit|loan amount|loan principal)\b/i, keys: ["principal", "presentValue", "beginningValue"], keyPattern: /^(?:principal|presentValue|beginningValue)$/i, label: "principal/present value" },
  { pattern: /\b(?:future value|future amount|accumulated value|ending value)\b/i, keys: ["futureValue", "endingValue"], keyPattern: /^(?:futureValue|endingValue)$/i, label: "future/ending value" },
  { pattern: /\b(?:years?|periods?|term|time|duration)\b/i, keys: ["periods", "years"], keyPattern: /^(?:periods|years)$/i, label: "duration" },
  { pattern: /\b(?:payment|instal?ments?)\b/i, keys: ["payment"], keyPattern: /payment/i, label: "payment" },
  { pattern: /\binflation\b/i, keys: ["inflationPercent"], keyPattern: /inflation/i, label: "inflation" },
  { pattern: /\b(?:selling price|share price|price per unit|price)\b/i, keys: ["price", "sellingPrice"], keyPattern: /price/i, label: "price" },
  { pattern: /\b(?:fixed costs?|variable cost|unit cost|cost of goods sold|cost)\b/i, keys: ["fixedCosts", "variableCost", "sellingPrice", "cost", "costOfGoodsSold"], keyPattern: /cost/i, label: "cost" },
];

function pickKnownKey(question: string, entry: SessionEntry): { key: string; label: string } | null {
  const known = entry.knownValues ?? {};
  const knownKeys = Object.keys(known).filter((key) => typeof known[key] === "number");
  for (const group of PARAMETER_GROUPS) {
    if (!group.pattern.test(question)) continue;
    for (const preferred of group.keys) {
      if (knownKeys.includes(preferred)) return { key: preferred, label: labelForKey(preferred, entry.formulaId ?? "", group.label) };
    }
    const matching = knownKeys.find((key) => group.keyPattern.test(key));
    if (matching) return { key: matching, label: labelForKey(matching, entry.formulaId ?? "", group.label) };
  }
  if (knownKeys.length === 1 && /\b(?:increases?|decreases?|changes?|becomes?|is now|set to|to)\b/i.test(question)) {
    const key = knownKeys[0];
    return { key, label: labelForKey(key, entry.formulaId ?? "", key) };
  }
  return null;
}

export type ParameterChangeResolution =
  | {
      ok: true;
      key: string;
      label: string;
      previousValue: number;
      newValue: number;
      profile: FormulaProfile;
      updatedValues: FormulaValueMap;
      note: string;
      assumptions: string[];
      fact: ExtractedFact;
      currency?: string;
    }
  | {
      ok: false;
      message: string;
      requiredInformation?: string[];
      unsupported?: UnsupportedCapability;
    };

function isRateLike(key: string): boolean {
  return /rate|percent|inflation|margin|markup/i.test(key);
}
function isPeriodLike(key: string): boolean {
  return /period|year/i.test(key);
}

export function resolveParameterChange(question: string, sessionEntries: readonly SessionEntry[] | undefined): ParameterChangeResolution {
  const entries = sessionEntries ?? [];
  const entry = latestEntry(entries);
  if (!entry) {
    return {
      ok: false,
      message: "This follow-up needs a prior calculation in the current session, but no prior calculation is available.",
      requiredInformation: ["First calculate the base scenario (for example a future value), then ask the what-if follow-up in the same session."],
    };
  }
  if (!entry.formulaId || !entry.knownValues || typeof entry.resultValue !== "number") {
    return {
      ok: false,
      message: "The most recent session result is not a parameterised formula calculation, so a parameter-change follow-up cannot reuse its known values.",
      requiredInformation: ["Ask the what-if question after a supported formula calculation such as future value, present value, loan payment, or a physical/statistical formula."],
    };
  }
  const profile = findProfileForEntry(entry);
  if (!profile) {
    return {
      ok: false,
      message: `No admitted universal profile is registered for prior formula ${entry.formulaId}.`,
    };
  }
  const record = getKnowledgeFormula(entry.formulaId);
  if (!record) {
    return {
      ok: false,
      message: `The prior formula ${entry.formulaId} is no longer in the admitted formula knowledge registry.`,
    };
  }
  const selected = pickKnownKey(question, entry);
  if (!selected) {
    return {
      ok: false,
      message: "Could not identify which parameter the follow-up changes.",
      requiredInformation: [`Specify the parameter to change and its new value, using one of the prior calculation's known quantities: ${Object.keys(entry.knownValues).join(", ")}.`],
    };
  }
  const { key, label } = selected;
  if (!record.requiredVariables.some((variable) => variable.key === key) || typeof entry.knownValues[key] !== "number") {
    return {
      ok: false,
      message: `The prior calculation does not expose a numeric parameter matching ${label}, so it cannot be safely updated.`,
      requiredInformation: ["Ask for a supported formula calculation before using parameter-change follow-ups."],
    };
  }
  const oldValue = entry.knownValues[key] as number;
  const mentions = extractQuantityMentions(question);
  let newValue: number | null = null;
  let deltaMode = false;
  let direction = 1;
  if (/\bdoubles?\b/i.test(question)) {
    newValue = oldValue * 2;
  } else if (/\bhalves?\b/i.test(question)) {
    newValue = oldValue / 2;
  } else {
    const increaseBy = /\b(?:increases?|rises?|grows?|goes up)\s+by\b/i.test(question);
    const decreaseBy = /\b(?:decreases?|drops?|falls?|goes down)\s+by\b/i.test(question);
    deltaMode = increaseBy || decreaseBy;
    direction = decreaseBy ? -1 : 1;
    let mention = null as (typeof mentions)[number] | null;
    if (isRateLike(key)) {
      mention = mentions.find((candidate) => candidate.kind === "percent") ?? null;
    } else if (isPeriodLike(key)) {
      mention = mentions.find((candidate) => candidate.kind === "duration") ?? null;
    }
    if (!mention) {
      mention = mentions.find((candidate) => candidate.currency) ?? null;
    }
    if (!mention) {
      mention = mentions.find((candidate) => candidate.kind === "percent" && !isRateLike(key)) ?? mentions.find((candidate) => candidate.kind === "number" || candidate.kind === "word-number" || candidate.kind === "unit" || candidate.kind === "duration") ?? null;
    }
    if (!mention) {
      return {
        ok: false,
        message: `No new numeric value was found for ${label}.`,
        requiredInformation: [`State the updated ${label}, for example: What if the ${label} increases to 10%?`],
      };
    }
    const rawValue = isPeriodLike(key) && mention.kind === "duration" ? mentionDurationYears(mention) : mention.value;
    if (rawValue === null || !Number.isFinite(rawValue)) {
      return { ok: false, message: `The updated value for ${label} is not a finite number.` };
    }
    if (deltaMode) {
      if (mention.kind === "percent" && !isRateLike(key)) {
        newValue = direction > 0 ? oldValue * (1 + rawValue / 100) : oldValue * (1 - rawValue / 100);
      } else {
        newValue = oldValue + direction * rawValue;
      }
    } else {
      newValue = rawValue;
    }
  }
  if (newValue === null || !Number.isFinite(newValue)) {
    return { ok: false, message: `The updated value for ${label} is not a finite number.` };
  }
  if (Object.is(newValue, -0)) newValue = 0;
  const updatedValues: FormulaValueMap = { ...entry.knownValues, [key]: newValue };
  const assumptions = [
    `Follow-up reused session calculation #${entry.id} (${entry.formulaId}) and changed ${label} from ${formatNumber(oldValue)} to ${formatNumber(newValue)}. Other known quantities were kept unchanged: ${Object.entries(entry.knownValues)
      .filter(([entryKey]) => entryKey !== key)
      .map(([entryKey, value]) => `${labelForKey(entryKey, entry.formulaId ?? "", entryKey)} = ${Array.isArray(value) ? "list" : formatNumber(value as number)}`)
      .join("; ") || "none"}.`,
    "Follow-up state is session-local only; no conversation history is persisted to a database or external service.",
  ];
  const note = `Reused prior calculation #${entry.id} with ${label} changed from ${formatNumber(oldValue)} to ${formatNumber(newValue)}; all other prior values and assumptions were kept.`;
  const factValueText = isRateLike(key) ? `${formatNumber(newValue)}%` : isPeriodLike(key) ? `${formatNumber(newValue)} years/periods` : entry.currency ? `${entry.currency} ${formatNumber(newValue)}` : formatNumber(newValue);
  const fact = makeFact(label, factValueText, { numericValue: newValue, kind: isRateLike(key) ? "percent" : "number", unit: isRateLike(key) ? "%" : undefined, currency: entry.currency });
  return {
    ok: true,
    key,
    label,
    previousValue: oldValue,
    newValue,
    profile,
    updatedValues,
    note,
    assumptions,
    fact,
    currency: entry.currency,
  };
}

export type TotalInterestResolution =
  | {
      ok: true;
      mode: "formula" | "arithmetic";
      formulaId?: string;
      values?: FormulaValueMap;
      expression?: string;
      label: string;
      currency?: string;
      computedInterest: number;
      priorResult: number;
      note: string;
      assumptions: string[];
      verificationCheck: string;
      fact: ExtractedFact;
    }
  | {
      ok: false;
      message: string;
      requiredInformation?: string[];
      unsupported?: UnsupportedCapability;
    };

export function resolveTotalInterest(question: string, sessionEntries: readonly SessionEntry[] | undefined): TotalInterestResolution {
  const entry = latestEntry(sessionEntries);
  if (!entry) {
    return {
      ok: false,
      message: "This total-interest follow-up needs a prior calculation in the current session, but no prior calculation is available.",
      requiredInformation: ["First calculate an interest/future-value/loan result, then ask for total interest in the same session."],
    };
  }
  if (!entry.formulaId || !entry.knownValues || typeof entry.resultValue !== "number") {
    return {
      ok: false,
      message: "The most recent session result lacks the formula parameters needed to derive total interest.",
      requiredInformation: ["Use a prior formula result for future value, compound amount, simple interest, or loan repayment."],
    };
  }
  const label = /\bpaid\b/i.test(question) ? "Total interest paid" : "Total interest earned";
  const values = entry.knownValues;
  const prior = entry.resultValue;
  if (entry.formulaId === "finance.simple-interest") {
    return {
      ok: true,
      mode: "formula",
      formulaId: entry.formulaId,
      values,
      label,
      currency: entry.currency,
      computedInterest: prior,
      priorResult: prior,
      note: `Reused prior simple-interest calculation #${entry.id}; the admitted simple-interest relation already yields total interest directly.`,
      assumptions: [`Reused session calculation #${entry.id} without changing any known quantities.`, "Follow-up state is session-local only."],
      verificationCheck: "Simple-interest relation is re-executed and independently checked by principal-plus-interest recomposition.",
      fact: makeFact(label, `${formatNumber(prior)}${entry.currency ? ` ${entry.currency}` : ""}`, { numericValue: prior, kind: "currency", currency: entry.currency }),
    };
  }
  if (entry.formulaId === "finance.future-value" || entry.formulaId === "finance.compound-total") {
    const principalKey = entry.formulaId === "finance.future-value" ? "presentValue" : "principal";
    const effectivePrincipal = values[principalKey];
    if (typeof effectivePrincipal !== "number" || !Number.isFinite(effectivePrincipal)) {
      return { ok: false, message: "The prior result does not expose a usable principal, so total interest cannot be derived safely." };
    }
    const interest = prior - effectivePrincipal;
    const expression = `${formatNumber(prior)} - ${formatNumber(effectivePrincipal)}`;
    return {
      ok: true,
      mode: "arithmetic",
      expression,
      label,
      currency: entry.currency,
      computedInterest: interest,
      priorResult: prior,
      note: `Total interest derived from prior session calculation #${entry.id}: accumulated value ${formatNumber(prior)} minus principal ${formatNumber(effectivePrincipal)}.`,
      assumptions: [`Reused session calculation #${entry.id} and its parameters without changing them.`, "Stored value remains unrounded; currency display may be rounded.", "Follow-up state is session-local only."],
      verificationCheck: `Principal + derived interest = ${formatNumber(effectivePrincipal + interest)} versus prior accumulated value ${formatNumber(prior)}; the arithmetic difference is independently evaluated by the separate bounded parser.`,
      fact: makeFact(label, `${formatNumber(interest)}${entry.currency ? ` ${entry.currency}` : ""}`, { numericValue: interest, kind: "currency", currency: entry.currency }),
    };
  }
  if (entry.formulaId === "finance.loan-payment" && typeof values.principal === "number" && typeof values.periods === "number") {
    const totalRepaid = prior * values.periods;
    const interest = totalRepaid - values.principal;
    const expression = `${formatNumber(prior)} * ${formatNumber(values.periods)} - ${formatNumber(values.principal)}`;
    return {
      ok: true,
      mode: "arithmetic",
      expression,
      label,
      currency: entry.currency,
      computedInterest: interest,
      priorResult: prior,
      note: `Total loan interest derived from prior session calculation #${entry.id}: payment ${formatNumber(prior)} × ${formatNumber(values.periods)} payments minus principal ${formatNumber(values.principal)}.`,
      assumptions: [`Reused session loan repayment calculation #${entry.id}.`, "Assumes the same number of scheduled payments with no extra fees or prepayments.", "Follow-up state is session-local only."],
      verificationCheck: `Total repayments = ${formatNumber(totalRepaid)}; principal + derived interest = ${formatNumber(values.principal + interest)} matches total repayments; the arithmetic difference is independently evaluated by the separate bounded parser.`,
      fact: makeFact(label, `${formatNumber(interest)}${entry.currency ? ` ${entry.currency}` : ""}`, { numericValue: interest, kind: "currency", currency: entry.currency }),
    };
  }
  return {
    ok: false,
    message: `Total-interest derivation is not available for the prior session formula ${entry.formulaId}.`,
    requiredInformation: ["Compute a future-value, compound-amount, simple-interest, or loan-repayment result first, or use the formula's own currency context."],
  };
}
