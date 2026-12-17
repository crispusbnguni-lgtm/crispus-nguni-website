import type { VerificationResult } from "./contracts.ts";
import { UQS_LIMITS } from "./contracts.ts";
import { formatNumber } from "./normalize.ts";

export class IndependentCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IndependentCheckError";
  }
}

type Token = { type: "number" | "operator" | "lparen" | "rparen"; text: string; value?: number };

function tokenizeArithmetic(source: string): Token[] {
  if (source.length > UQS_LIMITS.maxExpressionCharacters) {
    throw new IndependentCheckError("Expression exceeds the independent checker length limit.");
  }
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (tokens.length >= 256) throw new IndependentCheckError("Expression exceeds the independent checker token limit.");
    if (/[0-9.]/.test(character)) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
      if (!match) throw new IndependentCheckError("Malformed numeric literal in independent checker.");
      if (match[0].length > UQS_LIMITS.maxNumericLiteralCharacters) throw new IndependentCheckError("Numeric literal exceeds the independent checker limit.");
      const value = Number(match[0]);
      if (!Number.isFinite(value)) throw new IndependentCheckError("Numeric literal overflows the independent checker range.");
      tokens.push({ type: "number", text: match[0], value });
      index += match[0].length;
      continue;
    }
    if (character === "(") {
      tokens.push({ type: "lparen", text: character });
      index += 1;
      continue;
    }
    if (character === ")") {
      tokens.push({ type: "rparen", text: character });
      index += 1;
      continue;
    }
    if ("+-*/^!".includes(character)) {
      tokens.push({ type: "operator", text: character });
      index += 1;
      continue;
    }
    throw new IndependentCheckError("Expression contains a symbol or function that the independent arithmetic checker does not support.");
  }
  return tokens;
}

