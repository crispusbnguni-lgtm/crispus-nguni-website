import {
  UQS_LIMITS,
  type ExtractedFact,
  type QuantityKind,
  type QuantityMention,
} from "./contracts.ts";
import { NUMBER_WORD_PATTERN, parseNumberWords } from "./normalize.ts";

export class QuantityExtractionLimitError extends Error {
  constructor(message: string) { super(message); this.name = "QuantityExtractionLimitError"; }
}

const CURRENCY_CODES = ["KES", "KShs", "KSh", "USD", "EUR", "GBP", "NGN", "ZAR", "INR", "JPY", "CAD", "AUD"] as const;
const CURRENCY_WORDS: readonly [RegExp, string][] = [
  [/^\s*-?\s*shillings?\b/i, "KES"],
  [/^\s*-?\s*dollars?\b/i, "USD"],
  [/^\s*-?\s*euros?\b/i, "EUR"],
  [/^\s*-?\s*(?:pounds?\s+sterling|sterling)\b/i, "GBP"],
  [/^\s*-?\s*naira\b/i, "NGN"],
  [/^\s*-?\s*rands?\b/i, "ZAR"],
  [/^\s*-?\s*rupees?\b/i, "INR"],
  [/^\s*-?\s*yen\b/i, "JPY"],
];

const CURRENCY_SYMBOL_MAP: Record<string, string> = {
  "$": "USD", "€": "EUR", "£": "GBP", "₦": "NGN", "₹": "INR", "¥": "JPY",
};

