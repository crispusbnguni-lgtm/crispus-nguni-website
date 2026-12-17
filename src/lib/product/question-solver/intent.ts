import type {
  DecimalRounding,
  IntentMatch,
  PlannedOperation,
  SubjectId,
  UnsupportedCapability,
} from "./contracts.ts";
import { UQS_LIMITS } from "./contracts.ts";
import { normalizeExpressionNotation, normalizeQuestionText, phrasePresent } from "./normalize.ts";
import { extractVariables } from "./quantities.ts";
import { FORMULA_PROFILES, profileMatches, type FormulaProfile } from "./profiles.ts";
import { UNIT_CATALOG } from "../scientific-catalog.ts";
import { decimalLooksSupported } from "./decimal-engine.ts";
import { interpretFiniteAggregate, interpretSequence } from "./sequence-interpretation.ts";
import { interpretEventProbability } from "./probability-interpretation.ts";
import { interpretProfessionalQuestion } from "./professional-interpretation.ts";

export type OperationDraft = PlannedOperation extends infer T ? (T extends PlannedOperation ? Omit<T, "id"> : never) : never;

export type IntentClassification = {
  match: IntentMatch;
  operations: OperationDraft[];
  profiles?: FormulaProfile[];
  assumptions: string[];
  missingInformation?: string[];
  unsupported?: UnsupportedCapability;
  equations?: string[];
  requestedUnknowns?: string[];
  mathematicalDomain?: string;
};

const MATH_FUNCTIONS = new Set([
  "sqrt", "cbrt", "nroot", "sin", "cos", "tan", "asin", "acos", "atan", "log", "ln", "logbase", "exp", "abs",
  "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "dms", "rand", "randint", "npr", "ncr",
]);
const CONSTANT_NAMES = new Set(["pi", "e"]);

function normalizedLower(text: string): string {
  return text.toLowerCase();
}

function unsupportedClarification(
  kind: IntentMatch["kind"],
  intentId: string,
  label: string,
  subject: SubjectId,
  topic: string,
  objective: string,
  methodSummary: string,
  matchedRule: string,
  unsupported: UnsupportedCapability,
  requiredInformation?: readonly string[],
): IntentClassification {
  return {
    match: {
      kind,
      intentId,
      label,
      subject,
      topic,
      objective,
      methodSummary,
      matchedRule,
      unsupported,
      requiredInformation,
    },
    operations: [],
    assumptions: [],
    unsupported,
    missingInformation: requiredInformation ? [...requiredInformation] : undefined,
  };
}

function clarification(
  intentId: string,
  subject: SubjectId,
  topic: string,
  objective: string,
  matchedRule: string,
  requiredInformation: readonly string[],
): IntentClassification {
  return {
    match: {
      kind: "clarification",
      intentId,
      label: "Needs clarification",
      subject,
      topic,
      objective,
      methodSummary: "Ask for the missing information before selecting an engine; no assumption is silently invented for ambiguous conventions.",
      matchedRule,
      requiredInformation,
    },
    operations: [],
    assumptions: [],
    missingInformation: [...requiredInformation],
  };
}

function strippedCandidate(text: string): string {
  // A final ! after a number or closing parenthesis is mathematical factorial.
  let value = normalizeExpressionNotation(text).replace(/[?.]+$/g, "").trim();
  if (!/[\d)]!$/.test(value)) value = value.replace(/!+$/, "").trim();
  for (let index = 0; index < 12; index += 1) {
    const before = value;
    value = value
      .replace(/^(?:please|kindly)\s+/i, "")
      .replace(/^(?:can you|could you|would you)\s+/i, "")
      .replace(/^(?:calculate|evaluate|compute|work out|determine|find|solve)\b\s*/i, "")
      .replace(/^(?:what is|what's|whats)\b\s*/i, "")
      .replace(/^(?:the\s+)?(?:numeric\s+)?(?:value|result)\s+of\s+/i, "")
      .replace(/^(?:the\s+)?expression\s*:?\s*/i, "")
      .replace(/\s+and\s+give\s+(?:the\s+)?(?:result|answer)(?:\s+in\s+(?:lowest|simplest)\s+terms?)?$/i, "")
      .replace(/\s+in\s+(?:lowest|simplest)\s+terms?$/i, "")
      .trim();
    if (value === before) break;
  }
  return value;
}

function identifiersAreMath(candidate: string): boolean {
  const identifiers = candidate.match(/[A-Za-z]+/g) ?? [];
  for (const identifier of identifiers) {
    const lower = identifier.toLowerCase();
    if (MATH_FUNCTIONS.has(lower) || CONSTANT_NAMES.has(lower)) continue;
    if (/^[A-Za-z]$/.test(identifier)) continue;
    return false;
  }
  return true;
}

function isPureMathCandidate(candidate: string, options: { allowEquals?: boolean } = {}): boolean {
  if (!candidate) return false;
  const allowed = options.allowEquals ? /^[0-9A-Za-z+\-*/^().,%!√π\s=]+$/ : /^[0-9A-Za-z+\-*/^().,%!√π\s]+$/;
  if (!allowed.test(candidate)) return false;
  if (!options.allowEquals && candidate.includes("=")) return false;
  if (!identifiersAreMath(candidate)) return false;
  if (!/[0-9A-Za-zπ√(]/.test(candidate)) return false;
  return true;
}

function extractEquationCandidate(text: string): { equation: string; variable?: string } | null {
  let value = normalizeExpressionNotation(text).replace(/[?.!]+$/g, "").trim();
  value = value
    .replace(/^(?:please|kindly)\s+/i, "")
    .replace(/^(?:can you|could you|would you)\s+/i, "")
    .replace(/^(?:solve|find|determine|calculate|evaluate)\b\s*/i, "")
    .replace(/^(?:the\s+)?(?:linear|quadratic)?\s*equation\s*:?\s*/i, "")
    .replace(/^(?:both\s+|all\s+)?(?:the\s+)?(?:real\s+)?(?:roots?|solutions?|zeroes?)\s+of\s+/i, "")
    .replace(/^(?:the\s+)?(?:linear|quadratic)?\s*equation\s*:?\s*/i, "")
    .replace(/^(?:the\s+)?(?:unknown\s+)?(?:variable\s+)?[a-z]\s+(?:in|from)\s+/i, "")
    .replace(/^(?:the\s+)?value\s+of\s+[a-z]\s+(?:in|from)\s+/i, "")
    .replace(/^x\s+(?:if|when|given(?:\s+that)?)\s+/i, "")
    .replace(/^for\s+[a-z]\s*[:,]\s*/i, "")
    .replace(/^(?:if|when|given(?:\s+that)?)\s+/i, "")
    .trim();
  let trailingVariable: string | undefined;
  const trailingMatch = /\s+(?:for|with\s+respect\s+to)\s+([a-z])\s*$/i.exec(value);
  if (trailingMatch) {
    trailingVariable = trailingMatch[1].toLowerCase();
    value = value.slice(0, trailingMatch.index).trim();
  }
  if (!value.includes("=")) return null;
  if ((value.match(/=/g) ?? []).length !== 1) return null;
  if (!isPureMathCandidate(value, { allowEquals: true })) return null;
  const lhs = value.split("=")[0] ?? "";
  const rhs = value.split("=")[1] ?? "";
  if (!lhs.trim() || !rhs.trim()) return null;
  const variableMatch = /\b(?:solve|find|determine)\s+(?:for\s+|the\s+unknown\s+|the\s+value\s+of\s+|unknown\s+)?([a-z])\b/i.exec(text);
  const prefixVariable = variableMatch && /^[abcdtnmuvwxyz]$/i.test(variableMatch[1]) ? variableMatch[1].toLowerCase() : undefined;
  const variable = trailingVariable ?? prefixVariable;
  return { equation: value, variable };
}

function extractSystemEquations(text: string): { equations: string[]; variables?: string[] } | null {
  let value = normalizeExpressionNotation(text).replace(/[?.!]+$/g, "").trim();
  value = value
    .replace(/^(?:please|kindly)\s+/i, "")
    .replace(/^(?:solve|find|determine|calculate)\b\s*/i, "")
    .replace(/^(?:the\s+)?(?:system(?:\s+of)?\s*(?:linear\s+)?equations?|simultaneous\s+(?:linear\s+)?equations?)\s*[:\-]?\s*/i, "")
    .replace(/^(?:the\s+)?(?:system|simultaneous)\b\s*[:\-]?\s*/i, "")
    .trim();
  const parts = value
    .split(/\s*;\s*|\n+|\s+and\s+(?=[^=]*=)|\s*,\s*(?=[^=,]*=)/i)
    .map((part) => part.replace(/^and\s+/i, "").replace(/[?.!]+$/g, "").trim())
    .filter((part) => part.length > 0);
  if (parts.length < 2) return null;
  if (!parts.every((part) => (part.match(/=/g) ?? []).length === 1 && isPureMathCandidate(part, { allowEquals: true }))) return null;
  const variables = [...new Set(parts.flatMap((part) => extractVariables(part)))];
  return { equations: parts, variables: variables.length ? variables : undefined };
}

function bracketBlocks(text: string, open: string, close: string): string[] {
  const blocks: string[] = [];
  let depth = 0;
  let start = -1;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === open) {
      if (depth === 0) start = index;
      depth += 1;
      if (depth > 8) return blocks;
    } else if (character === close) {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          blocks.push(text.slice(start, index + 1));
          start = -1;
        }
      }
    }
  }
  return blocks;
}

function scalarFromText(text: string): string | undefined {
  const match = /(?:scalar|multipl(?:y|ied)\s+by|times)\s*(?:of|=|is|by)?\s*(-?\d+(?:\.\d+)?(?:\/\d+)?)/i.exec(text);
  return match?.[1];
}

function extractMatrixClassification(text: string, lower: string): IntentClassification | null {
  const hasMatrixWord = phrasePresent(lower, "matrix") || phrasePresent(lower, "matrices");
  const determinantWord = phrasePresent(lower, "determinant") || /\bdet\b/i.test(text);
  const inverseWord = phrasePresent(lower, "inverse");
  const transposeWord = phrasePresent(lower, "transpose") || phrasePresent(lower, "transposition");
  const traceWord = phrasePresent(lower, "trace");
  const addWord = phrasePresent(lower, "add") || phrasePresent(lower, "sum");
  const subtractWord = phrasePresent(lower, "subtract") || phrasePresent(lower, "difference");
  const multiplyWord = phrasePresent(lower, "multiply") || phrasePresent(lower, "product") || phrasePresent(lower, "multiplication");
  const scalarWord = phrasePresent(lower, "scalar");
  const implicitMatrixPair = bracketBlocks(text, "[", "]").filter((block) => /\d/.test(block)).length >= 2 && multiplyWord;
  if (!hasMatrixWord && !determinantWord && !inverseWord && !transposeWord && !traceWord && !implicitMatrixPair) return null;
  // "inverse" alone may be an algebra equation request; require a bracket or matrix vocabulary.
  const blocks = bracketBlocks(text, "[", "]").filter((block) => /\d/.test(block));
  if (!blocks.length) {
    if (!hasMatrixWord && !determinantWord) return null;
    return clarification(
      "uqs.intent.matrix-missing-input",
      "mathematics",
      "Matrix arithmetic",
      "Parse a matrix operation",
      "matrix keyword without bracket blocks",
      ["Provide matrix input using bracket rows such as [1, 2; 3, 4] or [[1, 2], [3, 4]]."],
    );
  }
  let operation: "add" | "subtract" | "multiply" | "scalar" | "transpose" | "trace" | "determinant" | "inverse" | null = null;
  if (determinantWord) operation = "determinant";
  else if (inverseWord && (hasMatrixWord || blocks.length >= 1)) operation = "inverse";
  else if (transposeWord) operation = "transpose";
  else if (traceWord) operation = "trace";
  else if (scalarWord) operation = "scalar";
  else if (addWord && blocks.length >= 2) operation = "add";
  else if (subtractWord && blocks.length >= 2) operation = "subtract";
  else if (multiplyWord && blocks.length >= 2) operation = "multiply";
  else if (multiplyWord && blocks.length === 1 && scalarFromText(text)) operation = "scalar";
  if (!operation) {
    return clarification(
      "uqs.intent.matrix-missing-operation",
      "mathematics",
      "Matrix arithmetic",
      "Determine the matrix operation",
      "matrix blocks without a recognized operation",
      ["State the matrix operation explicitly: add, subtract, multiply, scalar multiply, transpose, trace, determinant or inverse."],
    );
  }
  if ((operation === "add" || operation === "subtract" || operation === "multiply") && blocks.length < 2) {
    return clarification(
      "uqs.intent.matrix-missing-second",
      "mathematics",
      "Matrix arithmetic",
      "Determine the matrix operation",
      `matrix ${operation} with fewer than two matrices`,
      ["Provide two matrices using bracket notation such as [1, 2; 3, 4] and [5, 6; 7, 8]."],
    );
  }
  if (operation === "scalar") {
    const scalar = scalarFromText(text);
    if (!scalar) {
      return clarification(
        "uqs.intent.matrix-missing-scalar",
        "mathematics",
        "Matrix scalar multiplication",
        "Determine the scalar multiplier",
        "scalar matrix operation without scalar value",
        ["Provide the scalar multiplier, for example: Multiply matrix [1, 2; 3, 4] by 2."],
      );
    }
    return {
      match: {
        kind: "matrix",
        intentId: "uqs.intent.matrix-scalar",
        label: "Matrix scalar multiplication",
        subject: "mathematics",
        topic: "Matrix arithmetic",
        objective: "Multiply the exact rational matrix by a scalar",
        methodSummary: "Route the validated matrix and scalar to the exact-rational linear algebra engine.",
        matchedRule: "matrix keyword + scalar multiplier",
      },
      operations: [{ kind: "matrix", operation: "scalar", left: blocks[0], scalar }],
      assumptions: [],
      mathematicalDomain: "exact matrix algebra (rational entries, dimension ≤ 6×6)",
    };
  }
  const needsSecond = operation === "add" || operation === "subtract" || operation === "multiply";
  return {
    match: {
      kind: "matrix",
      intentId: `uqs.intent.matrix-${operation}`,
      label: `Matrix ${operation}`,
      subject: "mathematics",
      topic: "Matrix arithmetic",
      objective: `Compute matrix ${operation} exactly`,
      methodSummary: "Route the validated matrix operation to the exact-rational linear algebra engine.",
      matchedRule: `matrix keyword + ${operation}`,
    },
    operations: [
      {
        kind: "matrix",
        operation,
        left: blocks[0],
        ...(needsSecond ? { right: blocks[1] } : {}),
      },
    ],
    assumptions: [],
    mathematicalDomain: "exact matrix algebra (rational entries, dimension ≤ 6×6)",
  };
}

function isNumericVectorBlock(block: string): boolean {
  const inner = block.slice(1, -1).trim();
  if (!inner) return false;
  const tokens = inner.split(/\s*,\s*|\s+/).filter(Boolean);
  if (tokens.length < 2) return false;
  return tokens.every((token) => /^-?\d+(?:\.\d+)?(?:\/\d+)?$/.test(token));
}

function vectorBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (const [open, close] of [["[", "]"], ["(", ")"], ["<", ">"]] as const) {
    for (const block of bracketBlocks(text, open, close)) {
      if (isNumericVectorBlock(block)) blocks.push(block);
    }
  }
  const unique: string[] = [];
  for (const block of blocks) {
    if (!unique.some((existing) => existing === block || existing.includes(block))) unique.push(block);
  }
  return unique.slice(0, 4);
}

