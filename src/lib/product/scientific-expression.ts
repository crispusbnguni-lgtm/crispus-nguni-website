import {
  divideExactRational,
  ExactRationalLimitError,
  exactRationalFromLiteral,
  exactRationalToNumber,
  factorialExactRational,
  makeExactRational,
  multiplyExactRational,
  powerExactRational,
  addExactRational,
  subtractExactRational,
  UnsupportedExactRationalError,
  type ExactRational,
} from "./exact-rational.ts";
import { describeNumericRepresentation, type NumericRepresentation } from "./numeric-representation.ts";

export type AngleUnit = "DEG" | "RAD" | "GRAD";
export type ScientificVariable = { value: number; exact: ExactRational | null };
export type ScientificEvaluation =
  | { ok: true; value: number; expression: string; angleUnit: AngleUnit; exact: ExactRational | null; precision: "exact-rational" | "floating-point"; representation: NumericRepresentation }
  | { ok: false; code: "empty" | "syntax" | "domain" | "division-by-zero" | "range"; message: string };

type Token = { kind: "number" | "name" | "operator" | "open" | "close" | "postfix" | "comma"; value: string };

const FUNCTIONS = new Set(["sqrt", "cbrt", "nroot", "sin", "cos", "tan", "asin", "acos", "atan", "log", "ln", "logbase", "exp", "abs", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "dms", "rand", "randint", "npr", "ncr"]);
const TOKEN_PATTERN = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z]+|π|√|×|÷|[(),+\-−*/^!,%]/y;

function tokenize(source: string): Token[] {
  if (source.length > 256) throw new Error("Keep an expression under 257 characters.");
  const tokens: Token[] = [];
  let offset = 0;
  let depth = 0;
  while (offset < source.length) {
    if (/\s/.test(source[offset])) { offset++; continue; }
    TOKEN_PATTERN.lastIndex = offset;
    const match = TOKEN_PATTERN.exec(source);
    if (!match) throw new Error(`Unsupported character at position ${offset + 1}.`);
    const raw = match[0];
    offset = TOKEN_PATTERN.lastIndex;
    const lower = raw.toLowerCase();
    if (/^(?:\d|\.)/.test(raw)) tokens.push({ kind: "number", value: raw });
    else if (raw === "π") tokens.push({ kind: "name", value: "pi" });
    else if (raw === "√") tokens.push({ kind: "name", value: "sqrt" });
    else if (raw === "×") tokens.push({ kind: "operator", value: "*" });
    else if (raw === "÷") tokens.push({ kind: "operator", value: "/" });
    else if (raw === "−") tokens.push({ kind: "operator", value: "-" });
    else if (raw === "(") { depth++; if (depth > 64) throw new Error("An expression may nest at most 64 parentheses deep."); tokens.push({ kind: "open", value: raw }); }
    else if (raw === ")") { depth--; if (depth < 0) throw new Error("Unexpected closing parenthesis."); tokens.push({ kind: "close", value: raw }); }
    else if (raw === ",") tokens.push({ kind: "comma", value: raw });
    else if (lower === "pi") tokens.push({ kind: "name", value: lower });
    else if (lower === "e") tokens.push({ kind: "name", value: raw === "E" ? "E" : lower });
    else if (FUNCTIONS.has(lower) || /^[a-z]$/.test(lower)) tokens.push({ kind: "name", value: /^[A-Za-z]$/.test(raw) ? raw : lower });
    else if (raw === "!" || raw === "%") tokens.push({ kind: "postfix", value: raw });
    else if (raw === "(") tokens.push({ kind: "open", value: raw });
    else if (raw === ")") tokens.push({ kind: "close", value: raw });
    else tokens.push({ kind: "operator", value: raw });
    if (tokens.length > 128) throw new Error("An expression may contain at most 128 tokens.");
  }
  if (depth !== 0) throw new Error("Add a closing parenthesis.");
  return tokens;
}