const UNIT_PATTERNS: readonly { regex: RegExp; unit: string }[] = [
  { regex: /^\s*-?\s*(?:kilometers?|kilometres?)\s+per\s+(?:hour|hr)\b/i, unit: "km/h" },
  { regex: /^\s*-?\s*(?:km|kilomet(?:er|re)s?)\s*(?:\/|\s+per\s+)\s*(?:h|hr|hour)\b/i, unit: "km/h" },
  { regex: /^\s*-?\s*(?:km\/h|kmh|kph)\b/i, unit: "km/h" },
  { regex: /^\s*-?\s*(?:meters?|metres?)\s+per\s+second\s+squared\b/i, unit: "m/s2" },
  { regex: /^\s*-?\s*(?:m\/s\^?2|m\/s²)\b/i, unit: "m/s2" },
  { regex: /^\s*-?\s*(?:meters?|metres?)\s+per\s+second\b/i, unit: "m/s" },
  { regex: /^\s*-?\s*(?:m\/s|mps)\b/i, unit: "m/s" },
  { regex: /^\s*-?\s*(?:miles?\s+per\s+hour|mph)\b/i, unit: "mph" },
  { regex: /^\s*-?\s*(?:feet\s+per\s+second|ft\/s|fps)\b/i, unit: "ft/s" },
  { regex: /^\s*-?\s*knots?\b/i, unit: "knot" },
  { regex: /^\s*-?\s*(?:kilohertz|kHz)\b/, unit: "kHz" },
  { regex: /^\s*-?\s*(?:megahertz|MHz)\b/, unit: "MHz" },
  { regex: /^\s*-?\s*(?:gigahertz|GHz)\b/, unit: "GHz" },
  { regex: /^\s*-?\s*(?:hertz|Hz)\b/, unit: "Hz" },
  { regex: /^\s*-?\s*(?:kilonewtons?|kN)\b/, unit: "kN" },
  { regex: /^\s*-?\s*(?:newtons?|N)\b/, unit: "N" },
  { regex: /^\s*-?\s*(?:lbf|pounds?-force)\b/i, unit: "lbf" },
  { regex: /^\s*-?\s*(?:kgf)\b/i, unit: "kgf" },
  { regex: /^\s*-?\s*(?:kilopascals?|kPa)\b/, unit: "kPa" },
  { regex: /^\s*-?\s*(?:megapascals?|MPa)\b/, unit: "MPa" },
  { regex: /^\s*-?\s*(?:pascals?|Pa)\b/, unit: "Pa" },
  { regex: /^\s*-?\s*(?:psi)\b/i, unit: "psi" },
  { regex: /^\s*-?\s*(?:atmospheres?|atm)\b/i, unit: "atm" },
  { regex: /^\s*-?\s*(?:bar)\b/i, unit: "bar" },
  { regex: /^\s*-?\s*(?:kilowatt[- ]?hours?|kWh)\b/, unit: "kWh" },
  { regex: /^\s*-?\s*(?:watt[- ]?hours?|Wh)\b/, unit: "Wh" },
  { regex: /^\s*-?\s*(?:kilojoules?|kJ)\b/, unit: "kJ" },
  { regex: /^\s*-?\s*(?:joules?|J)\b/, unit: "J" },
  { regex: /^\s*-?\s*(?:kilocalories?|kcal)\b/i, unit: "kcal" },
  { regex: /^\s*-?\s*(?:calories?|cal)\b/i, unit: "cal" },
  { regex: /^\s*-?\s*(?:BTU)\b/i, unit: "BTU" },
  { regex: /^\s*-?\s*(?:megawatts?|MW)\b/, unit: "MW" },
  { regex: /^\s*-?\s*(?:kilowatts?|kW)\b/, unit: "kW" },
  { regex: /^\s*-?\s*(?:watts?|W)\b/, unit: "W" },
  { regex: /^\s*-?\s*(?:megapascals?)\b/i, unit: "MPa" },
  // Compound dimensions must precede their length-unit prefixes.
  { regex: /^\s*-?\s*(?:cubic\s+meters?|m3|m\^3)\b/i, unit: "m3" },
  { regex: /^\s*-?\s*(?:cubic\s+centimeters?|cm3|cm\^3)\b/i, unit: "cm3" },
  { regex: /^\s*-?\s*(?:square\s+kilometers?|km2|km\^2)\b/i, unit: "km2" },
  { regex: /^\s*-?\s*(?:square\s+meters?|m2|m\^2)\b/i, unit: "m2" },
  { regex: /^\s*-?\s*(?:square\s+centimeters?|cm2|cm\^2)\b/i, unit: "cm2" },
  { regex: /^\s*-?\s*(?:kilometers?|kilometres?|km)\b/i, unit: "km" },
  { regex: /^\s*-?\s*(?:centimeters?|centimetres?|cm)\b/i, unit: "cm" },
  { regex: /^\s*-?\s*(?:millimeters?|millimetres?|mm)\b/i, unit: "mm" },
  { regex: /^\s*-?\s*(?:meters?|metres?|m)\b/i, unit: "m" },
  { regex: /^\s*-?\s*(?:miles?|mi)\b/i, unit: "mi" },
  { regex: /^\s*-?\s*(?:feet|foot|ft)\b/i, unit: "ft" },
  { regex: /^\s*-?\s*(?:yards?|yd)\b/i, unit: "yd" },
  { regex: /^\s*-?\s*(?:kilograms?|kg)\b/i, unit: "kg" },
  { regex: /^\s*-?\s*(?:milligrams?|mg)\b/i, unit: "mg" },
  { regex: /^\s*-?\s*(?:grams?|g)\b/i, unit: "g" },
  { regex: /^\s*-?\s*(?:tonnes?|tons?|t)\b/i, unit: "t" },
  { regex: /^\s*-?\s*(?:pounds|lbs?)\b/i, unit: "lb" },
  { regex: /^\s*-?\s*(?:ounces?|oz)\b/i, unit: "oz" },
  { regex: /^\s*-?\s*(?:milliliters?|millilitres?|mL)\b/, unit: "mL" },
  { regex: /^\s*-?\s*(?:liters?|litres?|L)\b/, unit: "L" },
  { regex: /^\s*-?\s*(?:cubic\s+meters?|m3|m\^3)\b/i, unit: "m3" },
  { regex: /^\s*-?\s*(?:cubic\s+centimeters?|cm3|cm\^3)\b/i, unit: "cm3" },
  { regex: /^\s*-?\s*(?:(?:US\s+)?gallons?|galUS)\b/i, unit: "galUS" },
  { regex: /^\s*-?\s*(?:square\s+kilometers?|km2|km\^2)\b/i, unit: "km2" },
  { regex: /^\s*-?\s*(?:square\s+meters?|m2|m\^2)\b/i, unit: "m2" },
  { regex: /^\s*-?\s*(?:square\s+centimeters?|cm2|cm\^2)\b/i, unit: "cm2" },
  { regex: /^\s*-?\s*(?:square\s+feet|ft2|ft\^2)\b/i, unit: "ft2" },
  { regex: /^\s*-?\s*(?:hectares?|ha)\b/i, unit: "ha" },
  { regex: /^\s*-?\s*(?:acres?)\b/i, unit: "acre" },
  { regex: /^\s*-?\s*°\s*C\b/, unit: "degC" },
  { regex: /^\s*-?\s*°\s*F\b/, unit: "degF" },
  { regex: /^\s*-?\s*(?:degrees?\s+celsius|celsius)\b/i, unit: "degC" },
  { regex: /^\s*-?\s*(?:degrees?\s+fahrenheit|fahrenheit)\b/i, unit: "degF" },
  { regex: /^\s*-?\s*(?:kelvin)\b/i, unit: "K" },
  { regex: /^\s*-?\s*(?:degrees?|deg)\b/i, unit: "degree" },
  { regex: /^\s*-?\s*(?:radians?|rad)\b/i, unit: "rad" },
  { regex: /^\s*-?\s*(?:gradians?|grad)\b/i, unit: "grad" },
  { regex: /^\s*-?\s*(?:years?|yrs?)\b/i, unit: "year" },
  { regex: /^\s*-?\s*(?:months?)\b/i, unit: "month" },
  { regex: /^\s*-?\s*(?:weeks?)\b/i, unit: "week" },
  { regex: /^\s*-?\s*(?:days?)\b/i, unit: "day" },
  { regex: /^\s*-?\s*(?:hours?|hrs?|h)\b/i, unit: "hour" },
  { regex: /^\s*-?\s*(?:minutes?|mins?|min)\b/i, unit: "minute" },
  { regex: /^\s*-?\s*(?:seconds?|secs?|s)\b/i, unit: "second" },
  { regex: /^\s*-?\s*ohms?\b/i, unit: "ohm" },
  { regex: /^\s*-?\s*Ω/, unit: "ohm" },
  { regex: /^\s*-?\s*(?:volts?|V)\b/, unit: "V" },
  { regex: /^\s*-?\s*(?:amperes?|amps?|A)\b/, unit: "A" },
];