class ArithmeticParser {
  private position = 0;
  private depth = 0;
  private readonly tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  parse(): number {
    if (!this.tokens.length) throw new IndependentCheckError("Expression is empty.");
    const value = this.parseExpression();
    if (this.position < this.tokens.length) throw new IndependentCheckError("Unexpected trailing content in expression.");
    if (!Number.isFinite(value)) throw new IndependentCheckError("Expression result is not finite.");
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private consume(): Token {
    const token = this.tokens[this.position];
    this.position += 1;
    return token;
  }

  private enter(): void {
    this.depth += 1;
    if (this.depth > UQS_LIMITS.maxLatexDepth) throw new IndependentCheckError("Expression nesting exceeds the independent checker limit.");
  }

  private leave(): void {
    this.depth -= 1;
  }

  private parseExpression(): number {
    let left = this.parseTerm();
    while (true) {
      const token = this.peek();
      if (!token || token.type !== "operator" || (token.text !== "+" && token.text !== "-")) break;
      this.consume();
      const right = this.parseTerm();
      left = token.text === "+" ? left + right : left - right;
    }
    return left;
  }

  private parseTerm(): number {
    let left = this.parseUnary();
    while (true) {
      const token = this.peek();
      if (!token || token.type !== "operator" || (token.text !== "*" && token.text !== "/")) break;
      this.consume();
      const right = this.parseUnary();
      if (token.text === "/") {
        if (right === 0) throw new IndependentCheckError("Division by zero in independent checker.");
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const token = this.peek();
    if (token && token.type === "operator" && (token.text === "+" || token.text === "-")) {
      this.consume();
      const value = this.parseUnary();
      return token.text === "-" ? -value : value;
    }
    return this.parsePower();
  }

  private parsePower(): number {
    let base = this.parsePrimary();
    while (this.peek()?.text === "!") {
      this.consume();
      if (!Number.isInteger(base) || base < 0 || base > 170)
        throw new IndependentCheckError("Factorial requires an integer from 0 to 170.");
      let factorial = 1;
      for (let n = 2; n <= base; n++) factorial *= n;
      base = factorial;
    }
    const token = this.peek();
    if (token && token.type === "operator" && token.text === "^") {
      this.consume();
      const exponent = this.parseUnary();
      if (Math.abs(exponent) > 512) throw new IndependentCheckError("Exponent exceeds the independent checker limit.");
      return base ** exponent;
    }
    return base;
  }

  private parsePrimary(): number {
    const token = this.peek();
    if (!token) throw new IndependentCheckError("Unexpected end of expression.");
    if (token.type === "number") {
      this.consume();
      return token.value ?? Number.NaN;
    }
    if (token.type === "lparen") {
      this.consume();
      this.enter();
      const value = this.parseExpression();
      const closing = this.peek();
      if (!closing || closing.type !== "rparen") throw new IndependentCheckError("Unbalanced parentheses in expression.");
      this.consume();
      this.leave();
      return value;
    }
    throw new IndependentCheckError("Unexpected token in expression.");
  }
}

export function tryEvaluateIndependentArithmetic(normalizedExpression: string): { ok: true; value: number } | { ok: false; reason: string } {
  try {
    const tokens = tokenizeArithmetic(normalizedExpression);
    if (!tokens.some((token) => token.type === "number")) {
      return { ok: false, reason: "Expression does not contain a plain arithmetic literal." };
    }
    const value = new ArithmeticParser(tokens).parse();
    return { ok: true, value };
  } catch (error) {
    if (error instanceof IndependentCheckError) return { ok: false, reason: error.message };
    return { ok: false, reason: "Independent checker could not parse this expression." };
  }
}

export function independentArithmeticCheck(expression: string, reportedValue: number, angleUnit: "DEG" | "RAD" | "GRAD" = "DEG"): VerificationResult {
  const simpleFunction = /^(sqrt|cbrt|logbase|ncr|npr)\(([^()]+)\)$/i.exec(expression.trim());
  if (simpleFunction && Number.isFinite(reportedValue)) {
    const args = simpleFunction[2].split(",").map((arg) => tryEvaluateIndependentArithmetic(arg.trim()));
    if (args.every((arg) => arg.ok)) {
      const values = args.map((arg) => arg.ok ? arg.value : NaN);
      const [value, base] = values;
      const name = simpleFunction[1].toLowerCase();
      let residual: number | null = null;
      if (name === "sqrt" && values.length === 1 && reportedValue >= 0) residual = reportedValue ** 2 - value;
      if (name === "cbrt" && values.length === 1) residual = reportedValue ** 3 - value;
      if (name === "logbase" && values.length === 2 && base > 0 && base !== 1 && value > 0) residual = base ** reportedValue - value;
      if ((name === "ncr" || name === "npr") && values.length === 2 &&
          Number.isInteger(value) && Number.isInteger(base) && value <= 170 && base >= 0 && base <= value) {
        const factorial = (n: number): bigint => { let result = 1n; for (let i = 2; i <= n; i++) result *= BigInt(i); return result; };
        const expected = name === "ncr" ? factorial(value) / (factorial(base) * factorial(value - base)) : factorial(value) / factorial(value - base);
        residual = reportedValue - Number(expected);
      }
      if (residual !== null) {
        const verified = Number.isFinite(residual) && Math.abs(residual) <= 1e-9 * Math.max(1, Math.abs(value));
        return { verified, method: "Independent inverse identity or factorial check", details: [`Residual = ${residual}.`],
          ...(verified ? {} : { unavailableReason: "Independent identity did not match the reported value." }) };
      }
    }
  }
  const trig = /^(sin|cos|tan|asin|acos|atan)\(([^()]+)\)$/i.exec(expression.trim());
  if (trig) {
    const argument = tryEvaluateIndependentArithmetic(trig[2].replace(/π|\bpi\b/gi, String(Math.PI)));
    if (argument.ok && Number.isFinite(reportedValue)) {
      const scale = angleUnit === "DEG" ? Math.PI / 180 : angleUnit === "GRAD" ? Math.PI / 200 : 1;
      const sine = (x: number) => {
        const reduced = ((x + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
        let term = reduced;
        let sum = term;
        for (let n = 1; n < 18; n++) { term *= -reduced * reduced / ((2 * n) * (2 * n + 1)); sum += term; }
        return sum;
      };
      const cosine = (x: number) => sine(x + Math.PI / 2);
      const name = trig[1].toLowerCase();
      const inverse = name.startsWith("a");
      const x = inverse ? reportedValue * scale : argument.value * scale;
      const calculated = name === "sin" ? sine(x) : name === "cos" ? cosine(x) : name === "tan" ? sine(x) / cosine(x)
        : name === "asin" ? sine(x) : name === "acos" ? cosine(x) : sine(x) / cosine(x);
      const expected = inverse ? argument.value : reportedValue;
      const inRange = !inverse || (name === "asin" ? Math.abs(x) <= Math.PI / 2 + 1e-12 : name === "acos" ? x >= -1e-12 && x <= Math.PI + 1e-12 : Math.abs(x) < Math.PI / 2);
      const verified = inRange && Number.isFinite(calculated) && Math.abs(calculated - expected) <= 1e-9 * Math.max(1, Math.abs(expected));
      return { verified, method: "Independent trigonometric Taylor series and inverse relationship", details: [`Angle unit ${angleUnit}; comparison value ${calculated}.`] };
    }
  }
  const normalized = expression.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-")
    .replace(/π|\bpi\b/gi, String(Math.PI)).replace(/([\d)])\s*(?=\()/g, "$1*").trim();
  const independent = tryEvaluateIndependentArithmetic(normalized);
  if (!independent.ok) {
    return {
      verified: false,
      method: "Separate bounded arithmetic parser (no functions or variables)",
      details: [`Reported result ${formatNumber(reportedValue)}. Independent parser was not applicable: ${independent.reason}`],
      unavailableReason: "The admitted independent arithmetic checker evaluates only plain +, −, ×, ÷ and integer/decimal powers; expressions containing functions (for example sqrt, sin, log), variables, or equations are not independently re-evaluated by this method.",
    };
  }
  const tolerance = 1e-9 * Math.max(1, Math.abs(independent.value), Math.abs(reportedValue));
  const difference = Math.abs(independent.value - reportedValue);
  if (difference <= tolerance) {
    return {
      verified: true,
      method: "Separate bounded arithmetic parser (no functions or variables)",
      details: [
        `Independent parser value = ${formatNumber(independent.value)}.`,
        `Absolute difference from reported result = ${difference.toExponential(3)} (tolerance ${tolerance.toExponential(3)}).`,
      ],
    };
  }
  return {
    verified: false,
    method: "Separate bounded arithmetic parser (no functions or variables)",
    details: [
      `Independent parser value = ${formatNumber(independent.value)}.`,
      `Absolute difference from reported result = ${difference.toExponential(3)} exceeds tolerance ${tolerance.toExponential(3)}.`,
    ],
    unavailableReason: "Independent arithmetic re-evaluation disagreed with the reported result.",
  };
}