function angleToRadians(value: number, angleUnit: AngleUnit) {
  if (angleUnit === "DEG") return value * Math.PI / 180;
  if (angleUnit === "GRAD") return value * Math.PI / 200;
  return value;
}

function radiansToAngle(value: number, angleUnit: AngleUnit) {
  if (angleUnit === "DEG") return value * 180 / Math.PI;
  if (angleUnit === "GRAD") return value * 200 / Math.PI;
  return value;
}

type ParserOptions = { angleUnit: AngleUnit; variables: Record<string, ScientificVariable>; random: () => number };

function absBigInt(value: bigint) { return value < 0n ? -value : value; }

class Parser {
  private index = 0;
  private readonly tokens: Token[];
  private readonly options: ParserOptions;
  constructor(tokens: Token[], options: ParserOptions) { this.tokens = tokens; this.options = options; }
  private peek() { return this.tokens[this.index]; }
  private take() { return this.tokens[this.index++]; }
  parse(): number {
    if (!this.tokens.length) throw new Error("Enter an expression to calculate.");
    const value = this.additive();
    if (this.index !== this.tokens.length) throw new Error(`Unexpected “${this.peek()?.value ?? "end"}”.`);
    return value;
  }
  private additive(): number {
    let value = this.multiplicative();
    while (this.peek()?.value === "+" || this.peek()?.value === "-") {
      const operator = this.take().value;
      const right = this.multiplicative();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }
  private startsValue(token?: Token) { return token?.kind === "number" || token?.kind === "name" || token?.kind === "open"; }
  private multiplicative(): number {
    let value = this.unary();
    while (true) {
      const token = this.peek();
      if (token?.value === "*" || token?.value === "/") {
        const operator = this.take().value;
        const right = this.unary();
        if (operator === "/" && right === 0) throw new Error("Division by zero is undefined.");
        value = operator === "*" ? value * right : value / right;
      } else if (this.startsValue(token)) value *= this.unary();
      else break;
    }
    return value;
  }
  private unary(): number {
    if (this.peek()?.value === "+") { this.take(); return this.unary(); }
    if (this.peek()?.value === "-") { this.take(); return -this.unary(); }
    return this.power();
  }
  private power(): number {
    let value = this.primary();
    if (this.peek()?.value === "^") { this.take(); value = value ** this.unary(); }
    while (this.peek()?.kind === "postfix") {
      const operator = this.take().value;
      if (operator === "%") value /= 100;
      else {
        if (!Number.isInteger(value) || value < 0 || value > 170) throw new Error("Factorial requires a whole number from 0 to 170.");
        if (value === 0) value = 1;
        else for (let n = value - 1; n > 1; n--) value *= n;
      }
    }
    return value;
  }
  private primary(): number {
    const token = this.take();
    if (!token) throw new Error("Complete the expression before calculating.");
    if (token.kind === "number") {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new Error("That number is outside the supported range.");
      return value;
    }
    if (token.kind === "open") {
      const value = this.additive();
      if (this.peek()?.kind !== "close") throw new Error("Add a closing parenthesis.");
      this.take();
      return value;
    }
    if (token.kind === "name") {
      if (token.value === "pi") return Math.PI;
      if (token.value === "e") return Math.E;
      const variable = this.options.variables[token.value.toUpperCase()];
      if (variable && !FUNCTIONS.has(token.value)) return variable.value;
      if (token.value.toLowerCase() === "e") return Math.E;
      if (!FUNCTIONS.has(token.value)) throw new Error(`Variable ${token.value.toUpperCase()} has no stored value.`);
      if (this.peek()?.kind !== "open") throw new Error(`Add parentheses after ${token.value}.`);
      this.take();
      const args: number[] = [];
      if (this.peek()?.kind !== "close") {
        args.push(this.additive());
        while (this.peek()?.kind === "comma") { this.take(); args.push(this.additive()); }
      }
      if (this.peek()?.kind !== "close") throw new Error("Add a closing parenthesis to the function.");
      this.take();
      return this.applyFunction(token.value, args);
    }
    throw new Error(`Expected a number or opening parenthesis, found “${token.value}”.`);
  }
  private applyFunction(name: string, args: number[]): number {
    const value = args[0];
    if (name === "rand") {
      if (args.length !== 0) throw new Error("rand() does not take arguments.");
      const result = this.options.random();
      if (!Number.isFinite(result) || result < 0 || result >= 1) throw new Error("Random source must return a value from 0 (inclusive) to 1 (exclusive).");
      return result;
    }
    if (name === "randint") {
      if (args.length !== 2 || !Number.isSafeInteger(args[0]) || !Number.isSafeInteger(args[1]) || args[0] > args[1] || args[1] - args[0] > 1_000_000_000) throw new Error("randint(min, max) requires safe integer bounds, min ≤ max, and a span no greater than 1,000,000,000.");
      const result = this.options.random();
      if (!Number.isFinite(result) || result < 0 || result >= 1) throw new Error("Random source must return a value from 0 (inclusive) to 1 (exclusive).");
      return args[0] + Math.floor(result * (args[1] - args[0] + 1));
    }
    if (name === "npr" || name === "ncr") {
      const [population, selection] = args;
      if (args.length !== 2 || !Number.isSafeInteger(population) || !Number.isSafeInteger(selection) || population < 0 || population > 170 || selection < 0 || selection > population) {
        throw new Error(`${name}(n, r) requires whole numbers with 0 ≤ r ≤ n ≤ 170.`);
      }
      const count = name === "ncr" ? Math.min(selection, population - selection) : selection;
      let result = 1;
      for (let index = 0; index < count; index++) {
        result *= population - index;
        if (name === "ncr") result /= index + 1;
      }
      return result;
    }
    if (name === "logbase") {
      if (args.length !== 2) throw new Error("logbase(value, base) requires two arguments.");
      if (value <= 0 || args[1] <= 0 || args[1] === 1) throw new Error("logbase(value, base) requires a positive value and a positive base other than 1.");
      return Math.log(value) / Math.log(args[1]);
    }
    if (name === "nroot") {
      const degree = args[1];
      if (args.length !== 2 || degree === 0 || (value < 0 && (!Number.isInteger(degree) || Math.abs(degree % 2) !== 1))) throw new Error("nroot(value, degree) requires a nonzero degree; negative values require an odd integer degree.");
      return value < 0 ? -((-value) ** (1 / degree)) : value ** (1 / degree);
    }
    if (name === "dms") {
      if (args.length !== 3 || !Number.isInteger(value) || args[1] < 0 || args[1] >= 60 || args[2] < 0 || args[2] >= 60) throw new Error("dms(degrees, minutes, seconds) requires whole degrees and minutes/seconds from 0 up to (but not including) 60.");
      const sign = value < 0 ? -1 : 1;
      return sign * (Math.abs(value) + args[1] / 60 + args[2] / 3600);
    }
    if (args.length !== 1 || !Number.isFinite(value)) throw new Error(`${name} requires one finite argument.`);
    const radians = angleToRadians(value, this.options.angleUnit);
    switch (name) {
      case "sqrt": if (value < 0) throw new Error("Square root requires a nonnegative value."); return Math.sqrt(value);
      case "cbrt": return Math.cbrt(value);
      case "sin": return Math.sin(radians);
      case "cos": return Math.cos(radians);
      case "tan": if (Math.abs(Math.cos(radians)) < 1e-14) throw new Error("Tangent is undefined at this angle."); return Math.tan(radians);
      case "asin": case "acos": if (value < -1 || value > 1) throw new Error(`${name} requires a value between −1 and 1.`); return radiansToAngle(name === "asin" ? Math.asin(value) : Math.acos(value), this.options.angleUnit);
      case "atan": return radiansToAngle(Math.atan(value), this.options.angleUnit);
      case "log": if (value <= 0) throw new Error("Common logarithm requires a positive value."); return Math.log10(value);
      case "ln": if (value <= 0) throw new Error("Natural logarithm requires a positive value."); return Math.log(value);
      case "exp": return Math.exp(value);
      case "abs": return Math.abs(value);
      case "sinh": return Math.sinh(value);
      case "cosh": return Math.cosh(value);
      case "tanh": return Math.tanh(value);
      case "asinh": return Math.asinh(value);
      case "acosh": if (value < 1) throw new Error("Inverse hyperbolic cosine requires a value of at least 1."); return Math.acosh(value);
      case "atanh": if (value <= -1 || value >= 1) throw new Error("Inverse hyperbolic tangent requires a value strictly between −1 and 1."); return Math.atanh(value);
      default: throw new Error(`Unknown function ${name}.`);
    }
  }
}

class ExactParser {
  private index = 0;
  private readonly tokens: Token[];
  private readonly variables: Record<string, ScientificVariable>;
  constructor(tokens: Token[], variables: Record<string, ScientificVariable>) { this.tokens = tokens; this.variables = variables; }
  private peek() { return this.tokens[this.index]; }
  private take() { return this.tokens[this.index++]; }
  parse(): ExactRational {
    const result = this.additive();
    if (this.index !== this.tokens.length) throw new UnsupportedExactRationalError();
    return result;
  }
  private additive(): ExactRational {
    let value = this.multiplicative();
    while (this.peek()?.value === "+" || this.peek()?.value === "-") {
      const operator = this.take().value; const right = this.multiplicative();
      value = operator === "+" ? addExactRational(value, right) : subtractExactRational(value, right);
    }
    return value;
  }
  private startsValue(token?: Token) { return token?.kind === "number" || token?.kind === "name" || token?.kind === "open"; }
  private multiplicative(): ExactRational {
    let value = this.unary();
    while (true) {
      const token = this.peek();
      if (token?.value === "*" || token?.value === "/") {
        const operator = this.take().value; const right = this.unary();
        value = operator === "*" ? multiplyExactRational(value, right) : divideExactRational(value, right);
      } else if (this.startsValue(token)) value = multiplyExactRational(value, this.unary());
      else break;
    }
    return value;
  }
  private unary(): ExactRational {
    if (this.peek()?.value === "+") { this.take(); return this.unary(); }
    if (this.peek()?.value === "-") { this.take(); const value = this.unary(); return makeExactRational(-BigInt(value.numerator), BigInt(value.denominator)); }
    return this.power();
  }
  private power(): ExactRational {
    let value = this.primary();
    if (this.peek()?.value === "^") {
      this.take(); const exponent = this.unary();
      if (exponent.denominator !== "1") throw new UnsupportedExactRationalError();
      const n = BigInt(exponent.numerator);
      if (n < -512n || n > 512n) throw new UnsupportedExactRationalError();
      value = powerExactRational(value, Number(n));
    }
    while (this.peek()?.kind === "postfix") {
      const operator = this.take().value;
      value = operator === "%" ? divideExactRational(value, makeExactRational(100n)) : factorialExactRational(value);
    }
    return value;
  }
  private primary(): ExactRational {
    const token = this.take();
    if (!token) throw new UnsupportedExactRationalError();
    if (token.kind === "number") return exactRationalFromLiteral(token.value);
    if (token.kind === "open") {
      const value = this.additive();
      if (this.peek()?.kind !== "close") throw new UnsupportedExactRationalError();
      this.take(); return value;
    }
    if (token.kind === "name") {
      const variable = this.variables[token.value.toUpperCase()];
      if (variable && variable.exact) return variable.exact;
      if (FUNCTIONS.has(token.value) && this.peek()?.kind === "open") {
        this.take();
        const argument = this.additive();
        const argumentsList = [argument];
        while (this.peek()?.kind === "comma") { this.take(); argumentsList.push(this.additive()); }
        if (this.peek()?.kind !== "close") throw new UnsupportedExactRationalError();
        this.take();
        if (token.value === "npr" || token.value === "ncr") {
          if (argumentsList.length !== 2 || argumentsList.some((item) => item.denominator !== "1")) throw new UnsupportedExactRationalError();
          const population = BigInt(argumentsList[0].numerator); const selection = BigInt(argumentsList[1].numerator);
          if (population < 0n || population > 170n || selection < 0n || selection > population) throw new UnsupportedExactRationalError();
          const count = token.value === "ncr" ? (selection < population - selection ? selection : population - selection) : selection;
          let result = 1n;
          for (let index = 0n; index < count; index++) {
            result *= population - index;
            if (token.value === "ncr") result /= index + 1n;
          }
          return makeExactRational(result);
        }
        if (argumentsList.length !== 1) throw new UnsupportedExactRationalError();
        if (token.value === "abs") return makeExactRational(absBigInt(BigInt(argument.numerator)), BigInt(argument.denominator));
        if (token.value === "sqrt") {
          const numerator = BigInt(argument.numerator); const denominator = BigInt(argument.denominator);
          if (numerator < 0n) throw new UnsupportedExactRationalError();
          const n = integerRoot(numerator, 2); const d = integerRoot(denominator, 2);
          if (n * n === numerator && d * d === denominator) return makeExactRational(n, d);
        }
        if (token.value === "cbrt") {
          const numerator = BigInt(argument.numerator); const denominator = BigInt(argument.denominator);
          const n = integerRoot(absBigInt(numerator), 3) * (numerator < 0n ? -1n : 1n); const d = integerRoot(denominator, 3);
          if (n ** 3n === numerator && d ** 3n === denominator) return makeExactRational(n, d);
        }
      }
      throw new UnsupportedExactRationalError();
    }
    throw new UnsupportedExactRationalError();
  }
}

function integerRoot(value: bigint, degree: 2 | 3): bigint {
  if (value < 2n) return value;
  let estimate = 1n << BigInt(Math.ceil(value.toString(2).length / degree));
  while (true) {
    const next = degree === 2
      ? (estimate + value / estimate) >> 1n
      : (2n * estimate + value / (estimate * estimate)) / 3n;
    if (next >= estimate) return estimate;
    estimate = next;
  }
}

export function evaluateScientificExpression(
  source: string,
  angleUnit: AngleUnit = "DEG",
  options: { variables?: Record<string, ScientificVariable>; random?: () => number } = {},
): ScientificEvaluation {
  if (!source.trim()) return { ok: false, code: "empty", message: "Enter an expression to calculate." };
  try {
    const tokens = tokenize(source);
    const variables = options.variables ?? {};
    let value = new Parser(tokens, { angleUnit, variables, random: options.random ?? Math.random }).parse();
    if (!Number.isFinite(value)) return { ok: false, code: "range", message: "The result is outside the supported finite numeric range." };
    let exact: ExactRational | null = null;
    try {
      exact = new ExactParser(tokens, variables).parse();
      const exactValue = exactRationalToNumber(exact);
      if (!Number.isFinite(exactValue) || (exactValue === 0 && exact.numerator !== "0")) exact = null;
      else value = exactValue;
    } catch (error) {
      if (!(error instanceof UnsupportedExactRationalError) && !(error instanceof ExactRationalLimitError)) throw error;
    }
    return { ok: true, value, expression: source.trim(), angleUnit, exact, precision: exact ? "exact-rational" : "floating-point", representation: describeNumericRepresentation(value, exact, source.trim()) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The expression could not be evaluated.";
    const code = /Division by zero/.test(message) ? "division-by-zero" : /outside the supported|at most 128|under 257 characters|nest at most|limited to/.test(message) ? "range" : /requires|undefined|positive value|nonnegative|between −1 and 1|strictly between|negative values require/.test(message) ? "domain" : "syntax";
    return { ok: false, code, message };
  }
}