const TIME_UNITS = new Set(["year", "month", "week", "day", "hour", "minute", "second"]);
const UNIT_YEARS: Record<string, number> = { year: 1, month: 1 / 12, week: 1 / 52, day: 1 / 365, hour: 1 / 8760, minute: 1 / 525600, second: 1 / 31536000 };

function matchPrecedingCurrency(text: string, start: number): string | undefined {
  const prefix = text.slice(Math.max(0, start - 16), start);
  for (const code of CURRENCY_CODES) {
    const regex = new RegExp(`(?:^|[^A-Za-z])${code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, code === code.toUpperCase() ? undefined : "i");
    if (regex.test(prefix)) return code === "KSh" || code === "KShs" ? "KES" : code;
  }
  const symbolMatch = /([$€£₦₹¥])\s*$/.exec(prefix);
  if (symbolMatch) return CURRENCY_SYMBOL_MAP[symbolMatch[1]];
  if (/(?:^|[^A-Za-z])usd\s*$/i.test(prefix)) return "USD";
  if (/(?:^|[^A-Za-z])eur\s*$/i.test(prefix)) return "EUR";
  if (/(?:^|[^A-Za-z])gbp\s*$/i.test(prefix)) return "GBP";
  return undefined;
}

function matchFollowingCurrency(text: string, end: number): string | undefined {
  const tail = text.slice(end, end + 24);
  for (const [regex, code] of CURRENCY_WORDS) {
    if (regex.test(tail)) return code;
  }
  for (const code of CURRENCY_CODES) {
    if (new RegExp(`^\\s*(?:${code})\\b`, code === code.toUpperCase() ? undefined : "i").test(tail)) {
      return code === "KSh" || code === "KShs" ? "KES" : code;
    }
  }
  return undefined;
}

function matchFollowingUnit(text: string, end: number, currencyMatched: boolean): string | undefined {
  if (currencyMatched) return undefined;
  const tail = text.slice(end, end + 40);
  if (/^\s*(?:%|percent(?:age)?\b|per\s+cent\b)/i.test(tail)) return "%";
  for (const entry of UNIT_PATTERNS) {
    if (entry.regex.test(tail)) return entry.unit;
  }
  return undefined;
}

function parseScaleSuffix(text: string, end: number): { multiplier: number; extraEnd: number } | null {
  const tail = text.slice(end, end + 24);
  const match = /^\s*(thousand|million|billion)\b/i.exec(tail);
  if (!match) return null;
  const word = match[1].toLowerCase();
  const multiplier = word === "thousand" ? 1_000 : word === "million" ? 1_000_000 : 1_000_000_000;
  return { multiplier, extraEnd: end + match[0].length };
}

function parseSignBefore(text: string, start: number): { sign: number; index: number } {
  const before = text.slice(Math.max(0, start - 2), start);
  if (before.endsWith("-")) {
    const prior = start - 2 >= 0 ? text[start - 2] : "";
    if (!/[A-Za-z0-9)]/.test(prior)) return { sign: -1, index: start - 1 };
  }
  return { sign: 1, index: start };
}

export function extractQuantityMentions(text: string): QuantityMention[] {
  const mentions: QuantityMention[] = [];
  const occupied: [number, number][] = [];
  const overlaps = (start: number, end: number) => occupied.some(([left, right]) => start < right && end > left);

  const digitRegex = /10\^[+-]?\d{1,3}|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let match: RegExpExecArray | null;
  while ((match = digitRegex.exec(text)) !== null) {
    const rawStart = match.index;
    const charBefore = rawStart > 0 ? text[rawStart - 1] : "";
    if (/[A-Za-z_^]/.test(charBefore)) continue;
    const powerOfTen = /^10\^([+-]?\d+)$/.exec(match[0]);
    const numeric = powerOfTen ? 10 ** Number(powerOfTen[1]) : Number(match[0].replace(/,/g, ""));
    if (!Number.isFinite(numeric)) continue;
    const { sign, index: signedStart } = parseSignBefore(text, rawStart);
    let value = numeric * sign;
    let tokenEnd = rawStart + match[0].length;
    let tokenText = match[0];
    const scale = parseScaleSuffix(text, tokenEnd);
    if (scale) {
      value *= scale.multiplier;
      tokenEnd = scale.extraEnd;
      tokenText = text.slice(rawStart, tokenEnd);
    }
    if (text[tokenEnd] === "%" || /^percent/i.test(text.slice(tokenEnd, tokenEnd + 8))) {
      mentions.push({ kind: "percent", text: tokenText, value, index: signedStart, end: tokenEnd, unit: "%" });
      occupied.push([rawStart, tokenEnd]);
      continue;
    }
    const currency = matchPrecedingCurrency(text, signedStart) ?? matchFollowingCurrency(text, tokenEnd);
    const unit = matchFollowingUnit(text, tokenEnd, Boolean(currency));
    const kind: QuantityKind = currency ? "currency" : unit && TIME_UNITS.has(unit) ? "duration" : unit ? "unit" : "number";
    mentions.push({ kind, text: tokenText, value, index: signedStart, end: tokenEnd, unit, currency });
    occupied.push([rawStart, tokenEnd]);
  }

  const singleWordRegex = new RegExp(`\\b${NUMBER_WORD_PATTERN}\\b`, "gi");
  const wordTokens: { text: string; start: number; end: number }[] = [];
  while ((match = singleWordRegex.exec(text)) !== null) {
    wordTokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }
  const scaleWords = new Set(["hundred", "thousand", "million", "billion"]);
  const groups: { start: number; end: number }[] = [];
  for (const token of wordTokens) {
    if (overlaps(token.start, token.end)) continue;
    const previous = groups.at(-1);
    const previousWord = previous ? wordTokens.find((candidate) => candidate.end === previous.end && !overlaps(candidate.start, candidate.end))?.text : undefined;
    const gap = previous ? text.slice(previous.end, token.start) : "";
    const continueGroup = previous && (
      /^[\s-]+$/.test(gap)
        ? true
        : /^\s+and\s+$/i.test(gap) && previousWord !== undefined && scaleWords.has(previousWord.toLowerCase())
    );
    if (continueGroup && previous) previous.end = token.end;
    else groups.push({ start: token.start, end: token.end });
  }
  for (const group of groups) {
    if (overlaps(group.start, group.end)) continue;
    const phrase = text.slice(group.start, group.end);
    const value = parseNumberWords(phrase);
    if (value === null) continue;
    const start = group.start;
    const end = group.end;
    const signed = parseSignBefore(text, start);
    const followedByPercent = /^\s*(?:%|percent(?:age)?\b|per\s+cent\b)/i.test(text.slice(end, end + 20));
    if (followedByPercent) {
      mentions.push({ kind: "percent", text: phrase, value: value * signed.sign, index: signed.index, end, unit: "%" });
      occupied.push([start, end]);
      continue;
    }
    const currency = matchPrecedingCurrency(text, signed.index) ?? matchFollowingCurrency(text, end);
    const unit = matchFollowingUnit(text, end, Boolean(currency));
    const kind: QuantityKind = currency ? "currency" : unit && TIME_UNITS.has(unit) ? "duration" : unit ? "unit" : "word-number";
    mentions.push({ kind, text: phrase, value: value * signed.sign, index: signed.index, end, unit, currency });
    occupied.push([start, end]);
  }

  mentions.sort((left, right) => left.index - right.index);
  if (mentions.length > UQS_LIMITS.maxExtractedMentions) {
    throw new QuantityExtractionLimitError(`A question may contain at most ${UQS_LIMITS.maxExtractedMentions} numeric mentions.`);
  }
  return mentions;
}

export function mentionsWithUnit(mentions: readonly QuantityMention[], units: readonly string[]): QuantityMention[] {
  return mentions.filter((mention) => mention.unit !== undefined && units.includes(mention.unit));
}

export function mentionDurationYears(mention: QuantityMention): number | null {
  if (!mention.unit || !(mention.unit in UNIT_YEARS)) return null;
  return mention.value * UNIT_YEARS[mention.unit];
}

function findAliasWindows(lowerText: string, alias: string): { start: number; end: number }[] {
  const normalizedAlias = alias.toLowerCase();
  if (!normalizedAlias) return [];
  const windows: { start: number; end: number }[] = [];
  if (normalizedAlias.includes(" ")) {
    let cursor = 0;
    while (cursor < lowerText.length) {
      const found = lowerText.indexOf(normalizedAlias, cursor);
      if (found < 0) break;
      windows.push({ start: found, end: found + normalizedAlias.length });
      cursor = found + normalizedAlias.length;
    }
    return windows;
  }
  const escaped = normalizedAlias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`, "g");
  const matches = lowerText.matchAll(regex);
  for (const match of matches) {
    const index = match.index ?? 0;
    const adjustedStart = match[0].startsWith(normalizedAlias) ? index : index + match[0].indexOf(normalizedAlias);
    windows.push({ start: adjustedStart, end: adjustedStart + normalizedAlias.length });
  }
  return windows;
}

export function findMentionNearAlias(
  text: string,
  mentions: readonly QuantityMention[],
  aliases: readonly string[],
  options: { window?: number; kinds?: readonly QuantityKind[]; units?: readonly string[]; preferBefore?: boolean } = {},
): QuantityMention | null {
  const lower = text.toLowerCase();
  const window = options.window ?? 56;
  const candidates = mentions.filter((mention) => {
    if (options.kinds && !options.kinds.includes(mention.kind)) return false;
    if (options.units && (!mention.unit || !options.units.includes(mention.unit))) return false;
    return true;
  });
  for (const alias of aliases) {
    for (const windowRange of findAliasWindows(lower, alias)) {
      const after = candidates.find((mention) => mention.index >= windowRange.end && mention.index <= windowRange.end + window);
      if (after && !options.preferBefore) return after;
      const beforeCandidate = mentions
        .filter((mention) => mention.end <= windowRange.start && mention.end >= windowRange.start - Math.min(window, 32))
        .filter((mention) => {
          if (options.kinds && !options.kinds.includes(mention.kind)) return false;
          if (options.units && (!mention.unit || !options.units.includes(mention.unit))) return false;
          return true;
        })
        .at(-1);
      if (beforeCandidate) return beforeCandidate;
      if (after) return after;
    }
  }
  return null;
}

export function findMentionAfterAliases(
  text: string,
  mentions: readonly QuantityMention[],
  aliases: readonly string[],
  options: { window?: number; kinds?: readonly QuantityKind[]; units?: readonly string[] } = {},
): QuantityMention | null {
  const lower = text.toLowerCase();
  const window = options.window ?? 72;
  for (const alias of aliases) {
    for (const windowRange of findAliasWindows(lower, alias)) {
      const mention = mentions.find((candidate) => {
        if (candidate.index < windowRange.end || candidate.index > windowRange.end + window) return false;
        if (options.kinds && !options.kinds.includes(candidate.kind)) return false;
        if (options.units && (!candidate.unit || !options.units.includes(candidate.unit))) return false;
        return true;
      });
      if (mention) return mention;
    }
  }
  return null;
}

export function findDurationAfterAliases(
  text: string,
  mentions: readonly QuantityMention[],
  aliases: readonly string[],
): QuantityMention | null {
  const aliasMatch = findMentionAfterAliases(text, mentions, aliases, { kinds: ["duration"], window: 48 });
  if (aliasMatch) return aliasMatch;
  const duration = mentions.find((mention) => mention.kind === "duration");
  return duration ?? null;
}

export function findPercentAfterAliases(
  text: string,
  mentions: readonly QuantityMention[],
  aliases: readonly string[],
): QuantityMention | null {
  return findMentionAfterAliases(text, mentions, aliases, { kinds: ["percent"], window: 64 })
    ?? findMentionNearAlias(text, mentions, aliases, { kinds: ["percent"], window: 48 });
}

export function findCurrencyAmountAfterAliases(
  text: string,
  mentions: readonly QuantityMention[],
  aliases: readonly string[],
): QuantityMention | null {
  return findMentionAfterAliases(text, mentions, aliases, { kinds: ["currency"], window: 64 })
    ?? findMentionNearAlias(text, mentions, aliases, { kinds: ["currency"], window: 48 })
    ?? findMentionAfterAliases(text, mentions, aliases, { kinds: ["number", "word-number", "unit"], window: 48 });
}

export function findNumberAfterAliases(
  text: string,
  mentions: readonly QuantityMention[],
  aliases: readonly string[],
): QuantityMention | null {
  return findMentionAfterAliases(text, mentions, aliases, { kinds: ["number", "word-number", "unit", "currency"], window: 56 })
    ?? findMentionNearAlias(text, mentions, aliases, { kinds: ["number", "word-number", "unit", "currency"], window: 40 });
}

export function findDatasetList(
  text: string,
  mentions: readonly QuantityMention[],
  markers: readonly string[] = ["of", ":", "for", "data set", "dataset", "values"],
): QuantityMention[] {
  const lower = text.toLowerCase();
  const plain = mentions.filter((mention) => !mention.currency && mention.kind !== "percent" && (!mention.unit || mention.unit === "number"));
  for (const marker of markers) {
    for (const markerWindow of findAliasWindows(lower, marker).reverse()) {
      const seedIndex = plain.findIndex((mention) => mention.index >= markerWindow.end);
      if (seedIndex < 0) continue;
      const seed = plain[seedIndex];
      const gapBefore = text.slice(markerWindow.end, seed.index);
      if (!/^[\s,;:()[\]]*$/i.test(gapBefore)) continue;
      const selected: QuantityMention[] = [seed];
      let cursorEnd = seed.end;
      for (let index = seedIndex + 1; index < plain.length; index++) {
        const candidate = plain[index];
        const gap = text.slice(cursorEnd, candidate.index);
        if (!/^[\s,;&]*(?:and[\s-]+)?[\s()[\]]*$/i.test(gap)) break;
        selected.push(candidate);
        cursorEnd = candidate.end;
      }
      if (selected.length >= 2) return selected.slice(0, UQS_LIMITS.maxDatasetValues);
    }
  }
  return [];
}

export function detectCurrency(text: string, mentions: readonly QuantityMention[]): string | undefined {
  const fromMention = mentions.find((mention) => mention.currency)?.currency;
  if (fromMention) return fromMention;
  const symbol = /[$€£₦₹¥]/.exec(text);
  if (symbol) return CURRENCY_SYMBOL_MAP[symbol[0]];
  const code = /\b(KES|KShs?|USD|EUR|GBP|NGN|ZAR|INR|JPY|CAD|AUD)\b/i.exec(text);
  if (code) {
    const upper = code[1].toUpperCase();
    return upper === "KSH" || upper === "KSHS" ? "KES" : upper;
  }
  const word = /\b(dollars?|euros?|shillings?|naira|rands?|rupees?|yen)\b/i.exec(text);
  if (word) {
    const lower = word[1].toLowerCase();
    if (lower.startsWith("dollar")) return "USD";
    if (lower.startsWith("euro")) return "EUR";
    if (lower.startsWith("shilling")) return "KES";
    if (lower.startsWith("naira")) return "NGN";
    if (lower.startsWith("rand")) return "ZAR";
    if (lower.startsWith("rupee")) return "INR";
    if (lower === "yen") return "JPY";
  }
  return undefined;
}

const KNOWN_FUNCTIONS = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "log", "ln", "logbase", "sqrt", "cbrt", "nroot", "exp", "abs", "dms", "det", "inv", "ans"]);