function extractVectorClassification(text: string, lower: string): IntentClassification | null {
  const dotWord = phrasePresent(lower, "dot") || phrasePresent(lower, "dot product") || phrasePresent(lower, "scalar product");
  const crossWord = phrasePresent(lower, "cross") || phrasePresent(lower, "cross product") || phrasePresent(lower, "vector product");
  const normWord = phrasePresent(lower, "norm") || phrasePresent(lower, "magnitude") || phrasePresent(lower, "length of vector") || phrasePresent(lower, "vector length");
  const addWord = phrasePresent(lower, "add vectors") || phrasePresent(lower, "vector sum") || phrasePresent(lower, "add the vectors");
  const subtractWord = phrasePresent(lower, "subtract vectors") || phrasePresent(lower, "vector difference") || phrasePresent(lower, "subtract the vectors");
  const multiplyWord = phrasePresent(lower, "multiply") || phrasePresent(lower, "scalar");
  const hasVectorWord = phrasePresent(lower, "vector") || phrasePresent(lower, "vectors");
  if (!hasVectorWord && !dotWord && !crossWord && !normWord) return null;
  if (!hasVectorWord && !dotWord && !crossWord && !normWord) return null;
  const blocks = vectorBlocks(text);
  if (!blocks.length) {
    if (hasVectorWord || normWord) {
      return clarification(
        "uqs.intent.vector-missing-input",
        "mathematics",
        "Vector arithmetic",
        "Parse a vector operation",
        "vector keyword without numeric vector blocks",
        ["Provide vectors such as (1, 2, 3) or <1, 2, 3>."],
      );
    }
    return null;
  }
  let operation: "add" | "subtract" | "dot" | "cross" | "scalar" | "norm" | null = null;
  if (dotWord) operation = "dot";
  else if (crossWord) operation = "cross";
  else if (normWord) operation = "norm";
  else if (addWord) operation = "add";
  else if (subtractWord) operation = "subtract";
  else if (multiplyWord && blocks.length === 1 && scalarFromText(text)) operation = "scalar";
  if (!operation) {
    return clarification(
      "uqs.intent.vector-missing-operation",
      "mathematics",
      "Vector arithmetic",
      "Determine the vector operation",
      "vector blocks without a recognized operation",
      ["State the vector operation: add, subtract, dot product, cross product, scalar multiplication, or norm."],
    );
  }
  if ((operation === "add" || operation === "subtract" || operation === "dot" || operation === "cross") && blocks.length < 2) {
    return clarification(
      "uqs.intent.vector-missing-second",
      "mathematics",
      "Vector arithmetic",
      "Determine the vector operation",
      `vector ${operation} with fewer than two vectors`,
      ["Provide two vectors such as (1, 2, 3) and (4, 5, 6)."],
    );
  }
  if (operation === "scalar") {
    const scalar = scalarFromText(text);
    if (!scalar) {
      return clarification(
        "uqs.intent.vector-missing-scalar",
        "mathematics",
        "Vector scalar multiplication",
        "Determine the scalar multiplier",
        "scalar vector operation without scalar value",
        ["Provide the scalar multiplier, for example: Multiply vector (1, 2, 3) by 2."],
      );
    }
    return {
      match: {
        kind: "vector",
        intentId: "uqs.intent.vector-scalar",
        label: "Vector scalar multiplication",
        subject: "mathematics",
        topic: "Vector arithmetic",
        objective: "Scale the exact rational vector",
        methodSummary: "Route the validated vector and scalar to the exact-rational linear algebra engine.",
        matchedRule: "vector keyword + scalar multiplier",
      },
      operations: [{ kind: "vector", operation: "scalar", left: blocks[0], scalar }],
      assumptions: [],
      mathematicalDomain: "exact vector algebra (rational components, length ≤ 8)",
    };
  }
  const needsSecond = operation === "add" || operation === "subtract" || operation === "dot" || operation === "cross";
  return {
    match: {
      kind: "vector",
      intentId: `uqs.intent.vector-${operation}`,
      label: `Vector ${operation}`,
      subject: "mathematics",
      topic: "Vector arithmetic",
      objective: `Compute vector ${operation} exactly`,
      methodSummary: "Route the validated vector operation to the exact-rational linear algebra engine.",
      matchedRule: `vector keyword + ${operation}`,
    },
    operations: [
      {
        kind: "vector",
        operation,
        left: blocks[0],
        ...(needsSecond ? { right: blocks[1] } : {}),
      },
    ],
    assumptions: [],
    mathematicalDomain: "exact vector algebra (rational components, length ≤ 8)",
  };
}

function extractComplexClassification(text: string, lower: string): IntentClassification | null {
  const keyword = phrasePresent(lower, "complex") || phrasePresent(lower, "imaginary");
  const imaginaryPattern = /(?:\d|\))\s*\*?\s*i(?![a-z])|(?:\bi\b\s*[\^*/+-])/i.test(text);
  if (!keyword && !imaginaryPattern) return null;
  let candidate = strippedCandidate(text);
  candidate = candidate
    .replace(/^(?:complex\s+(?:arithmetic|numbers?|expression)?|imaginary\s+(?:numbers?|expression)?)\s*[:,-]?\s*/i, "")
    .replace(/^(?:the\s+)?(?:value\s+of\s+)?/i, "")
    .trim();
  if (!isPureMathCandidate(candidate) || !candidate) {
    return clarification(
      "uqs.intent.complex-missing-expression",
      "mathematics",
      "Complex arithmetic",
      "Parse a complex arithmetic expression",
      "complex keyword without a recognized arithmetic expression",
      ["Provide a complex expression such as (3 + 4i) * (1 - 2i)."],
    );
  }
  return {
    match: {
      kind: "complex",
      intentId: "uqs.intent.complex-expression",
      label: "Complex arithmetic",
      subject: "mathematics",
      topic: "Complex numbers",
      objective: "Evaluate the complex arithmetic expression exactly where possible",
      methodSummary: "Route the normalized expression to the exact-rational complex arithmetic engine.",
      matchedRule: keyword ? "complex keyword" : "imaginary unit in arithmetic expression",
    },
    operations: [{ kind: "complex", expression: candidate }],
    assumptions: [],
    mathematicalDomain: "complex arithmetic in rectangular and polar form",
  };
}

const UNIT_ALIAS_LOOKUP = (() => {
  const lookup = new Map<string, string>();
  const add = (alias: string, id: string) => {
    const key = alias.trim().toLowerCase();
    if (key && !lookup.has(key)) lookup.set(key, id);
  };
  for (const unit of UNIT_CATALOG) {
    add(unit.id, unit.id);
    add(unit.symbol, unit.id);
    add(unit.label, unit.id);
    add(`${unit.label}s`, unit.id);
    if (!unit.symbol.includes(" ")) add(`${unit.symbol}s`, unit.id);
  }
  const extra: Record<string, string> = {
    celsius: "degC", centigrade: "degC", "°c": "degC", degc: "degC",
    fahrenheit: "degF", "°f": "degF", degf: "degF",
    kelvin: "K", metre: "m", meter: "m", metres: "m", meters: "m", centimetre: "cm", centimeter: "cm", centimetres: "cm", centimeters: "cm",
    millimetre: "mm", millimeter: "mm", millimetres: "mm", millimeters: "mm", kilometre: "km", kilometer: "km", kilometres: "km", kilometers: "km",
    inch: "in", inches: "in", foot: "ft", feet: "ft", yard: "yd", yards: "yd", mile: "mi", miles: "mi", gram: "g", grams: "g",
    kilogram: "kg", kilograms: "kg", pound: "lb", pounds: "lb", ounce: "oz", ounces: "oz", litre: "L", liter: "L", litres: "L", liters: "L",
    "cubic meter": "m3", "cubic metre": "m3", "cubic meters": "m3", "cubic metres": "m3", "square meter": "m2", "square metre": "m2",
    "square meters": "m2", "square metres": "m2", "square kilometer": "km2", "square kilometre": "km2", "square kilometers": "km2", "square kilometres": "km2",
    "kilometers per hour": "kmh", "kilometres per hour": "kmh", "metres per second": "mps", "meters per second": "mps",
    "miles per hour": "mph", "feet per second": "fps", "kilowatt-hour": "kWh", "kilowatt hour": "kWh", "kilowatt hours": "kWh",
    "watt-hour": "Wh", "watt hour": "Wh", "watt hours": "Wh", "electron volt": "eV", "electron volts": "eV", "electronvolt": "eV",
    "newton": "N", "newtons": "N", "kilonewton": "kN", "kilonewtons": "kN", "joule": "J", "joules": "J", "kilojoule": "kJ", "kilojoules": "kJ",
    "pascal": "Pa", "pascals": "Pa", "kilopascal": "kPa", "kilopascals": "kPa", "standard atmosphere": "atm", "atmospheres": "atm",
    "millimeters of mercury": "mmHg", "millimetres of mercury": "mmHg", "pound per square inch": "psi", "pounds per square inch": "psi",
    "degree": "deg", "degrees": "deg", "degree celsius": "degC", "degrees celsius": "degC", "degree fahrenheit": "degF", "degrees fahrenheit": "degF",
    "second": "s", "seconds": "s", "minute": "min", "minutes": "min", "hour": "h", "hours": "h", "day": "day", "days": "day", "week": "week", "weeks": "week",
  };
  for (const [alias, id] of Object.entries(extra)) add(alias, id);
  return lookup;
})();

function resolveUnitAlias(raw: string): string | null {
  const key = raw.trim().toLowerCase().replace(/^degrees?\s+/, (match) => (/celsius|fahrenheit/i.test(raw) ? "" : match)).replace(/\s+/g, " ");
  const direct = UNIT_ALIAS_LOOKUP.get(key);
  if (direct) return direct;
  const withoutDegreeWord = raw.trim().toLowerCase().replace(/^degrees?\s+/, "").replace(/^deg\s+/, "");
  return UNIT_ALIAS_LOOKUP.get(withoutDegreeWord) ?? null;
}

function extractConversionClassification(text: string, lower: string): IntentClassification | null {
  const command = /\bconvert\b|\b(?:unit\s+)?conversion\b/i.test(lower);
  if (!command) return null;
  const match = /\bconvert\s+(-?[\d,]+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*([A-Za-z°µμ][A-Za-z0-9°µμ/^²³·\s-]*?)\s+(?:to|into)\s+([A-Za-z°µμ][A-Za-z0-9°µμ/^²³·\s-]*?)\s*[?.!]?\s*$/i.exec(text.trim());
  if (!match) {
    if (phrasePresent(lower, "unit conversion") || phrasePresent(lower, "unit converter")) {
      return clarification(
        "uqs.intent.conversion-missing-input",
        "mathematics",
        "Unit conversion",
        "Parse a unit conversion",
        "conversion keyword without value/from/to parse",
        ["Use the form: Convert <value> <from-unit> to <to-unit>, for example Convert 5 km to m."],
      );
    }
    return null;
  }
  const valueText = match[1].replace(/,/g, "");
  const fromRaw = match[2].trim();
  const toRaw = match[3].trim();
  const from = resolveUnitAlias(fromRaw);
  const to = resolveUnitAlias(toRaw);
  if (!from || !to) {
    const unknown = !from ? fromRaw : toRaw;
    return unsupportedClarification(
      "unsupported-domain",
      "uqs.intent.conversion-unknown-unit",
      "Unknown conversion unit",
      "mathematics",
      "Unit conversion",
      "Convert between admitted units",
      "Reject unknown units without guessing.",
      "conversion keyword with unrecognized unit",
      {
        capability: `unit conversion using "${unknown}"`,
        code: "unknown-unit",
        message: `The unit "${unknown}" is not in the admitted unit catalogue. Supported unit categories include length, mass, temperature, volume, speed, pressure, energy, angle, time, area and force.`,
      },
    );
  }
  return {
    match: {
      kind: "conversion",
      intentId: "uqs.intent.unit-conversion",
      label: "Unit conversion",
      subject: "mathematics",
      topic: "Unit conversion",
      objective: `Convert ${valueText} ${from} to ${to}`,
      methodSummary: "Route the parsed value and unit identifiers to the admitted conversion engine, which verifies by inverse conversion.",
      matchedRule: "convert <value> <unit> to <unit>",
    },
    operations: [{ kind: "conversion", value: valueText, from, to }],
    assumptions: [],
    mathematicalDomain: "unit conversion within a compatible physical dimension",
  };
}

function extractSubstitutionClassification(text: string): IntentClassification | null {
  const substituteMatch = /\bsubstitute\s+(.+?)\s+into\s+(.+)$/i.exec(text.trim().replace(/[?.!]+$/g, ""));
  const evaluateWhen = /\b(?:evaluate|calculate|compute)\s+(.+?)\s+(?:when|where|given(?:\s+that)?)\s+(.+)$/i.exec(text.trim().replace(/[?.!]+$/g, ""));
  const ifEvaluate = /\bif\s+(.+?),\s*(?:evaluate|calculate|compute)\s+(.+)$/i.exec(text.trim().replace(/[?.!]+$/g, ""));
  let assignmentsText: string | undefined;
  let expressionText: string | undefined;
  if (substituteMatch) {
    assignmentsText = substituteMatch[1];
    expressionText = substituteMatch[2];
  } else if (evaluateWhen) {
    expressionText = evaluateWhen[1];
    assignmentsText = evaluateWhen[2];
  } else if (ifEvaluate) {
    assignmentsText = ifEvaluate[1];
    expressionText = ifEvaluate[2];
  }
  if (!assignmentsText || !expressionText) return null;
  const expression = normalizeExpressionNotation(expressionText).replace(/[?.!]+$/g, "").trim();
  if (!isPureMathCandidate(expression)) return null;
  const assignments: Record<string, string | number> = {};
  for (const piece of assignmentsText.split(/\s*,\s*|\s+and\s+/i)) {
    const assignment = /^\s*([A-Za-z])\s*=\s*(-?\d+(?:\.\d+)?(?:\/\d+)?|[A-Za-z])\s*$/.exec(piece);
    if (!assignment) return null;
    assignments[assignment[1]] = /^-?\d/.test(assignment[2]) ? Number(assignment[2]) : assignment[2];
  }
  if (!Object.keys(assignments).length) return null;
  return {
    match: {
      kind: "substitute",
      intentId: "uqs.intent.variable-substitution",
      label: "Variable substitution",
      subject: "mathematics",
      topic: "Algebraic substitution",
      objective: `Evaluate ${expression} with the supplied variable assignments`,
      methodSummary: "Route the expression and assignments to the admitted substitution engine, which checks by numeric re-substitution.",
      matchedRule: "substitute/evaluate-when variable assignments",
    },
    operations: [{ kind: "substitute", expression, assignments }],
    assumptions: [],
    equations: [`${Object.entries(assignments).map(([key, value]) => `${key} = ${value}`).join(", ")}`],
    mathematicalDomain: "real-valued expression substitution",
  };
}

type SymbolicDraft = Extract<OperationDraft, { kind: "symbolic" }>;

const SYMBOLIC_FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "asin", "acos", "atan", "sinh", "cosh", "tanh",
  "asinh", "acosh", "atanh", "log", "ln", "lg", "exp", "sqrt", "cbrt", "abs", "floor", "ceil", "round",
  "floor", "max", "min", "pi", "e",
]);

function stripTrailingPunctuation(value: string): string {
  return value.replace(/[?.!;]+$/g, "").trim();
}

