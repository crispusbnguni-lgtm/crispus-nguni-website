import { UQS_LIMITS, type UnsupportedCapability } from "./contracts.ts";

export class NotationError extends Error {
  code: "unsupported-latex" | "latex-depth" | "unbalanced-latex" | "unsupported-notation";
  constructor(code: NotationError["code"], message: string) {
    super(message);
    this.name = "NotationError";
    this.code = code;
  }
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁻": "-", "⁺": "+",
};

const VULGAR_FRACTIONS: Record<string, string> = {
  "½": "(1/2)", "⅓": "(1/3)", "⅔": "(2/3)", "¼": "(1/4)", "¾": "(3/4)",
  "⅕": "(1/5)", "⅖": "(2/5)", "⅗": "(3/5)", "⅘": "(4/5)", "⅙": "(1/6)", "⅚": "(5/6)",
  "⅛": "(1/8)", "⅜": "(3/8)", "⅝": "(5/8)", "⅞": "(7/8)",
};

const SAFETY_PATTERNS: readonly { pattern: RegExp; reason: string }[] = [
  { pattern: /\beval\s*\(/i, reason: "JavaScript eval-style calls" },
  { pattern: /\bnew\s+function\b/i, reason: "dynamic Function construction" },
  { pattern: /\bfunction\s*\(/, reason: "function expressions" },
  { pattern: /(?:__proto__|prototype\s*\[|constructor\s*\[)/i, reason: "prototype manipulation" },
  { pattern: /\b(?:process\s*\.|process\.binding|child_process|globalThis|XMLHttpRequest|setTimeout\s*\(|setInterval\s*\()/i, reason: "runtime or host access" },
  { pattern: /\b(?:require|import)\s*\(/i, reason: "module loading calls" },
  { pattern: /\bwhile\s*\(\s*(?:true|1|!0)\s*\)/i, reason: "unbounded loop patterns" },
  { pattern: /<\s*script\b/i, reason: "script markup" },
  { pattern: /javascript\s*:/i, reason: "script URLs" },
  { pattern: /\$\{/, reason: "template interpolation" },
  { pattern: /\\write18|\\input\s*\{|\\include\s*\{/, reason: "unsafe TeX file directives" },
  { pattern: /(?:^|[^A-Za-z])\bwindow\s*(?:\[|\.)|\bdocument\s*\.\s*(?:cookie|write|location)/i, reason: "browser host access" },
];

export function detectUnsafeQuestion(question: string): UnsupportedCapability | null {
  if (question.includes("\u0000")) {
    return {
      capability: "input-safety-boundary",
      code: "unsafe-input",
      message: "Null bytes are not accepted in questions.",
    };
  }
  for (const { pattern, reason } of SAFETY_PATTERNS) {
    if (pattern.test(question)) {
      return {
        capability: "input-safety-boundary",
        code: "unsafe-input",
        message: `The question contains ${reason}, which are outside the bounded, non-executable input contract.`,
      };
    }
  }
  return null;
}

function readBraceGroup(source: string, start: number, depth: number): { content: string; next: number } {
  if (depth > UQS_LIMITS.maxLatexDepth) throw new NotationError("latex-depth", `LaTeX nesting is limited to ${UQS_LIMITS.maxLatexDepth} levels.`);
  if (source[start] !== "{") throw new NotationError("unbalanced-latex", "Expected a braced LaTeX argument.");
  let level = 0;
  for (let index = start; index < source.length; index++) {
    const character = source[index];
    if (character === "\\") { index++; continue; }
    if (character === "{") level++;
    else if (character === "}") {
      level--;
      if (level === 0) return { content: source.slice(start + 1, index), next: index + 1 };
    }
  }
  throw new NotationError("unbalanced-latex", "Unbalanced braces in supported LaTeX notation.");
}

function readOptionalBracket(source: string, start: number): { content: string; next: number } | null {
  let level = 0;
  for (let index = start; index < source.length; index++) {
    const character = source[index];
    if (character === "{") level++;
    else if (character === "}") level--;
    else if (character === "[" && level === 0) return readBracketGroup(source, start);
  }
  return null;
}

function readBracketGroup(source: string, start: number): { content: string; next: number } {
  let level = 0;
  for (let index = start; index < source.length; index++) {
    const character = source[index];
    if (character === "{") level++;
    else if (character === "}") level--;
    else if (character === "[" && level === 0) {
      let bracketLevel = 0;
      for (let inner = index; inner < source.length; inner++) {
        if (source[inner] === "[") bracketLevel++;
        else if (source[inner] === "]") {
          bracketLevel--;
          if (bracketLevel === 0) return { content: source.slice(index + 1, inner), next: inner + 1 };
        }
      }
      throw new NotationError("unbalanced-latex", "Unbalanced brackets in supported LaTeX notation.");
    }
  }
  throw new NotationError("unbalanced-latex", "Unbalanced brackets in supported LaTeX notation.");
}

function readArgument(source: string, start: number, depth: number): { content: string; next: number } {
  let cursor = start;
  while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
  if (source[cursor] === "{") return readBraceGroup(source, cursor, depth + 1);
  if (cursor < source.length) return { content: source[cursor], next: cursor + 1 };
  throw new NotationError("unbalanced-latex", "A LaTeX command is missing its argument.");
}

const SIMPLE_COMMANDS: Record<string, string> = {
  cdot: "*", times: "*", div: "/", pi: "π", le: "<=", leq: "<=", ge: ">=", geq: ">=",
  ne: "!=", neq: "!=", lt: "<", gt: ">", pm: "±", mp: "∓", infty: "∞", cap: "∩", cup: "∪",
  left: "", right: "", dots: "...", ldots: "...", quad: " ", qquad: " ", ",": " ", ";": " ", ":": " ", "!": " ", " ": " ",
  "\\": " ", "%": "%", "{": "{", "}": "}",
};

const FUNCTION_COMMANDS = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "log", "ln", "exp", "abs", "det"]);

function convertLatexSegment(source: string, depth: number): string {
  if (depth > UQS_LIMITS.maxLatexDepth) throw new NotationError("latex-depth", `LaTeX nesting is limited to ${UQS_LIMITS.maxLatexDepth} levels.`);
  let output = "";
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character !== "\\") {
      if (character === "{") {
        const group = readBraceGroup(source, index, depth + 1);
        output += `(${convertLatexSegment(group.content, depth + 1)})`;
        index = group.next;
        continue;
      }
      if (character === "}") throw new NotationError("unbalanced-latex", "Unexpected closing brace in LaTeX notation.");
      output += character;
      index++;
      continue;
    }
    if (index + 1 >= source.length) throw new NotationError("unbalanced-latex", "A trailing backslash is not valid LaTeX.");
    if (!/[A-Za-z]/.test(source[index + 1])) {
      const symbol = source[index + 1];
      if (symbol in SIMPLE_COMMANDS) output += SIMPLE_COMMANDS[symbol];
      else if (symbol === "\\") output += " ";
      else throw new NotationError("unsupported-latex", `The LaTeX escape \\${symbol} is not supported.`);
      index += 2;
      continue;
    }
    let end = index + 1;
    while (end < source.length && /[A-Za-z]/.test(source[end])) end++;
    const command = source.slice(index + 1, end);
    if (command === "frac" || command === "dfrac" || command === "tfrac") {
      const numerator = readArgument(source, end, depth + 1);
      const denominator = readArgument(source, numerator.next, depth + 1);
      output += `((${convertLatexSegment(numerator.content, depth + 1)})/(${convertLatexSegment(denominator.content, depth + 1)}))`;
      index = denominator.next;
      continue;
    }
    if (command === "sqrt") {
      let cursor = end;
      while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
      let degree: string | null = null;
      if (source[cursor] === "[") {
        const bracket = readOptionalBracket(source, cursor);
        if (bracket) { degree = convertLatexSegment(bracket.content, depth + 1); cursor = bracket.next; }
      }
      const argument = readArgument(source, cursor, depth + 1);
      const inner = convertLatexSegment(argument.content, depth + 1);
      output += degree ? `nroot(${inner},${degree})` : `sqrt(${inner})`;
      index = argument.next;
      continue;
    }
    if (command === "text" || command === "mathrm" || command === "mathbf" || command === "boldsymbol" || command === "operatorname") {
      const argument = readArgument(source, end, depth + 1);
      output += convertLatexSegment(argument.content, depth + 1);
      index = argument.next;
      continue;
    }
    if (command === "begin" || command === "end") {
      throw new NotationError("unsupported-latex", "LaTeX environments are not supported in the bounded notation converter.");
    }
    if (command in SIMPLE_COMMANDS) {
      output += SIMPLE_COMMANDS[command];
      index = end;
      continue;
    }
    if (FUNCTION_COMMANDS.has(command)) {
      let cursor = end;
      while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
      if (source[cursor] === "{") {
        const argument = readBraceGroup(source, cursor, depth + 1);
        output += `${command}(${convertLatexSegment(argument.content, depth + 1)})`;
        index = argument.next;
        continue;
      }
      output += command;
      index = end;
      continue;
    }
    throw new NotationError("unsupported-latex", `The LaTeX command \\${command} is not supported by the bounded converter.`);
  }
  return output;
}

export function convertSupportedLatex(source: string): string {
  let text = source.trim();
  if (!text.includes("\\") && !text.includes("$")) return text;
  // Admit bounded numeric matrix environments, preserving row and column order.
  text = text.replace(/\\begin\{(p?b?matrix)\}([\s\S]*?)\\end\{\1\}/g, (_, _environment: string, body: string) => {
    const rows = body.trim().split(/\\\\/).map((row) => row.trim()).filter(Boolean);
    const cells = rows.map((row) => row.split("&").map((cell) => cell.trim()));
    if (!cells.length || cells.length > 6 || cells.some((row) => row.length !== cells[0].length || row.length > 6 ||
      row.some((cell) => !/^[\d\s.+\-*/^()]+$/.test(cell)))) {
      throw new NotationError("unsupported-notation", "Matrix environments require a rectangular numeric matrix of at most 6 by 6.");
    }
    return "[" + cells.map((row) => "[" + row.join(",") + "]").join(",") + "]";
  });
  // Translate bounded textbook calculus notation into the existing intent grammar.
  text = text.replace(/\\lim_\{\s*([a-z])\s*\\(?:to|rightarrow)\s*([^{}]+)\}\s*(.+)$/gi,
    (_, variable: string, point: string, expression: string) =>
      "limit of " + expression.trim() + " as " + variable + " approaches " + point.trim());
  text = text.replace(/\\int_\{([^{}]+)\}\^\{([^{}]+)\}\s*(.*?)\s*(?:\\,)?\s*d([a-z])\b/gi,
    (_, lower: string, upper: string, integrand: string, variable: string) =>
      "integrate " + integrand.trim() + " d" + variable + " from " + lower + " to " + upper);
  text = text.replace(/\\int_(-?\d+)\^(-?\d+)\s*(.*?)\s*(?:\\,)?\s*d([a-z])\b/gi,
    (_, lower: string, upper: string, integrand: string, variable: string) =>
      "integrate " + integrand.trim() + " d" + variable + " from " + lower + " to " + upper);
  text = text.replace(/\\int\s*(.*?)\s*(?:\\,)?\s*d([a-z])\b/gi,
    (_, integrand: string, variable: string) => "integrate " + integrand.trim() + " d" + variable);
  text = text.replace(/\\\(|\\\)|\\\[|\\\]|\$\$/g, " ");
  text = text.replace(/\$([^$]+)\$/g, (match, inner: string) => (/[\\^_{}]/.test(inner) ? ` ${inner} ` : match));
  if (!text.includes("\\")) return text;
  return convertLatexSegment(text, 0);
}

function convertSuperscripts(text: string): string {
  return text
    .replace(/([A-Za-z0-9)π])([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+)/g, (_, base: string, script: string) => {
      const mapped = [...script].map((character) => SUPERSCRIPT_MAP[character] ?? character).join("");
      return `${base}^${script.length > 1 ? `(${mapped})` : mapped}`;
    })
    .replace(/[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (character) => SUPERSCRIPT_MAP[character] ?? character);
}

export function normalizeQuestionText(question: string): string {
  let text = question.replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim();
  text = text.replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/≠/g, "!=");
  const angleConversion = /^convert\s+(.+?)\s*(°|degrees?|radians?|rad|gradians?|grads?)\s+to\s+(degrees?|radians?|rad|gradians?|grads?)[.!?]?$/i.exec(text);
  if (angleConversion) {
    const [, value, from, to] = angleConversion;
    const perHalfTurn = (unit: string) => /^(?:°|degrees?)$/i.test(unit) ? "180" : /^(?:rad|radians?)$/i.test(unit) ? "pi" : "200";
    text = `Evaluate (${value}) * (${perHalfTurn(to)}) / (${perHalfTurn(from)})`;
  }
  text = text.replace(/√\s*(\d+(?:\.\d+)?)/g, "sqrt($1)");
  text = text.replace(/\barcsin\b/gi, "asin").replace(/\barccos\b/gi, "acos").replace(/\barctan\b/gi, "atan");
  text = text.replace(/\b(sin|cos|tan)\s*\^\s*(\d+)\s*\(([^()]*)\)/gi, "$1($3)^$2");
  text = text.replace(/\b(sin|cos|tan)\s*\(\s*([-+]?\d+(?:\.\d+)?)\s*(?:deg(?:rees?)?|rad(?:ians?)?|grads?|gradians?)\s*\)/gi, "$1($2)");
  text = text.replace(/(\d(?:\.\d+)?)\s*°/g, "$1")
    .replace(/(\d(?:\.\d+)?)\s*(?:grad|gradians?)\s*(?=\))/gi, "$1")
    .replace(/,\s*(?:explicitly\s+in\s+|in\s+)?(?:degrees|radians|gradians|grads)\s*$/i, "");
  text = text.replace(/^calculate the (sine|cosine|tangent) of (\d+(?:\.\d+)?)\s+degrees[.!?]?$/i,
    (_, name: string, value: string) => `${({ sine: "sin", cosine: "cos", tangent: "tan" } as Record<string, string>)[name.toLowerCase()]}(${value})`);
  text = text.replace(/[−‒–—]/g, "-").replace(/[“”]/g, "\"").replace(/[‘’]/g, "'");
  text = convertSupportedLatex(text);
  text = text.replace(/\b(?:evaluate|calculate|find)\s+(?:the\s+)?(?:definite|indefinite)\s+integral\s+(?:of\s+)?integrate\b/gi, "integrate");
  for (const [fraction, replacement] of Object.entries(VULGAR_FRACTIONS)) text = text.split(fraction).join(replacement);
  text = convertSuperscripts(text);
  return text.replace(/[ ]+/g, " ").replace(/ *\n */g, "\n").trim();
}

export function normalizeExpressionNotation(expression: string): string {
  return normalizeQuestionText(expression)
    .replace(/×/g, "*")
    .replace(/·/g, "*")
    .replace(/÷/g, "/")
    .replace(/＝/g, "=")
    .replace(/\*\*/g, "^")
    .replace(/\b(sin|cos|tan|log|ln|sqrt)\s*\(/gi, (_, name: string) => `${name.toLowerCase()}(`)
    .trim();
}

export function estimateParenBalance(text: string): number {
  let balance = 0;
  for (const character of text) {
    if (character === "(") balance++;
    else if (character === ")") balance--;
  }
  return balance;
}

export function phrasePresent(lowerText: string, phrase: string): boolean {
  const normalized = phrase.toLowerCase();
  if (normalized.includes(" ")) return lowerText.includes(normalized);
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`).test(lowerText);
}

const SMALL_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS_WORDS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALE_WORDS: Record<string, number> = { thousand: 1_000, million: 1_000_000, billion: 1_000_000_000 };

export const NUMBER_WORD_PATTERN = "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)";

export function parseNumberWords(phrase: string): number | null {
  const tokens = phrase.toLowerCase().replace(/,/g, " ").replace(/-/g, " ").split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  const pointIndex = tokens.indexOf("point");
  const integerTokens = pointIndex >= 0 ? tokens.slice(0, pointIndex) : tokens;
  const fractionTokens = pointIndex >= 0 ? tokens.slice(pointIndex + 1) : [];
  if (pointIndex >= 0 && !fractionTokens.length) return null;

  let total = 0;
  let current = 0;
  let matched = false;
  let lastWasSmall = false;
  let lastWasScale = false;
  for (const token of integerTokens) {
    if (token === "and") {
      if (!lastWasScale) return null;
      lastWasScale = false;
      continue;
    }
    if (token in SMALL_WORDS) {
      const value = SMALL_WORDS[token];
      if (lastWasSmall && value >= 10) return null;
      current += value;
      matched = true;
      lastWasSmall = true;
      lastWasScale = false;
      continue;
    }
    if (token in TENS_WORDS) {
      if (lastWasSmall) return null;
      current += TENS_WORDS[token];
      matched = true;
      lastWasSmall = false;
      lastWasScale = false;
      continue;
    }
    if (token === "hundred") {
      current = (current === 0 ? 1 : current) * 100;
      matched = true;
      lastWasSmall = false;
      lastWasScale = true;
      continue;
    }
    if (token in SCALE_WORDS) {
      total += (current === 0 ? 1 : current) * SCALE_WORDS[token];
      current = 0;
      matched = true;
      lastWasSmall = false;
      lastWasScale = true;
      continue;
    }
    return null;
  }
  if (!matched) return null;
  let value = total + current;
  if (pointIndex >= 0) {
    let fractionText = "";
    for (const token of fractionTokens) {
      if (/^\d+$/.test(token)) fractionText += token;
      else if (token in SMALL_WORDS && SMALL_WORDS[token] < 10) fractionText += String(SMALL_WORDS[token]);
      else return null;
    }
    if (!fractionText) return null;
    value = Number(`${value}.${fractionText}`);
  }
  return Number.isFinite(value) ? value : null;
}

export function parseNumericText(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "").replace(/−/g, "-");
  if (!cleaned) return null;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) {
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : null;
  }
  return parseNumberWords(cleaned);
}

export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const bounded = Math.min(12, Math.max(0, Math.trunc(decimals)));
  const rounded = Number(value.toFixed(bounded));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatNumber(value: number, significantDigits = 12): string {
  if (Number.isNaN(value)) return "undefined";
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "-∞";
  if (value === 0) return "0";
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return value.toString();
  const absolute = Math.abs(value);
  if (absolute >= 1e-12 && absolute < 1e15) {
    const fixed = value.toPrecision(significantDigits);
    const numeric = Number(fixed);
    if (Number.isInteger(numeric) && Math.abs(numeric) < 1e15) return numeric.toString();
    return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  }
  return value.toExponential(Math.max(0, significantDigits - 1)).replace(/\.?0+e/, "e");
}

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$", EUR: "€", GBP: "£", NGN: "₦", INR: "₹", JPY: "¥", ZAR: "R", CAD: "CA$", AUD: "A$", KES: "KES",
};

export function formatCurrency(value: number, currency: string): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;
  const formatted = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  return currency === "USD" ? `${symbol}${formatted}` : currency === "EUR" || currency === "GBP" || currency === "NGN" || currency === "INR" || currency === "JPY"
    ? `${symbol}${formatted}`
    : `${symbol} ${formatted}`;
}

export function canonicalizeNewlines(text: string): string {
  return text.replace(/\n{2,}/g, "\n").trim();
}