export function extractVariables(expression: string): string[] {
  const stripped = expression.replace(/\b[A-Za-z]+\s*(?=\()/g, (token) => (KNOWN_FUNCTIONS.has(token.trim().toLowerCase()) ? " " : token));
  const found = new Set<string>();
  for (const token of stripped.match(/[A-Za-z]+/g) ?? []) {
    if (KNOWN_FUNCTIONS.has(token.toLowerCase())) continue;
    const characters = token.split("");
    for (const character of characters) {
      const lower = character.toLowerCase();
      if (lower === "e" || lower === "i" || lower === "π") continue;
      if (/^[abcdtnmuvwxyz]$/.test(lower)) found.add(lower);
    }
  }
  return [...found].sort();
}

export function factsFromMentions(mentions: readonly QuantityMention[]): ExtractedFact[] {
  return mentions.map((mention) => ({
    label: `${mention.kind}${mention.unit ? ` (${mention.unit})` : ""}${mention.currency ? ` (${mention.currency})` : ""}`,
    valueText: mention.text,
    numericValue: mention.value,
    unit: mention.unit,
    currency: mention.currency,
    kind: mention.kind === "word-number" ? "number" : mention.kind === "duration" || mention.kind === "unit" ? "quantity" : mention.kind,
  }));
}