function sanitizeSymbolicExpression(raw: string): string {
  return normalizeExpressionNotation(stripTrailingPunctuation(raw))
    .replace(/π/g, "pi")
    .replace(/√\s*\(/g, "sqrt(")
    .replace(/√\s*([0-9A-Za-z]+)/g, "sqrt($1)")
    .replace(/\*\*/g, "^")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeSymbolicExpression(expression: string): boolean {
  const value = expression.trim();
  if (!value || value.length > UQS_LIMITS.maxSymbolicCharacters) return false;
  if (!/^[0-9A-Za-z+\-*/^().,\s_=<>!|[\]]+$/.test(value)) return false;
  if (!/[0-9A-Za-z]/.test(value)) return false;
  for (const identifier of value.match(/[A-Za-z]+/g) ?? []) {
    if (identifier.length === 1) continue;
    if (SYMBOLIC_FUNCTIONS.has(identifier.toLowerCase())) continue;
    return false;
  }
  return true;
}

function inferSymbolicVariable(expression: string, preferred?: string): string | undefined {
  if (preferred && /^[A-Za-z]$/.test(preferred)) return preferred.toLowerCase();
  const stripped = expression.replace(/\b(?:sin|cos|tan|cot|sec|csc|asin|acos|atan|sinh|cosh|tanh|log|ln|lg|exp|sqrt|cbrt|abs|pi)\b/gi, " ");
  const letters = stripped.match(/[A-Za-z]/g) ?? [];
  return letters.find((letter) => {
    const lower = letter.toLowerCase();
    return lower !== "e" && lower !== "i";
  })?.toLowerCase();
}

function extractTrailingVariable(text: string): { expression: string; variable?: string } {
  const match = /\s+(?:with\s+respect\s+to|w\.?\s*r\.?\s*t\.?|in\s+terms\s+of)\s+([A-Za-z])\s*$/i.exec(text);
  if (!match) return { expression: text.trim() };
  return { expression: text.slice(0, match.index).trim(), variable: match[1].toLowerCase() };
}

function stripIntegralDifferential(text: string): { expression: string; variable?: string } {
  let inferred: string | undefined;
  const expression = text.replace(/\s*d([A-Za-z])\s*$/i, (_match, variable: string) => {
    inferred = variable.toLowerCase();
    return "";
  }).trim();
  return { expression, variable: inferred };
}

function symbolicClassification(
  operation: SymbolicDraft,
  intentId: string,
  label: string,
  topic: string,
  objective: string,
  matchedRule: string,
  assumptions: string[] = [],
): IntentClassification {
  return {
    match: {
      kind: "symbolic",
      intentId,
      label,
      subject: "mathematics",
      topic,
      objective,
      methodSummary: "Route the parsed request to the bounded CortexJS Compute Engine adapter, then independently verify the returned symbolic result using the separate admitted numeric evaluator.",
      matchedRule,
    },
    operations: [operation],
    assumptions,
    requestedUnknowns: [operation.outputLabel ?? objective],
    mathematicalDomain: topic,
  };
}

const UNSUPPORTED_SYMBOLIC_PATTERNS: ReadonlyArray<{ intentId: string; capability: string; label: string; pattern: RegExp }> = [
  { intentId: "uqs.intent.symbolic-higher-order-derivative", capability: "higher-order symbolic differentiation", label: "Higher-order differentiation", pattern: /\b(?:second|third|fourth|nth|higher[- ]order)\s+derivative\b|\bd\s*\^\s*[2-9]\s*\/\s*dx/i },
  { intentId: "uqs.intent.symbolic-transform", capability: "Laplace, Fourier, or Z transforms", label: "Integral transforms", pattern: /\b(?:laplace|fourier|z[- ])\s*transform\b/i },
  { intentId: "uqs.intent.symbolic-differential-equation", capability: "differential equation solving", label: "Differential equations", pattern: /\b(?:differential\s+equation|ordinary\s+differential|partial\s+differential|\bode\b|\bpde\b)\b/i },
  { intentId: "uqs.intent.symbolic-series", capability: "Taylor/Maclaurin series or partial-fraction decomposition", label: "Series and partial fractions", pattern: /\b(?:taylor\s+series|maclaurin\s+series|series\s+expansion|partial\s+fractions?)\b/i },
  { intentId: "uqs.intent.symbolic-multivariable-integral", capability: "multivariable or improper integration", label: "Multivariable or improper integration", pattern: /\b(?:double\s+integral|triple\s+integral|multiple\s+integral|improper\s+integral|multivariable\s+integral)\b/i },
];

function extractUnsupportedSymbolic(text: string): IntentClassification | null {
  for (const rule of UNSUPPORTED_SYMBOLIC_PATTERNS) {
    if (!rule.pattern.test(text)) continue;
    const unsupported: UnsupportedCapability = {
      capability: rule.capability,
      code: "unsupported-engine-capability",
      message: `${rule.label} is recognized, but the bounded CortexJS adapter does not implement this capability. No symbolic working or answer is fabricated.`,
    };
    return unsupportedClarification(
      "symbolic-unsupported",
      rule.intentId,
      rule.label,
      "mathematics",
      "Symbolic mathematics",
      rule.label,
      "Recognize the symbolic request and report an honest capability boundary for operations outside the bounded adapter.",
      `unsupported symbolic capability pattern: ${rule.pattern.source}`,
      unsupported,
    );
  }
  return null;
}

function symbolicClarification(intentId: string, label: string, missing: string): IntentClassification {
  return clarification(
    intentId,
    "mathematics",
    label,
    label,
    "symbolic request omitted a usable expression or parameters",
    [missing],
  );
}

function classifySymbolicRequest(text: string, forced = false): IntentClassification | null {
  const raw = stripTrailingPunctuation(text);
  const unsupported = extractUnsupportedSymbolic(raw);
  if (unsupported) return unsupported;

  const limitMatch = /\b(?:find|compute|calculate|evaluate|determine)?\s*(?:the\s+)?limit\s+(?:of\s+)?(.+?)\s+as\s+([A-Za-z])\s*(?:->|→|approaches|tends\s+to|goes\s+to)\s*(.+)$/i.exec(raw);
  if (limitMatch) {
    const expression = sanitizeSymbolicExpression(limitMatch[1]);
    const variable = limitMatch[2].toLowerCase();
    let pointRaw = limitMatch[3].trim();
    let direction: "left" | "right" | "both" = "both";
    const directionMatch = /\s+from\s+the\s+(left|right)\b/i.exec(pointRaw);
    if (directionMatch) {
      direction = directionMatch[1].toLowerCase() as "left" | "right";
      pointRaw = pointRaw.replace(directionMatch[0], "").trim();
    }
    const point = /^(?:infinity|inf|∞)$/i.test(pointRaw) ? "infinity" : sanitizeSymbolicExpression(pointRaw);
    if (looksLikeSymbolicExpression(expression) && point) {
      return symbolicClassification(
        { kind: "symbolic", operation: "limit", expression, variable, point, direction },
        "uqs.intent.symbolic-limit",
        "Limits",
        "Limits and continuity",
        `Find the limit of ${expression} as ${variable} approaches ${point}`,
        "limit <expression> as <variable> approaches <point>",
      );
    }
    return symbolicClarification("uqs.intent.symbolic-limit-parse", "Limits", "Provide a limit in the form: limit of <expression> as x approaches <value>.");
  }

  const partialDirect = /\bpartial\s+derivative\s+of\s+(.+?)(?:\s+with\s+respect\s+to|\s+w\.?\s*r\.?\s*t\.?|\s+in)\s+([A-Za-z])\b/i.exec(raw);
  const partialAlternative = /\bpartial\s+derivative\s+(?:with\s+respect\s+to|\s+w\.?\s*r\.?\s*t\.?)\s+([A-Za-z])\s+(?:of\s+)?(.+)$/i.exec(raw);
  if (partialDirect || partialAlternative) {
    const expression = sanitizeSymbolicExpression(partialDirect ? partialDirect[1] : partialAlternative![2]);
    const variable = (partialDirect ? partialDirect[2] : partialAlternative![1]).toLowerCase();
    if (!looksLikeSymbolicExpression(expression)) {
      return symbolicClarification("uqs.intent.symbolic-partial-derivative-parse", "Partial differentiation", "Provide a partial derivative as: partial derivative of <expression> with respect to <variable>.");
    }
    return symbolicClassification(
      { kind: "symbolic", operation: "partial-derivative", expression, variable },
      "uqs.intent.symbolic-partial-derivative",
      "Partial differentiation",
      "Multivariable calculus",
      `Find the partial derivative of ${expression} with respect to ${variable}`,
      "partial derivative of <expression> with respect to <variable>",
    );
  }

  const derivativeTail =
    /\b(?:find|compute|calculate|determine|obtain)?\s*(?:the\s+)?(?:first\s+)?derivative\s+of\s+(.+)$/i.exec(raw)
    ?? /\b(?:differentiate|derive)\s+(.+)$/i.exec(raw);
  const derivativeOperator = /\bd\s*\/\s*d([A-Za-z])\s*(?:of\s+)?(.+)$/i.exec(raw);
  if (derivativeTail || derivativeOperator) {
    const tail = derivativeTail ? derivativeTail[1] : derivativeOperator![2];
    const explicitOperatorVariable = derivativeOperator ? derivativeOperator[1].toLowerCase() : undefined;
    const split = extractTrailingVariable(tail);
    const expression = sanitizeSymbolicExpression(split.expression.replace(/^(?:[a-z]\s*\(\s*[a-z]\s*\)|[yz])\s*=\s*/i, ""));
    const variable = explicitOperatorVariable ?? split.variable ?? inferSymbolicVariable(expression);
    if (!looksLikeSymbolicExpression(expression)) {
      return symbolicClarification("uqs.intent.symbolic-differentiate-parse", "Differentiation", "Provide a derivative as: derivative of <expression> with respect to x.");
    }
    return symbolicClassification(
      { kind: "symbolic", operation: "derivative", expression, ...(variable ? { variable } : {}) },
      "uqs.intent.symbolic-differentiate",
      "Differentiation",
      "Differential calculus",
      `Differentiate ${expression}${variable ? ` with respect to ${variable}` : ""}`,
      "derivative/differentiate request",
    );
  }

  const definiteMatch = /\b(?:definite\s+)?(?:integral|integrate)\s+(?:of\s+)?(.+?)\s+from\s+(.+?)\s+to\s+(.+?)(?:\s+with\s+respect\s+to\s+([A-Za-z]))?$/i.exec(raw);
  if (definiteMatch) {
    const split = extractTrailingVariable(definiteMatch[1]);
    const stripped = stripIntegralDifferential(split.expression);
    const expression = sanitizeSymbolicExpression(stripped.expression);
    const stripBoundVariable = (bound: string) => bound.replace(/^\s*[A-Za-z]\s*=\s*/, "");
    const lower = sanitizeSymbolicExpression(stripBoundVariable(definiteMatch[2]));
    const upper = sanitizeSymbolicExpression(stripBoundVariable(definiteMatch[3]));
    const variable = (definiteMatch[4]?.toLowerCase() ?? split.variable ?? stripped.variable ?? inferSymbolicVariable(expression));
    if (looksLikeSymbolicExpression(expression) && lower && upper) {
      return symbolicClassification(
        { kind: "symbolic", operation: "definite-integral", expression, variable, lower, upper },
        "uqs.intent.symbolic-definite-integral",
        "Definite integration",
        "Integral calculus",
        `Evaluate the definite integral of ${expression} from ${lower} to ${upper}`,
        "definite integral/integrate <expression> from <lower> to <upper>",
      );
    }
    return symbolicClarification("uqs.intent.symbolic-definite-integral-parse", "Definite integration", "Provide a definite integral as: integrate <expression> from <lower> to <upper>.");
  }

  const integralMatch = /^(?:please\s+|kindly\s+)?(?:find|compute|calculate|determine|evaluate)?\s*(?:the\s+)?(?:indefinite\s+)?(?:integral\s+of|integrate|antiderivative\s+of)\s+(.+)$/i.exec(raw);
  if (integralMatch) {
    const split = extractTrailingVariable(integralMatch[1]);
    const stripped = stripIntegralDifferential(split.expression);
    const expression = sanitizeSymbolicExpression(stripped.expression);
    const variable = split.variable ?? stripped.variable ?? inferSymbolicVariable(expression);
    if (!looksLikeSymbolicExpression(expression)) {
      return symbolicClarification("uqs.intent.symbolic-integrate-parse", "Integration", "Provide an integral as: integrate <expression> dx.");
    }
    return symbolicClassification(
      { kind: "symbolic", operation: "integral", expression, ...(variable ? { variable } : {}) },
      "uqs.intent.symbolic-integrate",
      "Indefinite integration",
      "Integral calculus",
      `Find the antiderivative of ${expression}${variable ? ` with respect to ${variable}` : ""}`,
      "integrate/integral request",
    );
  }

  const algebraMatch = /^(?:please\s+|kindly\s+)?(?:simplify|expand|factorize|factorise|factor|rationalize|rationalise)\b\s*(.*)$/i.exec(raw);
  if (algebraMatch) {
    const keyword = /^(?:please\s+|kindly\s+)?(simplify|expand|factorize|factorise|factor|rationalize|rationalise)\b/i.exec(raw)?.[1].toLowerCase() ?? "simplify";
    let tail = algebraMatch[1].trim().replace(/^(?:the\s+)?(?:expression|polynomial|denominator)\s*[:=]?\s*/i, "")
      .replace(/\s+(?:completely\s+)?(?:over|in)\s+the\s+integers?\s*$/i, "")
      .replace(/\s+by\s+rationali[sz]ing\s+the\s+denominator\s*$/i, "")
      .replace(/,?\s*stating\s+(?:the\s+)?(?:domain\s+restriction|excluded\s+values)\s*$/i, "")
      .replace(/,?\s*stating\s+all\s+excluded\s+values\s*$/i, "");
    const removedVariable = extractTrailingVariable(tail);
    tail = removedVariable.expression;
    const expression = sanitizeSymbolicExpression(tail);
    if (!expression) {
      return symbolicClarification("uqs.intent.symbolic-algebra-missing", "Symbolic algebra", `Provide an expression to ${keyword}.`);
    }
    if (!looksLikeSymbolicExpression(expression)) return null;
    if (keyword === "expand") {
      return symbolicClassification(
        { kind: "symbolic", operation: "expand", expression },
        "uqs.intent.symbolic-expand",
        "Symbolic expansion",
        "Symbolic algebra",
        `Expand ${expression}`,
        "expand request",
      );
    }
    if (keyword === "factorize" || keyword === "factorise" || keyword === "factor") {
      return symbolicClassification(
        { kind: "symbolic", operation: "factor", expression },
        "uqs.intent.symbolic-factorize",
        "Symbolic factorisation",
        "Symbolic algebra",
        `Factor ${expression}`,
        "factor/factorise request",
      );
    }
    return symbolicClassification(
      { kind: "symbolic", operation: "simplify", expression },
      "uqs.intent.symbolic-simplify",
      "Symbolic simplification",
      "Symbolic algebra",
      `Simplify ${expression}`,
      "simplify request",
    );
  }

  const stationaryMatch = /\b(?:stationary|turning|critical)\s+points?\s+(?:of\s+)?(?:the\s+)?(?:curve\s+|function\s+)?(.+)$/i.exec(raw);
  if (stationaryMatch) {
    let tail = stationaryMatch[1].trim();
    const functionMatch = /^(?:(?:y|f\s*\(\s*[A-Za-z]\s*\))\s*=\s*)(.+)$/i.exec(tail);
    if (functionMatch) tail = functionMatch[1];
    const split = extractTrailingVariable(tail);
    const expression = sanitizeSymbolicExpression(split.expression);
    const variable = split.variable ?? inferSymbolicVariable(expression);
    if (looksLikeSymbolicExpression(expression)) {
      return symbolicClassification(
        { kind: "symbolic", operation: "stationary-points", expression, ...(variable ? { variable } : {}) },
        "uqs.intent.symbolic-stationary-points",
        "Stationary points",
        "Differential calculus",
        `Find the stationary points of ${expression}`,
        "stationary/turning points request",
      );
    }
    return symbolicClarification("uqs.intent.symbolic-stationary-parse", "Stationary points", "Provide a function such as: stationary points of x^2 - 4x + 3.");
  }

  const rearrangeMatch = /\brearrange\s+(.+?)\s+(?:to\s+)?(?:solve\s+)?for\s+([A-Za-z])\b/i.exec(raw);
  const subjectMatch = /\bmake\s+([A-Za-z])\s+(?:the\s+)?subject\s+of\s+(.+)$/i.exec(raw);
  if (rearrangeMatch || subjectMatch) {
    const expressionRaw = rearrangeMatch ? rearrangeMatch[1] : subjectMatch![2];
    const variable = (rearrangeMatch ? rearrangeMatch[2] : subjectMatch![1]).toLowerCase();
    const expression = sanitizeSymbolicExpression(expressionRaw);
    if (expression.includes("=") && looksLikeSymbolicExpression(expression)) {
      return symbolicClassification(
        { kind: "symbolic", operation: "rearrange", expression, variable },
        "uqs.intent.symbolic-rearrange",
        "Equation rearrangement",
        "Symbolic algebra",
        `Rearrange ${expression} for ${variable}`,
        "rearrange/make subject request",
      );
    }
    return symbolicClarification("uqs.intent.symbolic-rearrange-parse", "Equation rearrangement", "Provide an equation to rearrange, for example: rearrange y = 2x + 1 for x.");
  }

  const inequalityTail = raw
    .replace(/^(?:please\s+|kindly\s+)?/i, "")
    .replace(/^(?:solve|find|determine|calculate)\s+(?:the\s+)?(?:linear\s+)?(?:inequality\s*[:=]?\s*)?/i, "")
    .replace(/^for\s+[A-Za-z]\s*:\s*/i, "")
    .replace(/^solve\s+for\s+[A-Za-z]\s*[:\-]\s*/i, "")
    .trim();
  const relationMatch = /(<=|>=|<|>)/.exec(inequalityTail);
  if (relationMatch && (/\b(?:inequality|inequalities)\b/i.test(raw) || /\b(?:solve|find)\b/i.test(raw))) {
    const relation = relationMatch[1];
    const split = splitTopLevelSymbolicRelation(inequalityTail, relation);
    if (split) {
      const lhs = sanitizeSymbolicExpression(split.left);
      const rhs = sanitizeSymbolicExpression(split.right);
      const combined = `${lhs} ${relation} ${rhs}`;
      const variable = inferSymbolicVariable(combined);
      if (looksLikeSymbolicExpression(lhs) && looksLikeSymbolicExpression(rhs) && variable) {
        return symbolicClassification(
          { kind: "symbolic", operation: "inequality", expression: combined, variable, relation },
          "uqs.intent.symbolic-inequality",
          "Linear inequality",
          "Inequalities",
          `Solve the inequality ${lhs} ${relation} ${rhs}`,
          "linear inequality request",
        );
      }
    }
  }

  const equation = extractEquationCandidate(raw);
  if (equation) {
    const variable = equation.variable ?? inferSymbolicVariable(equation.equation);
    const variableNames = new Set(
      (equation.equation.match(/[A-Za-z]+/g) ?? [])
        .filter((token) => !SYMBOLIC_FUNCTIONS.has(token.toLowerCase()))
        .flatMap((token) => token.split(""))
        .map((letter) => letter.toLowerCase())
        .filter((letter) => letter !== "e" && letter !== "i"),
    );
    const hasFunction = /\b(?:sin|cos|tan|cot|sec|csc|asin|acos|atan|sinh|cosh|tanh|log|ln|lg|exp|sqrt|cbrt|abs)\b/i.test(equation.equation);
    const highDegree = /\^\s*\(?\s*(?:[3-9]|\d{2,})\b/.test(equation.equation);
    const explicitForVariable = /\bfor\s+[A-Za-z]\b/i.test(raw);
    const explicitSymbolic = /\bsymbolic(?:ally)?\b/i.test(raw);
    const multiVariableRearrange = variableNames.size > 1 && explicitForVariable;
    if (forced || hasFunction || highDegree || explicitSymbolic || multiVariableRearrange) {
      const operationName = multiVariableRearrange ? "rearrange" : "solve";
      return symbolicClassification(
        { kind: "symbolic", operation: operationName, expression: equation.equation, ...(variable ? { variable } : {}) },
        operationName === "rearrange" ? "uqs.intent.symbolic-rearrange" : "uqs.intent.symbolic-solve",
        operationName === "rearrange" ? "Equation rearrangement" : "Symbolic equation solving",
        "Symbolic equations",
        `${operationName === "rearrange" ? "Rearrange" : "Solve"} ${equation.equation}${variable ? ` for ${variable}` : ""}`,
        forced ? "user interpretation override: symbolic equation" : hasFunction ? "equation with symbolic function" : highDegree ? "higher-degree polynomial equation" : multiVariableRearrange ? "multi-variable equation solved for a target variable" : "explicit symbolic solve request",
      );
    }
  }

  if (forced) {
    const candidateRaw = raw
      .replace(/^(?:simplify|evaluate|compute|calculate)\b\s*/i, "")
      .trim();
    const expression = sanitizeSymbolicExpression(candidateRaw);
    if (looksLikeSymbolicExpression(expression)) {
      return symbolicClassification(
        { kind: "symbolic", operation: "simplify", expression },
        "uqs.intent.symbolic-simplify",
        "Symbolic simplification",
        "Symbolic algebra",
        `Simplify ${expression}`,
        "user interpretation override: symbolic",
      );
    }
  }
  return null;
}

function splitTopLevelSymbolicRelation(text: string, relation: string): { left: string; right: string } | null {
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === "(" || character === "[" || character === "{") depth += 1;
    else if (character === ")" || character === "]" || character === "}") depth -= 1;
    if (depth === 0 && text.startsWith(relation, index)) {
      const left = text.slice(0, index).trim();
      const right = text.slice(index + relation.length).trim();
      if (left && right) return { left, right };
    }
  }
  return null;
}

type DecimalSettings = {
  trigger: boolean;
  precision?: number;
  decimalPlaces?: number;
  rounding?: DecimalRounding;
  hasExplicitRounding: boolean;
};

function parseDecimalRoundingMode(text: string): DecimalRounding | undefined {
  const lower = text.toLowerCase();
  if (/\bhalf[- ]even\b/.test(lower) || /\bbanker'?s?\b/.test(lower)) return "ROUND_HALF_EVEN";
  if (/\bhalf[- ]up\b/.test(lower)) return "ROUND_HALF_UP";
  if (/\bhalf[- ]down\b/.test(lower)) return "ROUND_HALF_DOWN";
  if (/\bhalf[- ]ceil(?:ing)?\b/.test(lower)) return "ROUND_HALF_CEIL";
  if (/\bhalf[- ]floor\b/.test(lower)) return "ROUND_HALF_FLOOR";
  if (/\b(?:round\s+)?ceil(?:ing)?\b/.test(lower)) return "ROUND_CEIL";
  if (/\b(?:round\s+)?floor\b/.test(lower)) return "ROUND_FLOOR";
  if (/\btoward\s+zero\b/.test(lower) || /\bround(?:ed|ing)?\s+down\b/.test(lower) || /\b(?:round\s+)?down\b/.test(lower)) return "ROUND_DOWN";
  if (/\baway\s+from\s+zero\b/.test(lower) || /\bround(?:ed|ing)?\s+up\b/.test(lower) || /\b(?:round\s+)?up\b/.test(lower)) return "ROUND_UP";
  return undefined;
}

function parseDecimalSettings(text: string): DecimalSettings {
  const precisionMatch = /(\d{1,4})\s*(?:significant\s+)?(?:digits?|sig\.?\s*figs?)\b/i.exec(text)
    ?? /\bprecision\s*(?:of|=|:)?\s*(\d{1,4})\b/i.exec(text)
    ?? /(\d{1,4})\s*-\s*digit\b/i.exec(text);
  const placesMatch = /\bto\s+(\d{1,3})\s*(?:decimal\s+places?|decimal\s+digits?|dp)\b/i.exec(text)
    ?? /(\d{1,3})\s*(?:decimal\s+places?|dp)\b/i.exec(text);
  const trigger = /\b(?:high[- ]precision|arbitrary[- ]precision|decimal|exact\s+(?:arithmetic|calculation|decimal)|digits?\s+of\s+precision|precision\s+(?:of\s+)?\d{1,4}|\d{1,4}\s*(?:significant\s+)?(?:digits?|decimal\s+places?|dp|-\s*digit))\b/i.test(text);
  const rounding = parseDecimalRoundingMode(text);
  return {
    trigger,
    ...(precisionMatch ? { precision: Number(precisionMatch[1]) } : {}),
    ...(placesMatch ? { decimalPlaces: Number(placesMatch[1]) } : {}),
    ...(rounding ? { rounding } : {}),
    hasExplicitRounding: rounding !== undefined,
  };
}

const DECIMAL_CURRENCY_BY_SYMBOL: Readonly<Record<string, string>> = {
  "$": "USD", "€": "EUR", "£": "GBP", "₦": "NGN", "₹": "INR", "¥": "JPY",
};

function parseDecimalCurrency(text: string): string | undefined {
  const code = /\b(USD|EUR|GBP|NGN|INR|ZAR|KES|JPY|CAD|AUD)\b/i.exec(text);
  if (code) return code[1].toUpperCase();
  for (const [symbol, currency] of Object.entries(DECIMAL_CURRENCY_BY_SYMBOL)) {
    if (text.includes(symbol)) return currency;
  }
  return undefined;
}

function cleanDecimalNumber(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const value = raw.replace(/[$€£₦₹¥]/g, "").replace(/,/g, "").trim();
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) ? value : undefined;
}

function decimalPrecisionFor(settings: DecimalSettings): number {
  if (settings.precision !== undefined) return settings.precision;
  if (settings.decimalPlaces !== undefined) return Math.min(UQS_LIMITS.maxDecimalPrecision, Math.max(40, settings.decimalPlaces + 10));
  return 40;
}

type FinancialDetails = {
  kind: "simple" | "compound";
  principal?: string;
  ratePercent?: string;
  years?: string;
  compoundsPerYear?: number;
  currency?: string;
  continuous: boolean;
};

function parseFinancialDetails(text: string): FinancialDetails | null {
  const simple = /\bsimple\s+interest\b/i.test(text);
  const compound = /\b(?:compound(?:ed)?\s+(?:interest|amount)|compound\s+growth)\b/i.test(text)
    || (/\bcompound(?:ed)?\b/i.test(text) && /\b(?:interest|amount|investment|principal|growth)\b/i.test(text));
  if (!simple && !compound) return null;
  const principalRaw =
    /(?:principal|loan|investment|deposit|present\s+value)\s*(?:of|=|:)?\s*(?:[$€£₦₹¥]\s*)?([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)?.[1]
    ?? /(?:[$€£₦₹¥]|\b(?:USD|EUR|GBP|NGN|INR|ZAR|KES|JPY|CAD|AUD)\b)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)?.[1]
    ?? /\bon\s+([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text)?.[1];
  const rateRaw = /([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)/i.exec(text)?.[1];
  const yearsRaw =
    /(?:for|over)\s+([0-9]+(?:\.[0-9]+)?)\s*(?:years?|yrs?)\b/i.exec(text)?.[1]
    ?? /([0-9]+(?:\.[0-9]+)?)\s*(?:years?|yrs?)\b/i.exec(text)?.[1]
    ?? /(?:time|period)\s*(?:of|=|:)?\s*([0-9]+(?:\.[0-9]+)?)/i.exec(text)?.[1];
  const compoundsMatch = /\b(?:compounded|compounding)\s+(annually|semi[- ]?annually|half[- ]yearly|quarterly|monthly|weekly|daily|continuously|(\d+)\s*times(?:\s+per\s+year)?)/i.exec(text);
  let compoundsPerYear: number | undefined;
  let continuous = false;
  if (compoundsMatch) {
    const token = compoundsMatch[1].toLowerCase();
    if (token.includes("continuously")) continuous = true;
    else if (token.includes("annually")) compoundsPerYear = 1;
    else if (token.includes("semi") || token.includes("half")) compoundsPerYear = 2;
    else if (token.includes("quarter")) compoundsPerYear = 4;
    else if (token.includes("month")) compoundsPerYear = 12;
    else if (token.includes("week")) compoundsPerYear = 52;
    else if (token.includes("daily")) compoundsPerYear = 365;
    else if (compoundsMatch[2]) compoundsPerYear = Number(compoundsMatch[2]);
  }
  return {
    kind: simple ? "simple" : "compound",
    principal: cleanDecimalNumber(principalRaw),
    ratePercent: cleanDecimalNumber(rateRaw),
    years: cleanDecimalNumber(yearsRaw),
    ...(compoundsPerYear !== undefined ? { compoundsPerYear } : {}),
    currency: parseDecimalCurrency(text),
    continuous,
  };
}

function decimalAssumptions(settings: DecimalSettings, operationSpecific: readonly string[] = []): string[] {
  return [
    `Decimal engine precision is ${decimalPrecisionFor(settings)} significant digits with rounding mode ${settings.rounding ?? "ROUND_HALF_UP"}.`,
    ...operationSpecific,
  ];
}

function classifyDecimalFinancial(text: string, settings: DecimalSettings): IntentClassification | null {
  const details = parseFinancialDetails(text);
  if (!details) return null;
  if (details.continuous) {
    return unsupportedClarification(
      "unsupported-domain",
      "uqs.intent.decimal-continuous-compounding",
      "Continuous compounding",
      "finance",
      "Decimal compounding",
      "Evaluate continuous compounding",
      "Report an honest capability boundary for continuous compounding in the bounded decimal adapter.",
      "continuous compounding keyword",
      {
        capability: "continuous compounding in the decimal adapter",
        code: "unsupported-compounding-frequency",
        message: "Continuous compounding using e is not implemented in the bounded decimal adapter. Use an explicit discrete frequency such as annually, quarterly, or monthly.",
      },
    );
  }
  const isCompound = details.kind === "compound";
  const missing: string[] = [];
  if (!details.principal) missing.push("Provide the principal amount (for example: $1,000).");
  if (!details.ratePercent) missing.push("Provide the annual interest rate (for example: 5%).");
  if (!details.years) missing.push("Provide the time in years.");
  if (isCompound && details.compoundsPerYear === undefined) missing.push("Provide the compounding frequency (for example: compounded annually, quarterly, or monthly).");
  if (missing.length) {
    return clarification(
      "uqs.intent.decimal-finance-missing",
      "finance",
      isCompound ? "Decimal compound interest" : "Decimal simple interest",
      "Compute a decimal financial result",
      "decimal financial request omitted required parameters",
      missing,
    );
  }
  const precision = decimalPrecisionFor(settings);
  const rounding = settings.rounding ?? "ROUND_HALF_UP";
  const operation: OperationDraft = {
    kind: "decimal",
    operation: isCompound ? "compound-interest" : "simple-interest",
    principal: details.principal!,
    ratePercent: details.ratePercent!,
    years: details.years!,
    ...(isCompound ? { compoundsPerYear: details.compoundsPerYear } : {}),
    precision,
    rounding,
    ...(settings.decimalPlaces !== undefined ? { decimalPlaces: settings.decimalPlaces } : {}),
    ...(details.currency ? { currency: details.currency } : {}),
    outputLabel: isCompound ? "Decimal compound amount" : "Decimal simple interest",
  };
  return {
    match: {
      kind: "decimal",
      intentId: isCompound ? "uqs.intent.decimal-compound-interest" : "uqs.intent.decimal-simple-interest",
      label: isCompound ? "High-precision compound interest" : "High-precision simple interest",
      subject: "finance",
      topic: isCompound ? "Compound growth in decimal arithmetic" : "Simple interest in decimal arithmetic",
      objective: isCompound
        ? `Compute the compound amount from principal ${details.principal} at ${details.ratePercent}% over ${details.years} years with ${details.compoundsPerYear} compounding period(s) per year`
        : `Compute simple interest on principal ${details.principal} at ${details.ratePercent}% over ${details.years} years`,
      methodSummary: "Route financial inputs to the Decimal.js adapter with explicit precision and rounding, then independently verify against the exact reference formula.",
      matchedRule: "decimal financial interest request",
    },
    operations: [operation],
    assumptions: decimalAssumptions(settings, [
      `Nominal annual rate ${details.ratePercent}% with ${isCompound ? `${details.compoundsPerYear} compounding period(s) per year` : "simple interest (no compounding)"} and time ${details.years} years.`,
    ]),
    requestedUnknowns: [isCompound ? "Compound amount" : "Simple interest"],
    equations: [isCompound ? "A = P(1 + r/(100n))^(nt)" : "I = Prt/100"],
    mathematicalDomain: isCompound ? "compound growth" : "simple interest",
  };
}

function classifyDecimalPercentOf(text: string, settings: DecimalSettings, forced: boolean): IntentClassification | null {
  const match = /([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)\s+of\s+(?:[$€£₦₹¥]\s*)?([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(text);
  if (!match) return null;
  const compact = stripTrailingPunctuation(text).replace(/^(?:please\s+|kindly\s+)?(?:what\s+is\s+|what's\s+|calculate\s+|compute\s+|find\s+|evaluate\s+|work\s+out\s+)?/i, "").trim();
  if (!settings.trigger && !forced && !/^[0-9]+(?:\.[0-9]+)?\s*(?:%|percent)\s+of\s+/i.test(compact)) return null;
  const percent = cleanDecimalNumber(match[1]);
  const value = cleanDecimalNumber(match[2]);
  if (!percent || !value) return null;
  const currency = parseDecimalCurrency(text);
  const precision = decimalPrecisionFor(settings);
  const rounding = settings.rounding ?? "ROUND_HALF_UP";
  const operation: OperationDraft = {
    kind: "decimal",
    operation: "percent-of",
    percent,
    value,
    precision,
    rounding,
    ...(settings.decimalPlaces !== undefined ? { decimalPlaces: settings.decimalPlaces } : {}),
    ...(currency ? { currency } : {}),
    outputLabel: "Decimal percent-of value",
  };
  return {
    match: {
      kind: "decimal",
      intentId: "uqs.intent.decimal-percent-of",
      label: "High-precision percentage",
      subject: "mathematics",
      topic: "Percentage in decimal arithmetic",
      objective: `Compute ${percent}% of ${value}`,
      methodSummary: "Evaluate value × percent / 100 in the Decimal.js adapter with explicit precision/rounding and independent rational/scientific verification.",
      matchedRule: "decimal percent-of request",
    },
    operations: [operation],
    assumptions: decimalAssumptions(settings),
    requestedUnknowns: [`${percent}% of ${value}`],
    equations: ["result = value × percent / 100"],
    mathematicalDomain: "percentage calculation",
  };
}

function classifyDecimalRound(text: string, settings: DecimalSettings): IntentClassification | null {
  const startsWithRound = /^(?:please\s+|kindly\s+)?round\b/i.test(text);
  const hasRoundedPhrase = /\bround(?:ed|ing)?\b/i.test(text);
  if (!startsWithRound && !(settings.hasExplicitRounding && hasRoundedPhrase)) return null;
  const valueRaw = /\bround(?:ed)?\s+([+-]?(?:\d+\.?\d*|\.\d+))/i.exec(text)?.[1]
    ?? /(?:value\s+|number\s+)?([+-]?(?:\d+\.?\d*|\.\d+))/i.exec(text)?.[1];
  const value = cleanDecimalNumber(valueRaw);
  if (!value) return null;
  const places = settings.decimalPlaces ?? 0;
  const precision = decimalPrecisionFor(settings);
  const rounding = settings.rounding ?? "ROUND_HALF_UP";
  const currency = parseDecimalCurrency(text);
  const operation: OperationDraft = {
    kind: "decimal",
    operation: "round",
    value,
    decimalPlaces: places,
    precision,
    rounding,
    ...(currency ? { currency } : {}),
    outputLabel: `Round to ${places} decimal place(s)`,
  };
  return {
    match: {
      kind: "decimal",
      intentId: "uqs.intent.decimal-round",
      label: "High-precision decimal rounding",
      subject: "mathematics",
      topic: "Decimal rounding",
      objective: `Round ${value} to ${places} decimal place(s) using ${rounding}`,
      methodSummary: "Round the decimal value in an isolated Decimal.js context with an explicit rounding mode and verify the half-unit bound.",
      matchedRule: "explicit decimal rounding request",
    },
    operations: [operation],
    assumptions: decimalAssumptions(settings),
    requestedUnknowns: [`Rounded value (${places} decimal places)`],
    mathematicalDomain: "decimal rounding",
  };
}

function classifyDecimalEvaluate(text: string, settings: DecimalSettings, forced: boolean): IntentClassification | null {
  if (!settings.trigger && !forced) return null;
  let candidate = normalizeExpressionNotation(stripTrailingPunctuation(text));
  for (let pass = 0; pass < 4; pass++) {
    const before = candidate;
    candidate = candidate
      .replace(/^(?:please\s+|kindly\s+)?/i, "")
      .replace(/^(?:can\s+you|could\s+you|would\s+you)\s+/i, "")
      .replace(/^(?:calculate|evaluate|compute|work\s+out|determine|find|what\s+is|what's|whats)\b\s*/i, "")
      .replace(/\b(?:using|with|in)\s+(?:a\s+|the\s+)?(?:high[- ]precision\s+|exact\s+|arbitrary[- ]precision\s+)?decimal(?:\s+(?:arithmetic|engine|precision|mode|notation|format))?\b/gi, " ")
      .replace(/\b(?:high[- ]precision|arbitrary[- ]precision|exact\s+decimal|decimal\s+arithmetic|decimal\s+engine|decimal\s+format)\b/gi, " ")
      .replace(/\b(?:using|with)\s+(?:a\s+)?(?:high[- ]precision|arbitrary[- ]precision|exact)\b(?:\s+(?:arithmetic|calculation|precision))?/gi, " ")
      .replace(/\b(?:to|with|at|using)?\s*(?:a\s+)?\d{1,4}\s*(?:significant\s+)?(?:digits?|decimal\s+places?|places?)\b(?:\s+of\s+precision)?/gi, " ")
      .replace(/\b(?:significant\s+digits?|precision)\s*(?:of|=|:)?\s*\d{1,4}\b/gi, " ")
      .replace(/\b\d{1,4}\s*-\s*digit\b/gi, " ")
      .replace(/\b(?:using|with)\s+(?:the\s+|a\s+)?(?:round\s+)?(?:banker'?s?|half[- ](?:up|down|even|ceil(?:ing)?|floor)|round\s+(?:up|down|ceiling|floor|toward\s+zero|away\s+from\s+zero))\s*(?:rounding|mode)?\b/gi, " ")
      .replace(/\b(?:rounded|round)\s+to\s+(?:the\s+nearest\s+)?\d{1,4}\s*(?:decimal\s+places?|dp)\b/gi, " ")
      .replace(/\b(?:and\s+)?give\s+(?:the\s+)?(?:answer\s+)?(?:in\s+decimal|as\s+a\s+decimal)\b/gi, " ")
      .replace(/\b(?:to|with)\s+high\s+precision\b/gi, " ")
      .replace(/\bhigh\s+precision\b/gi, " ")
      .replace(/\bof\s+precision\b/gi, " ")
      .replace(/\b(?:using|with|in)\s*$/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (candidate === before) break;
  }
  candidate = candidate.replace(/^[\s:=]+|[\s:=]+$/g, "").replace(/,(?=\d{3}\b)/g, "").replace(/[.;!?]+$/g, "").trim();
  if (!candidate || !/[0-9]/.test(candidate) || !decimalLooksSupported(candidate)) return null;
  const precision = decimalPrecisionFor(settings);
  const rounding = settings.rounding ?? "ROUND_HALF_UP";
  const operation: OperationDraft = {
    kind: "decimal",
    operation: "evaluate",
    expression: candidate,
    precision,
    rounding,
    ...(settings.decimalPlaces !== undefined ? { decimalPlaces: settings.decimalPlaces } : {}),
    outputLabel: "High-precision decimal value",
  };
  return {
    match: {
      kind: "decimal",
      intentId: "uqs.intent.decimal-evaluate",
      label: "High-precision decimal arithmetic",
      subject: "mathematics",
      topic: "Arbitrary-precision decimal arithmetic",
      objective: `Evaluate ${candidate} in Decimal.js with ${precision}-digit precision`,
      methodSummary: "Evaluate the bounded arithmetic expression with Decimal.js under an isolated precision/rounding context, then compare against the independent exact-rational/scientific reference.",
      matchedRule: "explicit decimal/precision request or decimal override",
    },
    operations: [operation],
    assumptions: decimalAssumptions(settings),
    requestedUnknowns: ["Decimal arithmetic value"],
    equations: [candidate],
    mathematicalDomain: "real decimal arithmetic",
  };
}

function classifyDecimalRequest(text: string, forced = false): IntentClassification | null {
  const settings = parseDecimalSettings(text);
  if (!settings.trigger && !forced) return null;
  const financial = classifyDecimalFinancial(text, settings);
  if (financial) return financial;
  const percentOf = classifyDecimalPercentOf(text, settings, forced);
  if (percentOf) return percentOf;
  const rounded = classifyDecimalRound(text, settings);
  if (rounded) return rounded;
  return classifyDecimalEvaluate(text, settings, forced);
}

type MultipartContext = {
  precision: number;
  rounding: DecimalRounding;
  currency?: string;
  principal?: string;
  steps: OperationDraft[];
  previousId?: string;
};

function multipartNextId(context: MultipartContext): string {
  return `op-${context.steps.length + 1}`;
}

function pushMultipartStep(
  context: MultipartContext,
  step: Extract<OperationDraft, { kind: "decimal" }>,
  label: string,
): string {
  const id = multipartNextId(context);
  const dependencies = step.dependsOn ? [...step.dependsOn] : [];
  context.steps.push({
    ...step,
    dependsOn: dependencies,
    precision: step.precision ?? context.precision,
    rounding: step.rounding ?? context.rounding,
    ...(context.currency && step.currency === undefined ? { currency: context.currency } : {}),
    outputLabel: label,
  } as OperationDraft);
  context.previousId = id;
  return id;
}

function dependentPlaceholder(context: MultipartContext): string | null {
  if (!context.previousId) return null;
  const previous = context.previousId;
  return `{{${previous}}}`;
}

function parseMultipartClause(rawClause: string, index: number, context: MultipartContext, clauseCount: number): string | null {
  const clause = stripTrailingPunctuation(rawClause)
    .replace(/^(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|fourth(?:ly)?|finally|next|after\s+that|subsequently|then)\b[\s,:;-]*/i, "")
    .replace(/^(?:and)\s+/i, "")
    .trim();
  if (!clause) return null;
  const lower = clause.toLowerCase();
  const placeholder = dependentPlaceholder(context);

  const startMatch = /\b(?:start|begin)\s+(?:with|at)\s+(.+)$/i.exec(clause)
    ?? /\binitial\s+(?:value|amount)\s*(?:is|of|=|:)?\s*(.+)$/i.exec(clause)
    ?? /\b(?:you\s+have|there\s+is)\s+(.+)$/i.exec(clause);
  if (startMatch && !context.previousId) {
    let raw = startMatch[1].replace(/[?.!]+$/g, "").trim();
    const currency = parseDecimalCurrency(raw) ?? context.currency;
    raw = raw.replace(/\b(?:USD|EUR|GBP|NGN|INR|ZAR|KES|JPY|CAD|AUD)\b/gi, "").replace(/[$€£₦₹¥]/g, "").replace(/,/g, "").trim();
    const expression = sanitizeSymbolicExpression(raw);
    if (expression && /^[0-9+\-*/^().\s]+$/.test(expression) && decimalLooksSupported(expression)) {
      if (currency) context.currency = currency;
      pushMultipartStep(context, {
        kind: "decimal",
        operation: "evaluate",
        expression,
        precision: context.precision,
        rounding: context.rounding,
        ...(currency ? { currency } : {}),
      }, `Step ${index + 1}: initial value ${expression}`);
      return `Step ${index + 1}: initial value ${expression}`;
    }
    return null;
  }

  const costMatch = /^(?:a|an|the)?\s*[A-Za-z\s]{0,30}?\b(?:costs?|priced\s+at|price\s+is|is\s+priced\s+at|amount\s+is|has\s+a\s+price\s+of)\s+([$€£₦₹¥]?)\s*([0-9][0-9,]*(?:\.[0-9]+)?)(?:\s*(USD|EUR|GBP|NGN|INR|ZAR|KES|JPY|CAD|AUD))?$/i.exec(clause);
  if (costMatch && !context.previousId) {
    const value = cleanDecimalNumber(costMatch[2]);
    if (!value) return null;
    const currency = parseDecimalCurrency(`${costMatch[1]} ${costMatch[3] ?? ""}`) ?? context.currency;
    if (currency) context.currency = currency;
    const label = `Step ${index + 1}: initial value ${currency ? `${currency} ` : ""}${value}`;
    pushMultipartStep(context, {
      kind: "decimal",
      operation: "evaluate",
      expression: value,
      precision: context.precision,
      rounding: context.rounding,
      ...(currency ? { currency } : {}),
    }, label);
    return label;
  }

  const financial = parseFinancialDetails(clause);
  if (financial && !financial.continuous) {
    if (financial.principal && financial.ratePercent && financial.years && (financial.kind === "simple" || financial.compoundsPerYear !== undefined)) {
      const currency = financial.currency ?? context.currency;
      if (currency) context.currency = currency;
      context.principal = financial.principal;
      const label = `Step ${index + 1}: ${financial.kind === "simple" ? "simple" : "compound"} interest`;
      pushMultipartStep(context, {
        kind: "decimal",
        operation: financial.kind === "simple" ? "simple-interest" : "compound-interest",
        principal: financial.principal,
        ratePercent: financial.ratePercent,
        years: financial.years,
        ...(financial.kind === "compound" ? { compoundsPerYear: financial.compoundsPerYear } : {}),
        precision: context.precision,
        rounding: context.rounding,
        ...(currency ? { currency } : {}),
      }, label);
      return label;
    }
    return null;
  }

  const roundResult = /\bround\s+(?:(?:it|the\s+result|the\s+answer|the\s+total|the\s+amount|the\s+value|the\s+discounted\s+price)\s+)?to\s+(\d{1,3})\s*(?:decimal\s+places?|dp)\b/i.exec(clause);
  if (roundResult) {
    if (!placeholder) return null;
    const places = Number(roundResult[1]);
    const clauseSettings = parseDecimalSettings(clause);
    const rounding = clauseSettings.rounding ?? context.rounding;
    const label = `Step ${index + 1}: round to ${places} decimal place(s)`;
    pushMultipartStep(context, {
      kind: "decimal",
      operation: "round",
      value: placeholder,
      decimalPlaces: places,
      precision: context.precision,
      rounding,
      dependsOn: [context.previousId!],
    }, label);
    return label;
  }

  if (placeholder) {
    const prevId = context.previousId!;
    const principalAdd = /\badd\s+(?:back\s+)?(?:the\s+)?(?:original\s+)?principal(?:\s+amount)?\b/i.exec(clause);
    if (principalAdd) {
      if (!context.principal) return null;
      const label = `Step ${index + 1}: add principal ${context.principal}`;
      pushMultipartStep(context, {
        kind: "decimal",
        operation: "evaluate",
        expression: `${placeholder} + ${context.principal}`,
        precision: context.precision,
        rounding: context.rounding,
        dependsOn: [prevId],
      }, label);
      return label;
    }
    const pctChange = /\b(increase|grow|raise|decrease|reduce|drop|lower|subtract)\b(?:\s+(?:it|the\s+result|the\s+amount|the\s+total|the\s+value))?\s+(?:by\s+)?([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)/i.exec(clause);
    if (pctChange) {
      const pct = cleanDecimalNumber(pctChange[2]);
      if (!pct) return null;
      const isIncrease = /^(?:increase|grow|raise)$/i.test(pctChange[1]);
      const expression = `${placeholder} * (1 ${isIncrease ? "+" : "-"} ${pct}/100)`;
      const label = `Step ${index + 1}: ${isIncrease ? "increase" : "decrease"} by ${pct}%`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const discount = /\b(?:apply\s+(?:a\s+)?|with\s+(?:a\s+)?|after\s+(?:a\s+)?)?([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)\s+discount\b/i.exec(clause)
      ?? /\bdiscount\s+(?:of\s+)?([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)/i.exec(clause);
    if (discount) {
      const pct = cleanDecimalNumber(discount[1]);
      if (!pct) return null;
      const expression = `${placeholder} * (1 - ${pct}/100)`;
      const label = `Step ${index + 1}: apply ${pct}% discount`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const tax = /\b(?:add|plus|include|including)\s+(?:a\s+)?([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)\s*(?:VAT|tax|sales\s+tax)\b/i.exec(clause);
    if (tax) {
      const pct = cleanDecimalNumber(tax[1]);
      if (!pct) return null;
      const expression = `${placeholder} * (1 + ${pct}/100)`;
      const label = `Step ${index + 1}: add ${pct}% tax`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const percentOfResult = /\b(add|subtract|take|find)\s+([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)\s+of\s+(?:it|the\s+result|the\s+answer|the\s+total|the\s+amount|the\s+value|the\s+discounted\s+price)\b/i.exec(clause);
    if (percentOfResult) {
      const pct = cleanDecimalNumber(percentOfResult[2]);
      if (!pct) return null;
      const adding = /^add$/i.test(percentOfResult[1]);
      const expression = `${placeholder} ${adding ? "+" : "-"} ${placeholder} * ${pct}/100`;
      const label = `Step ${index + 1}: ${adding ? "add" : "subtract"} ${pct}% of the result`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const addPercentLoose = /\b(?:add|plus)\s+([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)\b/i.exec(clause);
    if (addPercentLoose) {
      const pct = cleanDecimalNumber(addPercentLoose[1]);
      if (!pct) return null;
      const expression = `${placeholder} * (1 + ${pct}/100)`;
      const label = `Step ${index + 1}: add ${pct}%`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const sqrtResult = /\b(?:take\s+)?(?:the\s+)?square\s+root\s+of\s+(?:it|the\s+result|the\s+answer|the\s+total|the\s+amount|the\s+value)\b/i.test(clause);
    if (sqrtResult) {
      const expression = `sqrt(${placeholder})`;
      const label = `Step ${index + 1}: take the square root`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const squareResult = /\bsquare\s+(?:it|the\s+result|the\s+answer|the\s+total|the\s+amount|the\s+value)\b/i.test(clause);
    if (squareResult) {
      const expression = `(${placeholder})^2`;
      const label = `Step ${index + 1}: square the result`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const multiply = /\bmultiply\s+(?:(?:it|the\s+result|the\s+answer|the\s+total|the\s+amount|the\s+value)\s+)?by\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
    if (multiply) {
      const factor = cleanDecimalNumber(multiply[1]);
      if (!factor) return null;
      const expression = `${placeholder} * ${factor}`;
      const label = `Step ${index + 1}: multiply by ${factor}`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const divide = /\bdivide\s+(?:(?:it|the\s+result|the\s+answer|the\s+total|the\s+amount|the\s+value)\s+)?by\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
    if (divide) {
      const divisor = cleanDecimalNumber(divide[1]);
      if (!divisor) return null;
      const expression = `${placeholder} / ${divisor}`;
      const label = `Step ${index + 1}: divide by ${divisor}`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const subtractFrom = /\bsubtract\s+(?:it|the\s+result|the\s+answer|the\s+total)\s+from\s+([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
    if (subtractFrom) {
      const base = cleanDecimalNumber(subtractFrom[1]);
      if (!base) return null;
      const expression = `${base} - ${placeholder}`;
      const label = `Step ${index + 1}: subtract result from ${base}`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const subtract = /\bsubtract\s+(?:from\s+)?(?:it\s+|the\s+result\s+)?(?:a\s+value\s+of\s+)?([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
    if (subtract) {
      const amount = cleanDecimalNumber(subtract[1]);
      if (!amount) return null;
      const expression = `${placeholder} - ${amount}`;
      const label = `Step ${index + 1}: subtract ${amount}`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
    const add = /\badd\s+(?:a\s+value\s+of\s+)?([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
    if (add) {
      const amount = cleanDecimalNumber(add[1]);
      if (!amount) return null;
      const expression = `${placeholder} + ${amount}`;
      const label = `Step ${index + 1}: add ${amount}`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [prevId] }, label);
      return label;
    }
  }

  const standalonePercent = /^(?:(?:what\s+is|calculate|compute|find|evaluate|take)\s+)?([0-9]+(?:\.[0-9]+)?)\s*(?:%|percent\b)\s+of\s+(?:[$€£₦₹¥]\s*)?([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
  if (standalonePercent) {
    const percent = cleanDecimalNumber(standalonePercent[1]);
    const value = cleanDecimalNumber(standalonePercent[2]);
    if (!percent || !value) return null;
    const label = `Step ${index + 1}: ${percent}% of ${value}`;
    pushMultipartStep(context, { kind: "decimal", operation: "percent-of", percent, value, precision: context.precision, rounding: context.rounding }, label);
    return label;
  }

  const pairAdd = /\b(?:add|sum\s+of)\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)\s+(?:and|to)\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
  const pairSubtract = /\bsubtract\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)\s+from\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
  const pairMultiply = /\b(?:multiply|product\s+of)\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)\s+(?:by|and)\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
  const pairDivide = /\bdivide\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)\s+by\s+([+-]?[0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(clause);
  let expression: string | undefined;
  if (pairAdd) {
    const left = cleanDecimalNumber(pairAdd[1]);
    const right = cleanDecimalNumber(pairAdd[2]);
    if (left && right) expression = `${left} + ${right}`;
  } else if (pairSubtract) {
    const left = cleanDecimalNumber(pairSubtract[2]);
    const right = cleanDecimalNumber(pairSubtract[1]);
    if (left && right) expression = `${left} - ${right}`;
  } else if (pairMultiply) {
    const left = cleanDecimalNumber(pairMultiply[1]);
    const right = cleanDecimalNumber(pairMultiply[2]);
    if (left && right) expression = `${left} * ${right}`;
  } else if (pairDivide) {
    const left = cleanDecimalNumber(pairDivide[1]);
    const right = cleanDecimalNumber(pairDivide[2]);
    if (left && right) expression = `${left} / ${right}`;
  } else {
    const stripped = clause
      .replace(/^(?:calculate|compute|evaluate|work\s+out|what\s+is|find)\b\s*/i, "")
      .replace(/[?.!]+$/g, "")
      .trim();
    const normalized = sanitizeSymbolicExpression(stripped)
      .replace(/\b(?:USD|EUR|GBP|NGN|INR|ZAR|KES|JPY|CAD|AUD)\b/gi, "")
      .replace(/[$€£₦₹¥]/g, "")
      .replace(/,/g, "")
      .trim();
    if (normalized && /^[0-9+\-*/^().\s]+$/.test(normalized) && decimalLooksSupported(normalized)) {
      expression = normalized;
    }
  }
  if (expression) {
    if (placeholder) {
      expression = `${placeholder} + (${expression})`;
      const label = `Step ${index + 1}: add (${expression.replace(`${placeholder} + `, "")})`;
      pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding, dependsOn: [context.previousId!] }, label);
      return label;
    }
    const label = `Step ${index + 1}: evaluate ${expression}`;
    pushMultipartStep(context, { kind: "decimal", operation: "evaluate", expression, precision: context.precision, rounding: context.rounding }, label);
    return label;
  }
  if (clauseCount === 1 && lower === "") return null;
  return null;
}

function extractMultipartClassification(text: string): IntentClassification | null {
  const raw = stripTrailingPunctuation(text);
  if (!/\b(?:then|next|finally|subsequently|after\s+that)\b/i.test(raw) && !(raw.match(/[.;]/g) ?? []).length) return null;
  const clauses = raw
    .split(/\s*(?:;|\.\s+|\n+|\band\s+then\b|\bthen\b|\bnext\b|\bfinally\b|\bsubsequently\b|\bafter\s+that\b|,\s+(?=(?:increase|decrease|reduce|add|subtract|multiply|divide|apply|round|take|square|start|begin|calculate|compute|find)\b))\s*/i)
    .map((clause) => clause.replace(/^and\s+/i, "").trim())
    .filter((clause) => clause.length > 0);
  if (clauses.length < 2) return null;
  if (clauses.length > UQS_LIMITS.maxOperationsPerPlan) {
    return unsupportedClarification(
      "unsupported-domain",
      "uqs.intent.multipart-plan-limit",
      "Multipart plan limit",
      "mathematics",
      "Ordered multipart calculation",
      "Execute an ordered dependent plan",
      "Reject plans exceeding the bounded maximum operation count without silently dropping steps.",
      "multipart clause count exceeds operation limit",
      {
        capability: `multipart calculation with ${clauses.length} operations`,
        code: "plan-operation-limit",
        message: `This question expands to ${clauses.length} operations, exceeding the bounded limit of ${UQS_LIMITS.maxOperationsPerPlan}. Split it into smaller questions; no step was silently omitted.`,
      },
    );
  }
  const settings = parseDecimalSettings(raw);
  const context: MultipartContext = {
    precision: decimalPrecisionFor(settings),
    rounding: settings.rounding ?? "ROUND_HALF_UP",
    ...(parseDecimalCurrency(raw) ? { currency: parseDecimalCurrency(raw) } : {}),
    steps: [],
  };
  const labels: string[] = [];
  for (let index = 0; index < clauses.length; index++) {
    const label = parseMultipartClause(clauses[index], index, context, clauses.length);
    if (!label) return null;
    labels.push(label);
  }
  if (context.steps.length < 2) return null;
  const lastStep = context.steps[context.steps.length - 1];
  const alreadyRounded = lastStep?.kind === "decimal" && lastStep.operation === "round";
  if (settings.decimalPlaces !== undefined && !alreadyRounded && context.steps.length < UQS_LIMITS.maxOperationsPerPlan) {
    const lastIndex = context.steps.length;
    const lastId = context.previousId!;
    const placeholder = `{{${lastId}}}`;
    const roundLabel = `Step ${lastIndex + 1}: round final result to ${settings.decimalPlaces} decimal place(s)`;
    pushMultipartStep(context, {
      kind: "decimal",
      operation: "round",
      value: placeholder,
      decimalPlaces: settings.decimalPlaces,
      precision: context.precision,
      rounding: settings.rounding ?? context.rounding,
      dependsOn: [lastId],
    }, roundLabel);
    labels.push(roundLabel);
  }
  const financialSubject = context.steps.some((step) => step.kind === "decimal" && (step.operation === "simple-interest" || step.operation === "compound-interest"));
  const subject: SubjectId = context.currency || financialSubject ? "finance" : "mathematics";
  const finalLabel = labels[labels.length - 1] ?? "Final result";
  return {
    match: {
      kind: "multipart",
      intentId: "uqs.intent.multipart-dependent-plan",
      label: "Ordered multi-step dependent calculation",
      subject,
      topic: "Ordered dependent calculation plan",
      objective: `Execute ${context.steps.length} ordered operations, substituting each validated intermediate result into the next dependent step`,
      methodSummary: "Plan bounded registered operations in order, execute them sequentially with declared dependencies and precision-preserving substituted values, verify every step independently, and stop without misleading later answers if a prerequisite fails.",
      matchedRule: "explicit sequential multipart chain",
    },
    operations: context.steps,
    assumptions: [
      ...decimalAssumptions(settings),
      "Dependent steps execute in the stated order and use the unrounded validated numeric result of their declared prerequisite.",
    ],
    requestedUnknowns: [finalLabel],
  };
}

function detectDispersionAmbiguity(text: string, lower: string): IntentClassification | null {
  const mentionsVariance = phrasePresent(lower, "variance");
  const mentionsStandardDeviation = phrasePresent(lower, "standard deviation") || phrasePresent(lower, "std dev") || phrasePresent(lower, "std. deviation");
  if (!mentionsVariance && !mentionsStandardDeviation) return null;
  if (/\b(?:sample size|margin of error|confidence interval|critical value|standard error)\b|\bz\s*=/i.test(text)) return null;
  const explicitSample = /\b(?:sample\s+(?:variance|standard deviation|std dev)|sample\s+'?s?\s*(?:variance|standard deviation))\b/i.test(text);
  const explicitPopulation = /\bpopulation\s+(?:variance|standard deviation|std dev)\b/i.test(text);
  if (explicitSample || explicitPopulation) return null;
  return clarification(
    "uqs.intent.ambiguity-dispersion",
    "statistics",
    "Sample vs population dispersion",
    "Determine whether variance/standard deviation describes a sample or a population",
    "dispersion keyword without sample/population qualifier",
    [
      "Specify whether the data are a sample or a population: sample variance/standard deviation divides by n − 1; population variance/standard deviation divides by N.",
    ],
  );
}

function detectDomainUnsupported(text: string, lower: string): IntentClassification | null {
  if (/\b(?:equilibrium\s+(?:price|quantity)|market\s+equilibrium|consumer\s+surplus|producer\s+surplus)\b/i.test(text)) {
    return unsupportedClarification(
      "unsupported-domain",
      "uqs.intent.unsupported-economics",
      "Unsupported economics method",
      "economics",
      "Equilibrium analysis",
      "Find an equilibrium price or quantity",
      "Recognize the request and report that no economics equilibrium engine or admitted formula is available.",
      "economics equilibrium keyword",
      {
        capability: "economics equilibrium and surplus analysis",
        code: "unsupported-domain-capability",
        message: "Structural economic equilibrium or surplus calculation is recognized, but no admitted economics model or formula is implemented in this round. No result is fabricated.",
      },
    );
  }
  if (/\b(?:insurance\s+premium|premium\s+calculation|calculate\s+(?:the\s+)?premium|find\s+(?:the\s+)?premium|actuarial\s+premium)\b/i.test(text) || (phrasePresent(lower, "premium") && (phrasePresent(lower, "actuarial") || phrasePresent(lower, "insurance") || phrasePresent(lower, "policy")))) {
    return unsupportedClarification(
      "unsupported-domain",
      "uqs.intent.unsupported-actuarial-premium",
      "Unsupported actuarial premium method",
      "actuarial",
      "Actuarial premium calculation",
      "Calculate an insurance premium",
      "Recognize the actuarial request and report that no admitted premium, life-table or reserving engine is available.",
      "actuarial premium keyword",
      {
        capability: "actuarial premium calculation",
        code: "unsupported-domain-capability",
        message: "Insurance premium calculation is recognized, but no admitted actuarial premium, mortality-table or reserving model is implemented in this round. No premium value is fabricated.",
      },
    );
  }
  if (phrasePresent(lower, "probability") || phrasePresent(lower, "probabilities")) {
    const binomial = /\bbinomial\b/i.test(text) &&
      /\bexactly\s+(\d+)\s+success(?:es)?\b/i.exec(text);
    if (binomial) {
      const trials = /\b(\d+)\s+(?:independent\s+)?trials?\b/i.exec(text);
      const probability = /\b(?:success\s+probability|probability\s+of\s+success|p)\s*(?:=|of|is|:)?\s*(\d*\.?\d+)(\s*%)?/i.exec(text);
      if (trials && probability && /\bindependent\b/i.test(text)) {
        const n = Number(trials[1]), k = Number(binomial[1]);
        const p = Number(probability[1]) / (probability[2] ? 100 : 1);
        if (n <= 100 && k <= n && p >= 0 && p <= 1) {
          return {
            match: { kind: "evaluate", intentId: "uqs.intent.binomial-exact", label: "Binomial probability", subject: "mathematics", topic: "Probability", objective: "Find the probability of exactly k successes", methodSummary: "Use the binomial probability mass function C(n,k) p^k (1-p)^(n-k).", matchedRule: "explicit independent binomial trials" },
            operations: [{ kind: "evaluate-expression", expression: `nCr(${n},${k}) * (${p})^${k} * (1-${p})^(${n-k})` }],
            assumptions: ["Trials are independent with a constant success probability, as specified."],
            mathematicalDomain: "binomial distribution with integer 0 <= k <= n <= 100",
          };
        }
      }
      return clarification("uqs.intent.binomial-input", "mathematics", "Binomial probability", "Determine a binomial probability", "incomplete or out-of-range binomial parameters", ["Provide independent trial count (at most 100), exactly how many successes, and a constant success probability between 0 and 1."]);
    }
    const poisson = /\bpoisson\b/i.test(text) && /\bexactly\s+(\d+)\s+(?:events?|arrivals?|occurrences?)\b/i.exec(text);
    if (poisson) {
      const rate = /\b(?:mean|rate|lambda|λ)\s*(?:=|of|is|:)?\s*(\d*\.?\d+)/i.exec(text);
      const k = Number(poisson[1]), lambda = rate ? Number(rate[1]) : NaN;
      if (k <= 100 && lambda >= 0 && lambda <= 100) {
        return {
          match: { kind: "evaluate", intentId: "uqs.intent.poisson-exact", label: "Poisson probability", subject: "mathematics", topic: "Probability", objective: "Find the probability of exactly k events", methodSummary: "Use the Poisson mass function exp(-lambda) lambda^k / k!.", matchedRule: "explicit Poisson mean and event count" },
          operations: [{ kind: "evaluate-expression", expression: `exp(-${lambda}) * (${lambda})^${k} / ${k}!` }],
          assumptions: ["The supplied Poisson mean applies to the requested interval."],
          mathematicalDomain: "Poisson distribution with finite nonnegative mean",
        };
      }
      return clarification("uqs.intent.poisson-input", "mathematics", "Poisson probability", "Determine a Poisson probability", "missing or out-of-range Poisson parameters", ["Provide the mean for the requested interval and an event count, each at most 100."]);
    }
    const withoutReplacement = /\b(?:bag|urn)\b.*?\bcontains?\s+(\d+)\s+([a-z]+)\s+and\s+(\d+)\s+([a-z]+).*?\b(?:two|2)\s+(\w+)\s+(?:are\s+)?selected.*?\bwithout\s+replacement\b.*?\bboth\s+(?:are\s+)?([a-z]+)\b/i.exec(text);
    if (withoutReplacement) {
      const total = Number(withoutReplacement[1]) + Number(withoutReplacement[3]);
      const category = withoutReplacement[6].toLowerCase();
      const first = withoutReplacement[2].toLowerCase();
      const second = withoutReplacement[4].toLowerCase();
      const favorable = category === first ? Number(withoutReplacement[1]) : category === second ? Number(withoutReplacement[3]) : null;
      if (total >= 2 && favorable !== null && first !== second) {
        const expression = favorable < 2 ? "0" : `${favorable}/${total} * ${favorable - 1}/${total - 1}`;
        return {
          match: { kind: "evaluate", intentId: "uqs.intent.hypergeometric-two-draws", label: "Two draws without replacement", subject: "mathematics", topic: "Probability", objective: "Find the probability of drawing two items of the requested category without replacement", methodSummary: "Multiply the first-draw probability by the conditional second-draw probability after one favorable item is removed.", matchedRule: "two-draw same-category without-replacement wording" },
          operations: [{ kind: "evaluate-expression", expression }],
          assumptions: ["Each draw is uniform, and the first selected item is not returned before the second draw."],
          mathematicalDomain: "finite uniform sampling without replacement",
        };
      }
    }
    return unsupportedClarification(
      "unsupported-domain",
      "uqs.intent.unsupported-probability",
      "Unsupported probability method",
      "probability",
      "Probability calculation",
      "Calculate a probability",
      "Recognize the probability request and route only P(A|B) Bayes questions with explicit probabilities to the admitted Bayes relation; other probability models remain unsupported.",
      "probability keyword outside Bayes posterior profile",
      {
        capability: "general probability distribution calculation",
        code: "unsupported-domain-capability",
        message: "General probability distribution calculations (distributions, expectation rules, combinatorics beyond the admitted nCr/nPr calculator functions) are not implemented in this round. Explicit Bayes posterior questions using P(A), P(B|A) and P(B|not A) are supported.",
      },
    );
  }
  return null;
}

function formulaClassification(profiles: readonly FormulaProfile[], matchedRule: string): IntentClassification {
  const primary = profiles[0];
  const intentLabels = profiles.map((profile) => profile.objectiveLabel);
  return {
    match: {
      kind: "formula",
      intentId: profiles.length === 1 ? primary.formulaId : `uqs.intent.multi-${profiles.map((profile) => profile.id).join("+")}`,
      label: profiles.length === 1 ? primary.objectiveLabel : intentLabels.join(" + "),
      subject: primary.subject,
      topic: profiles.length === 1 ? primary.topic : "Multiple statistical measures",
      objective: profiles.length === 1 ? primary.objectiveLabel : `Compute ${intentLabels.join(", ")}`,
      methodSummary: `Select admitted formula knowledge record${profiles.length === 1 ? ` ${primary.formulaId}` : `s (${profiles.map((profile) => profile.formulaId).join(", ")})`}, extract and validate quantities, then route to the admitted engine.`,
      matchedRule,
    },
    operations: profiles.map((profile) => ({ kind: "formula", formulaId: profile.formulaId, values: {} })),
    profiles: [...profiles],
    assumptions: [],
  };
}

function matchFormulaProfiles(text: string): { profiles: FormulaProfile[]; matchedRule: string } | null {
  const lower = normalizedLower(text);
  const matches = FORMULA_PROFILES.map((profile, order) => ({ profile, order, ...profileMatches(profile, lower) })).filter((entry) => entry.matched);
  if (!matches.length) return null;
  matches.sort((left, right) => right.score - left.score || left.order - right.order);
  const top = matches[0];
  const statsMultiIds = new Set([
    "stats.arithmetic-mean", "stats.median", "stats.range", "stats.sample-variance", "stats.population-variance",
    "stats.sample-standard-deviation", "stats.population-standard-deviation",
  ]);
  if (statsMultiIds.has(top.profile.id)) {
    const statsMatches = matches.filter((entry) => statsMultiIds.has(entry.profile.id) && entry.profile.id !== top.profile.id);
    const selected = [top];
    for (const candidate of statsMatches) {
      const already = selected.some((entry) => entry.profile.id === candidate.profile.id);
      if (!already) selected.push(candidate);
    }
    const ordered = [...selected].sort((left, right) => left.order - right.order);
    if (ordered.length > 1) {
      return { profiles: ordered.map((entry) => entry.profile), matchedRule: `deterministic keyword profiles: ${ordered.map((entry) => entry.profile.id).join(", ")}` };
    }
  }
  return { profiles: [top.profile], matchedRule: `deterministic keyword profile: ${top.profile.id} (score ${top.score})` };
}

function classifyAuto(normalizedQuestion: string): IntentClassification {
  const text = normalizedQuestion.trim();
  const lower = normalizedLower(text);
  const vertex = /\b(?:find|calculate|determine)\s+(?:the\s+)?vertex\s+(?:of\s+)?(?:(?:f\s*\(\s*([a-z])\s*\)|y)\s*=\s*)?(.+?)[?.!]*$/i.exec(text);
  if (vertex) {
    const expression = sanitizeSymbolicExpression(vertex[2]);
    const variable = vertex[1] ?? inferSymbolicVariable(expression);
    if (variable && looksLikeSymbolicExpression(expression)) return symbolicClassification(
      { kind: "symbolic", operation: "vertex", expression, variable }, "uqs.intent.quadratic-vertex",
      "Quadratic vertex", "Quadratic functions", "Find the vertex of " + expression, "explicit vertex request",
    );
  }
  const eventProbability = interpretEventProbability(text);
  if (eventProbability) {
    if ("clarification" in eventProbability) return clarification("uqs.intent.event-probability-input", "probability", "Event probability", "Determine the requested probability", "missing or inconsistent event relationship", [eventProbability.clarification]);
    return {
      match: { kind: "evaluate", intentId: "uqs.intent.event-probability", label: "Event probability", subject: "probability", topic: "Event algebra", objective: "Compute the requested event probability", methodSummary: eventProbability.method, matchedRule: "explicit event probabilities and relationships" },
      operations: [{ kind: "evaluate-expression", expression: eventProbability.expression }], assumptions: eventProbability.assumptions,
    };
  }
  if (/\bweighted (?:average|mean)\b/i.test(text)) {
    const lists = /\bvalues?\s*[:=]?\s*([-+\d.,\s]+?)\s+with\s+weights?\s*[:=]?\s*([-+\d.,\s]+)\s*[?.!]?$/.exec(text);
    if (lists) {
      const values = lists[1].split(",").map((v) => Number(v.trim()));
      const weights = lists[2].split(",").map((v) => Number(v.trim()));
      if (values.length >= 2 && values.length <= 30 && values.length === weights.length &&
          values.every(Number.isFinite) && weights.every((w) => Number.isFinite(w) && w >= 0) && weights.some((w) => w > 0))
        return {
          match: { kind: "evaluate", intentId: "uqs.intent.weighted-mean", label: "Weighted mean", subject: "statistics", topic: "Weighted mean", objective: "Compute the weighted mean", methodSummary: "Sum each value times its weight and divide by the total weight.", matchedRule: "paired value and weight lists" },
          operations: [{ kind: "formula", formulaId: "math.weighted-mean", values: { values, weights } }], assumptions: [],
        };
      return clarification("uqs.intent.weighted-mean-input", "statistics", "Weighted mean", "Compute the weighted mean", "invalid paired lists", ["Provide equally sized value and nonnegative weight lists with positive total weight."]);
    }
    const pairs = [...text.matchAll(/([-+]?\d+(?:\.\d+)?)\s*(?:\(\s*weight(?:ed)?\s*[:=]?\s*|(?:with|at)\s+(?:a\s+)?weight(?:\s+of)?\s*[:=]?\s*)(\d+(?:\.\d+)?)\s*%\s*\)?/gi)];
    if (pairs.length >= 2 && pairs.length <= 30) {
      const values = pairs.map((pair) => Number(pair[1]));
      const weights = pairs.map((pair) => Number(pair[2]));
      if (weights.some((weight) => weight > 0)) return {
        match: { kind: "evaluate", intentId: "uqs.intent.weighted-mean", label: "Weighted mean", subject: "statistics", topic: "Weighted mean", objective: "Compute the weighted mean", methodSummary: "Sum each value times its weight and divide by the total weight.", matchedRule: "explicit value-weight pairs" },
        operations: [{ kind: "formula", formulaId: "math.weighted-mean", values: { values, weights } }],
        assumptions: ["Percentage weights are relative weights normalized by their total."],
      };
    }
  }
  const sequence = interpretFiniteAggregate(text) ?? interpretSequence(text);
  if (sequence) {
    if ("clarification" in sequence) return clarification("uqs.intent.sequence-input", "mathematics", "Sequences and series", "Determine the sequence", "sequence assumptions require clarification", [sequence.clarification]);
    return {
      match: { kind: "evaluate", intentId: "uqs.intent.sequence", label: "Sequence or series", subject: "mathematics", topic: "Sequences and series", objective: "Evaluate the requested term or sum", methodSummary: sequence.method, matchedRule: "constant difference or ratio in explicit terms" },
      operations: [{ kind: "evaluate-expression", expression: sequence.expression }], assumptions: sequence.assumptions,
    };
  }
  const professional = interpretProfessionalQuestion(text);
  if (professional) {
    if ("clarification" in professional) return clarification("uqs.intent.professional-input", "mathematics", "Professional calculation", "Determine the requested quantity", "missing or incompatible inputs", [professional.clarification]);
    return {
      match: { kind: "evaluate", intentId: "uqs.intent.professional-expression", label: "Professional calculation", subject: "mathematics", topic: "Applied mathematics", objective: "Calculate the requested quantity", methodSummary: professional.method, matchedRule: "explicit quantities and stated mathematical model" },
      operations: [{ kind: "evaluate-expression", expression: professional.expression, ...(professional.unit ? { unit: professional.unit } : {}) }], assumptions: professional.assumptions,
    };
  }
  const numericExpression = (expression: string, method: string): IntentClassification => ({
    match: { kind: "evaluate", intentId: "uqs.intent.explicit-numeric-method", label: method, subject: "mathematics", topic: method, objective: `Evaluate ${expression}`, methodSummary: `Evaluate the supplied ${method.toLowerCase()} using the scientific expression engine.`, matchedRule: "explicit numeric mathematical method" },
    operations: [{ kind: "evaluate-expression", expression }], assumptions: [],
  });
  // A named expression with a fully numeric right-hand side is an evaluation,
  // even when its label contains symbols such as Delta or a_n.
  const namedExpression = /^(?:evaluate|calculate|compute)\s+(?=[^=\n]{0,120}\b(?:expression|formula)\b)[^=\n]{1,120}=\s*(.+?)[?.]?$/i.exec(text);
  if (namedExpression) {
    const expression = normalizeExpressionNotation(namedExpression[1]);
    if (isPureMathCandidate(expression) && !extractVariables(expression).length)
      return numericExpression(expression, "Supplied expression");
  }
  const suppliedFormula = /\busing\s+[A-Za-z]\s*=\s*(.+?)[?.!]*$/i.exec(text);
  if (suppliedFormula) {
    const expression = normalizeExpressionNotation(suppliedFormula[1]);
    if (isPureMathCandidate(expression) && !extractVariables(expression).length)
      return numericExpression(expression, "Supplied formula");
  }
  const logBase = /^(?:evaluate|calculate|compute|find)\s+(?:the\s+)?log(?:arithm)?\s+base\s+([-+]?\d+(?:\.\d+)?)\s+of\s+([-+]?\d+(?:\.\d+)?)[?.!]*$/i.exec(text);
  if (logBase) return numericExpression(`logbase(${logBase[2]},${logBase[1]})`, "Logarithm");
  const root = /^(?:evaluate|calculate|compute|find)\s+(?:the\s+)?(?:real\s+)?(cube|square)\s+root\s+of\s+([-+]?\d+(?:\.\d+)?)[?.!]*$/i.exec(text);
  if (root) return numericExpression(`${root[1].toLowerCase() === "cube" ? "cbrt" : "sqrt"}(${root[2]})`, "Real root");
  const counting = /^(?:evaluate|calculate|compute|find)\s+(?:the\s+)?(?:(?:binomial coefficient|permutation|combination)\s+)?(?:C\(\s*(\d+)\s*,\s*(\d+)\s*\)|(\d+)\s*([PC])\s*(\d+))[?.!]*$/i.exec(text);
  if (counting) {
    const n = counting[1] ?? counting[3], r = counting[2] ?? counting[5];
    const fn = counting[4]?.toUpperCase() === "P" ? "npr" : "ncr";
    return numericExpression(`${fn}(${n},${r})`, "Combinatorics");
  }
  const perimeterFormula = /\bperimeter\b.*\busing\s+[A-Za-z]\s*=\s*(.+?)[?.!]*$/i.exec(text);
  if (perimeterFormula) {
    const expression = normalizeExpressionNotation(perimeterFormula[1]);
    if (isPureMathCandidate(expression) && !extractVariables(expression).length) return numericExpression(expression, "Supplied formula");
  }
  // Explicit numeric sets are common in textbook questions. Keep the values
  // together instead of treating each number as a separate scalar quantity.
  const dataSet = /[\[{]([\s\d.,+\-−]+)[\]}]/.exec(text.replace(/\\([{}])/g, "$1"));
  if (dataSet && /\b(?:mean|median|range|variance|standard deviation)\b/i.test(text) && !/\bmode\b/i.test(text)) {
    const parts = dataSet[1].split(",").map((part) => part.trim().replace(/−/g, "-"));
    const values = parts.map(Number);
    const sample = /\bsample\b/i.test(text), population = /\bpopulation\b/i.test(text);
    const ids = [
      ...(/\bmean\b/i.test(text) ? ["stats.arithmetic-mean"] : []),
      ...(/\bmedian\b/i.test(text) ? ["stats.median"] : []),
      ...(/\brange\b/i.test(text) ? ["stats.range"] : []),
      ...(/\bvariance\b/i.test(text) && (sample || population) ? [sample ? "stats.sample-variance" : "stats.population-variance"] : []),
      ...(/\bstandard deviation\b/i.test(text) && (sample || population) ? [sample ? "stats.sample-standard-deviation" : "stats.population-standard-deviation"] : []),
    ];
    const dispersion = /\b(?:variance|standard deviation)\b/i.test(text);
    if (ids.length && !(sample && population) && (!dispersion || sample || population) &&
        parts.every((part) => /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(part)) &&
        values.length <= 1000 && values.every(Number.isFinite)) {
      return {
        match: { kind: "evaluate", intentId: "uqs.intent.explicit-statistical-data", label: "Descriptive statistics", subject: "statistics", topic: "Descriptive statistics", objective: "Compute the requested statistics for the supplied data", methodSummary: "Apply the corresponding descriptive-statistics formulas to the explicit data set.", matchedRule: "explicit numeric data set" },
        operations: ids.map((formulaId) => ({ kind: "formula", formulaId, values: { values } })),
        assumptions: [], mathematicalDomain: "finite numerical data set",
      };
    }
  }
  const line = /^(?:find|calculate|determine)\s+(?:the\s+)?(tangent|normal)\s+line\s+(?:to|of)\s+(?:y\s*=\s*)?(.+?)\s+at\s+([a-z])\s*=\s*([^?]+?)[?.!]*$/i.exec(text);
  if (line) {
    const expression = sanitizeSymbolicExpression(line[2]);
    return symbolicClassification(
      { kind: "symbolic", operation: line[1].toLowerCase() === "tangent" ? "tangent-line" : "normal-line", expression, variable: line[3], point: line[4] },
      "uqs.intent.calculus-line", "Tangent or normal line", "Differential calculus",
      `Find the ${line[1]} line to ${expression} at ${line[3]} = ${line[4]}`, "explicit line and point",
    );
  }
  const trigEquation = /^solve\s+(sin|cos|tan)\s*\(\s*([a-z])\s*\)\s*=\s*([^\s,]+)(?:\s+(?:for\s+\2\s+)?(?:on|in|over)\s*([\[(])\s*([^,]+),\s*([^\])]+)\s*([\])]))?\s*(degrees?|radians?|gradians?|deg|rad|grad)?[?.!]*$/i.exec(text);
  if (trigEquation) {
    const [, fn, variable, target, leftBracket, lowerBound, upperBound, rightBracket, unitText] = trigEquation;
    if (leftBracket && (leftBracket !== "[" || rightBracket !== "]")) {
      return clarification("uqs.intent.trig-interval", "mathematics", "Trigonometric equations", "Determine interval solutions", "open interval not supported", ["Use a closed interval [lower, upper] for this bounded solver."]);
    }
    const unit = /^(?:rad)/i.test(unitText ?? "") || (!unitText && /π|\bpi\b/i.test(`${lowerBound ?? ""} ${upperBound ?? ""}`)) ? "RAD" : /^grad/i.test(unitText ?? "") ? "GRAD" : "DEG";
    return symbolicClassification(
      { kind: "symbolic", operation: "trig-equation", expression: `${fn}(${variable}) = ${target}`, variable, angleUnit: unit, ...(lowerBound ? { lower: lowerBound, upper: upperBound } : {}) },
      "uqs.intent.trig-equation", "Trigonometric equation", "Trigonometry",
      `Solve ${text}`, "single trigonometric function with optional closed interval",
    );
  }
  if (/\b(?:binomial|poisson)\b/i.test(text) && /\bprobabilit(?:y|ies)\b/i.test(text) && /\bexactly\s+\d+\s+(?:success(?:es)?|events?|arrivals?|occurrences?)\b/i.test(text)) {
    const distribution = detectDomainUnsupported(text, lower);
    if (distribution) return distribution;
  }
  const absoluteEquation = /^(?:solve\s+(?:for\s+[a-z]\s*:\s*)?)?(?:(?:abs|absolute\s+value)\s*\(([^()]+)\)|\|([^|]+)\|)\s*=\s*(-?\d+(?:\.\d+)?)\s*(?:(?:over|in)\s+(?:the\s+)?real\s+numbers?)?[?.!]*$/i.exec(text);
  if (absoluteEquation) {
    const target = Number(absoluteEquation[3]);
    if (target < 0) return {
      ...symbolicClassification({ kind: "symbolic", operation: "solve", expression: "1 = 0", variable: "x" },
        "uqs.intent.absolute-equation-empty", "Absolute value equation", "Absolute value equations",
        "Determine the real solution set", "absolute value cannot equal a negative number"),
      assumptions: ["A real absolute value is nonnegative; the requested negative target is impossible."],
    };
    const expression = normalizeExpressionNotation(absoluteEquation[1] ?? absoluteEquation[2]);
    return equationClassification(`(${expression})^2 = ${target * target}`, extractVariables(expression)[0], "absolute-value equation converted to equivalent two-branch quadratic");
  }
  const realDomainSuffix = /\s+(?:over|in)\s+(?:the\s+)?real\s+numbers?\s*[?.!]*$/i;
  if (realDomainSuffix.test(text) && /\bln\s*\(/i.test(text)) {
    const expression = text.replace(/^(?:evaluate|calculate|compute)\s+/i, "").replace(realDomainSuffix, "").trim();
    if (/^ln\s*\(/i.test(expression)) {
      return {
        match: { kind: "evaluate", intentId: "uqs.intent.real-log-domain", label: "Real logarithm", subject: "mathematics", topic: "Logarithms", objective: `Evaluate ${expression} over the real numbers`, methodSummary: "Evaluate with the real logarithm domain restriction x > 0.", matchedRule: "explicit real-domain logarithm" },
        operations: [{ kind: "evaluate-expression", expression }], assumptions: ["The natural logarithm is defined over the real numbers only for positive arguments."], mathematicalDomain: "real logarithm domain x > 0",
      };
    }
  }
  const symbolic = classifySymbolicRequest(text);
  if (symbolic) return symbolic;
  const multipart = extractMultipartClassification(text);
  if (multipart) return multipart;
  const decimal = classifyDecimalRequest(text);
  if (decimal) return decimal;
  const conversion = extractConversionClassification(text, lower);
  if (conversion) return conversion;
  const substitution = extractSubstitutionClassification(text);
  if (substitution) return substitution;
  const matrix = extractMatrixClassification(text, lower);
  if (matrix) return matrix;
  const vector = extractVectorClassification(text, lower);
  if (vector) return vector;
  if (phrasePresent(lower, "complex") || phrasePresent(lower, "imaginary")) {
    const complexPrompt = text.replace(/\s+(?:over|in)\s+(?:the\s+)?complex\s+numbers?\s*[?.!]*$/i, "");
    const complexEquation = extractEquationCandidate(complexPrompt);
    if (complexEquation) return equationClassification(complexEquation.equation, complexEquation.variable, "complex-domain equation request");
  }
  const realLogEquation = /^(?:solve\s+)?ln\s*\(([^()]+)\)\s*=\s*0\s+(?:over|in)\s+(?:the\s+)?real\s+numbers?\s*[?.!]*$/i.exec(text);
  if (realLogEquation) {
    const argument = normalizeExpressionNotation(realLogEquation[1]);
    return equationClassification(`${argument} = 1`, extractVariables(argument)[0], "natural logarithm is zero exactly when its positive argument is one");
  }
  const complex = extractComplexClassification(text, lower);
  if (complex) return complex;

  const systemExplicit = phrasePresent(lower, "system") || phrasePresent(lower, "simultaneous");
  if (systemExplicit) {
    const system = extractSystemEquations(text);
    if (system) {
      return {
        match: {
          kind: "solve-system",
          intentId: "uqs.intent.simultaneous-linear-system",
          label: "Simultaneous linear equations",
          subject: "mathematics",
          topic: "Systems of linear equations",
          objective: `Solve the ${system.equations.length} simultaneous linear equations`,
          methodSummary: "Normalize the equations and route them to the admitted exact-rational simultaneous linear solver.",
          matchedRule: "explicit system/simultaneous keyword",
        },
        operations: [{ kind: "solve-system", equations: system.equations.join("; "), variables: system.variables }],
        assumptions: [],
        equations: system.equations,
        requestedUnknowns: system.variables,
        mathematicalDomain: "simultaneous linear equations in 2–4 variables",
      };
    }
    return clarification(
      "uqs.intent.system-missing-equations",
      "mathematics",
      "Systems of linear equations",
      "Parse a system of equations",
      "system keyword without two valid equations",
      ["Provide two or more linear equations separated by semicolons or new lines, for example: 2x + y = 5; x - y = 1."],
    );
  }

  const looksProbabilityP = /\bP\s*\(/i.test(text);
  if (!looksProbabilityP && (text.match(/=/g) ?? []).length >= 2) {
    const system = extractSystemEquations(text);
    if (system) {
      return {
        match: {
          kind: "solve-system",
          intentId: "uqs.intent.simultaneous-linear-system",
          label: "Simultaneous linear equations",
          subject: "mathematics",
          topic: "Systems of linear equations",
          objective: `Solve the ${system.equations.length} simultaneous linear equations`,
          methodSummary: "Normalize the equations and route them to the admitted exact-rational simultaneous linear solver.",
          matchedRule: "multiple equations detected",
        },
        operations: [{ kind: "solve-system", equations: system.equations.join("; "), variables: system.variables }],
        assumptions: [],
        equations: system.equations,
        requestedUnknowns: system.variables,
        mathematicalDomain: "simultaneous linear equations in 2–4 variables",
      };
    }
  }

  const explicitSolveCommand = /\b(?:solve|find\s+(?:both\s+|all\s+)?(?:the\s+)?(?:real\s+)?(?:roots?|solutions?)|find\s+x|determine\s+x|find\s+(?:the\s+)?unknown)\b/i.test(text);
  if (explicitSolveCommand) {
    const equation = extractEquationCandidate(text);
    if (equation) {
      if (/\/\s*(?:\([^)]*[a-zA-Z]|[a-zA-Z])/.test(equation.equation)) {
        return symbolicClassification(
          { kind: "symbolic", operation: "solve", expression: equation.equation, variable: equation.variable },
          "uqs.intent.rational-equation", "Rational equation", "Symbolic algebra",
          `Solve ${equation.equation} on its original domain`, "variable denominator in equation",
        );
      }
      return equationClassification(equation.equation, equation.variable, "explicit solve/roots equation command");
    }
  }

  const dispersionAmbiguity = detectDispersionAmbiguity(text, lower);
  if (dispersionAmbiguity) return dispersionAmbiguity;

  const profileMatch = matchFormulaProfiles(text);
  if (profileMatch) return formulaClassification(profileMatch.profiles, profileMatch.matchedRule);

  const equation = extractEquationCandidate(text);
  if (equation) return equationClassification(equation.equation, equation.variable, "single equation with an equals sign");

  const candidate = strippedCandidate(text);
  if (isPureMathCandidate(candidate)) {
    return {
      match: {
        kind: "evaluate",
        intentId: "uqs.intent.evaluate-expression",
        label: "Arithmetic or scientific expression",
        subject: "mathematics",
        topic: "Direct expression evaluation",
        objective: `Evaluate ${candidate}`,
        methodSummary: "Route the normalized expression to the admitted scientific-expression engine and apply the separate bounded arithmetic checker where applicable.",
        matchedRule: "normalized pure arithmetic/scientific expression",
      },
      operations: [{ kind: "evaluate-expression", expression: candidate }],
      assumptions: [],
      mathematicalDomain: "real-valued numeric expression evaluation",
    };
  }

  const domainUnsupported = detectDomainUnsupported(text, lower);
  if (domainUnsupported) return domainUnsupported;

  const unsupported: UnsupportedCapability = {
    capability: "unmatched free-text question",
    code: "unsupported-question-domain",
    message: "The question does not match an admitted formula profile, equation form, matrix/vector operation, complex expression, unit conversion, or direct arithmetic expression. No result is guessed; rephrase with explicit quantities, or use one of the admitted experiences.",
  };
  return unsupportedClarification(
    "unsupported-domain",
    "uqs.intent.unmatched-question",
    "Question not matched",
    "unknown",
    "Unclassified question",
    "Identify a supported mathematical method",
    "Apply deterministic bounded classification; refuse to fabricate a method or answer when no admitted engine applies.",
    "no deterministic rule matched",
    unsupported,
  );
}

function equationClassification(equation: string, variable: string | undefined, matchedRule: string): IntentClassification {
  return {
    match: {
      kind: "solve-equation",
      intentId: "uqs.intent.solve-equation",
      label: variable ? `Solve equation for ${variable}` : "Solve equation",
      subject: "mathematics",
      topic: "Linear and quadratic equations",
      objective: `Solve ${equation}`,
      methodSummary: "Normalize the equation into a polynomial, solve exact rational roots up to degree 2, and verify by substitution.",
      matchedRule,
    },
    operations: [{ kind: "solve-equation", equation, variable }],
    assumptions: [],
    equations: [equation],
    requestedUnknowns: variable ? [variable] : undefined,
    mathematicalDomain: "real or complex roots of degree ≤ 2 polynomial equations",
  };
}

function classifyForced(normalizedQuestion: string, override: string): IntentClassification | null {
  const text = normalizedQuestion.trim();
  const lower = normalizedLower(text);
  if (override === "expression") {
    const candidate = strippedCandidate(text);
    if (!isPureMathCandidate(candidate)) return null;
    return {
      match: {
        kind: "evaluate",
        intentId: "uqs.intent.evaluate-expression",
        label: "Arithmetic or scientific expression",
        subject: "mathematics",
        topic: "Direct expression evaluation",
        objective: `Evaluate ${candidate}`,
        methodSummary: "User selected expression interpretation; route to the admitted scientific-expression engine.",
        matchedRule: "user interpretation override: expression",
      },
      operations: [{ kind: "evaluate-expression", expression: candidate }],
      assumptions: [],
      mathematicalDomain: "real-valued numeric expression evaluation",
    };
  }
  if (override === "equation") {
    const equation = extractEquationCandidate(text);
    if (!equation) return null;
    return equationClassification(equation.equation, equation.variable, "user interpretation override: equation");
  }
  if (override === "system") {
    const system = extractSystemEquations(text);
    if (!system) return null;
    return {
      match: {
        kind: "solve-system",
        intentId: "uqs.intent.simultaneous-linear-system",
        label: "Simultaneous linear equations",
        subject: "mathematics",
        topic: "Systems of linear equations",
        objective: `Solve the ${system.equations.length} simultaneous linear equations`,
        methodSummary: "User selected system interpretation; route to the admitted exact-rational simultaneous solver.",
        matchedRule: "user interpretation override: system",
      },
      operations: [{ kind: "solve-system", equations: system.equations.join("; "), variables: system.variables }],
      assumptions: [],
      equations: system.equations,
      requestedUnknowns: system.variables,
      mathematicalDomain: "simultaneous linear equations in 2–4 variables",
    };
  }
  if (override === "complex") {
    let candidate = strippedCandidate(text);
    candidate = candidate.replace(/^(?:complex\s+(?:arithmetic|numbers?|expression)?)\s*[:,-]?\s*/i, "").trim();
    if (!isPureMathCandidate(candidate)) return null;
    return {
      match: {
        kind: "complex",
        intentId: "uqs.intent.complex-expression",
        label: "Complex arithmetic",
        subject: "mathematics",
        topic: "Complex numbers",
        objective: "Evaluate the complex arithmetic expression",
        methodSummary: "User selected complex interpretation; route to the admitted complex engine.",
        matchedRule: "user interpretation override: complex",
      },
      operations: [{ kind: "complex", expression: candidate }],
      assumptions: [],
      mathematicalDomain: "complex arithmetic in rectangular and polar form",
    };
  }
  if (override === "matrix") {
    const forced = extractMatrixClassification(text, lower);
    if (forced && forced.match.kind === "matrix") return forced;
    return null;
  }
  if (override === "vector") {
    const forced = extractVectorClassification(text, lower);
    if (forced && forced.match.kind === "vector") return forced;
    return null;
  }
  if (override === "conversion") {
    const forced = extractConversionClassification(text, lower);
    if (forced && forced.match.kind === "conversion") return forced;
    return null;
  }
  if (override === "formula") {
    const match = matchFormulaProfiles(text);
    if (!match) return null;
    return formulaClassification(match.profiles, `user interpretation override: formula / ${match.matchedRule}`);
  }
  if (override === "decimal") {
    return classifyDecimalRequest(text, true);
  }
  if (override === "symbolic") {
    return classifySymbolicRequest(text, true);
  }
  return null;
}

export function classifyQuestion(normalizedQuestion: string, options: { override?: string } = {}): IntentClassification {
  const override = options.override ?? "auto";
  if (override !== "auto") {
    const forced = classifyForced(normalizedQuestion, override);
    if (forced) return forced;
    return clarification(
      `uqs.intent.override-failed-${override}`,
      "unknown",
      "Interpretation override",
      `Interpret as ${override}`,
      `user interpretation override: ${override} did not produce valid ${override} input`,
      [`The question could not be parsed as ${override} input. Review/correct the detected interpretation or rephrase with explicit ${override} notation.`],
    );
  }
  return classifyAuto(normalizedQuestion);
}

export function normalizeForClassification(question: string): string {
  return normalizeQuestionText(question);
}
