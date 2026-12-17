import { exactRationalFromText, subtractExactRational, divideExactRational, compareExactRational,
  isZeroExactRational } from "../exact-rational.ts";

export type SequenceInterpretation = { expression: string; method: string; assumptions: string[] } | { clarification: string };

export function interpretFiniteAggregate(text: string): SequenceInterpretation | null {
  const geometric = /\bsum\s+from\s+([a-z])\s*=\s*(-?\d+)\s+to\s+infinity\s+of\s+\(\s*(-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)\s*\)\s*\^\s*([a-z])[?.]?$/i.exec(text);
  if (geometric && geometric[1].toLowerCase() === geometric[4].toLowerCase()) {
    const parts = geometric[3].split("/").map(Number);
    const ratio = parts.length === 2 ? parts[0] / parts[1] : parts[0];
    const start = Number(geometric[2]);
    if (!Number.isFinite(ratio) || Math.abs(ratio) >= 1 || !Number.isSafeInteger(start) || Math.abs(start) > 100)
      return { clarification: "A convergent geometric sum requires |r| < 1 and a bounded integer starting index." };
    return { expression: "(" + geometric[3] + ")^(" + start + ")/(1-(" + geometric[3] + "))",
      method: "Geometric series starting at m: r^m/(1-r).", assumptions: ["The exponent advances by one and |r| < 1."] };
  }
  const match = /\b(?:sum|product)\s+from\s+([a-z])\s*=\s*(-?\d+)\s+to\s+(-?\d+)\s+of\s+(.+?)[?.]?$/i.exec(text);
  if (!match) return null;
  const [, variable, lowerText, upperText, source] = match;
  const lower = Number(lowerText), upper = Number(upperText);
  if (!Number.isSafeInteger(lower) || !Number.isSafeInteger(upper) || upper < lower || upper - lower >= 30)
    return { clarification: "Provide an increasing integer range of at most 30 terms." };
  if (!/^[0-9a-zA-Z+\-*/^().\s]+$/.test(source)) return null;
  const token = new RegExp("(?<![A-Za-z])" + variable + "(?![A-Za-z])", "gi");
  if (!token.test(source)) return null;
  const terms = Array.from({ length: upper - lower + 1 }, (_, i) => "(" + source.replace(token, "(" + (lower + i) + ")") + ")");
  const product = /^product/i.test(text.slice(match.index));
  const expression = terms.join(product ? "*" : "+");
  if (expression.length > 256) return { clarification: "The expanded expression exceeds the bounded calculation limit." };
  return { expression, method: product ? "Multiply the terms over the specified integer range." : "Add the terms over the specified integer range.",
    assumptions: ["Both integer endpoints are included."] };
}

// Infer a constant difference or ratio from at least three explicit terms.
// The resulting expression is evaluated and checked by the existing engines.
export function interpretSequence(text: string): SequenceInterpretation | null {
  if (!/\b(?:sequence|series)\b/i.test(text)) return null;
  const list = /(?:\b(?:sequence|series)\s*(?:is|:|=)?\s*)([-+]?\d+(?:\.\d+)?(?:\s*(?:,|\+)\s*[-+]?\d+(?:\.\d+)?){2,})/i.exec(text);
  if (!list) return null;
  const terms = list[1].split(/\s*(?:,|\+)\s*/).map((value) => value.trim());
  if (terms.length > 100) return { clarification: "Provide at most 100 initial terms." };
  const values = terms.map(exactRationalFromText);
  const difference = subtractExactRational(values[1], values[0]);
  const arithmetic = values.slice(1).every((value, i) => compareExactRational(subtractExactRational(value, values[i]), difference) === 0);
  const ratio = !isZeroExactRational(values[0]) ? divideExactRational(values[1], values[0]) : null;
  const geometric = ratio !== null && values.slice(1).every((value, i) =>
    !isZeroExactRational(values[i]) && compareExactRational(divideExactRational(value, values[i]), ratio) === 0);
  const infinite = /\b(?:infinity|infinite|to infinity)\b/i.test(text);
  const count = /\b(?:first\s+(\d+)|(\d+)(?:st|nd|rd|th)\s+term|term\s+(\d+))\b/i.exec(text);
  const sum = /\b(?:sum|total)\b/i.test(text);
  if (!infinite && !count) return null;
  const n = count ? Number(count[1] ?? count[2] ?? count[3]) : 0;
  if (!infinite && (!Number.isSafeInteger(n) || n < 1 || n > 1000)) return { clarification: "The term index must be an integer from 1 to 1000." };
  const a = "(" + terms[0] + ")", b = "(" + terms[1] + ")";
  const d = "(" + b + "-" + a + ")", r = "(" + b + "/" + a + ")";
  if (infinite) {
    if (!sum || !geometric || Math.abs(Number(terms[1]) / Number(terms[0])) >= 1)
      return { clarification: "An infinite geometric sum requires a common ratio with absolute value below 1." };
    return { expression: a + "/(1-" + r + ")", method: "Infinite geometric series: a/(1-r).",
      assumptions: ["The displayed terms continue with a constant ratio and |r| < 1."] };
  }
  if (arithmetic) return { expression: sum ? n + "*(2*" + a + "+(" + n + "-1)*" + d + ")/2" : a + "+(" + n + "-1)*" + d,
    method: sum ? "Arithmetic series: n(2a+(n-1)d)/2." : "Arithmetic sequence: a+(n-1)d.", assumptions: ["The displayed terms continue with a constant difference."] };
  if (geometric && Number(terms[0]) !== Number(terms[1])) return {
    expression: sum ? a + "*(1-" + r + "^" + n + ")/(1-" + r + ")" : a + "*" + r + "^(" + n + "-1)",
    method: sum ? "Geometric series: a(1-r^n)/(1-r)." : "Geometric sequence: a r^(n-1).",
    assumptions: ["The displayed terms continue with a constant ratio."] };
  return { clarification: "The supplied terms do not establish a constant difference or ratio." };
}
