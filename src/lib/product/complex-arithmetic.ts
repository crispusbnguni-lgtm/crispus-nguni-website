import {
  ExactRationalLimitError,
  addExactRational,
  divideExactRational,
  exactRationalFromLiteral,
  exactRationalSqrt,
  exactRationalToNumber,
  formatExactRationalImproper,
  isZeroExactRational,
  makeExactRational,
  multiplyExactRational,
  negateExactRational,
  subtractExactRational,
  type ExactRational,
} from "./exact-rational.ts";

export type ComplexValue = {
  re: number;
  im: number;
  exactRe: ExactRational | null;
  exactIm: ExactRational | null;
};

export type ComplexRepresentation = "exact-rational-complex" | "numerical-approximation";

export type ComplexEvaluation =
  | {
      ok: true;
      value: ComplexValue;
      valueText: string;
      polarText: string;
      representation: ComplexRepresentation;
      steps: string[];
    }
  | { ok: false; code: "empty" | "syntax" | "domain" | "division-by-zero" | "range"; message: string };

type AngleUnit = "DEG" | "RAD" | "GRAD";

function fromExact(re: ExactRational, im: ExactRational): ComplexValue {
  return {
    re: exactRationalToNumber(re),
    im: exactRationalToNumber(im),
    exactRe: re,
    exactIm: im,
  };
}

export function complexFromNumbers(re: number, im: number): ComplexValue {
  if (!Number.isFinite(re) || !Number.isFinite(im)) throw new RangeError("Complex components must be finite.");
  return { re, im, exactRe: null, exactIm: null };
}

export function complexZero(): ComplexValue {
  return fromExact(makeExactRational(0n), makeExactRational(0n));
}

export function complexFromExact(re: ExactRational, im: ExactRational = makeExactRational(0n)): ComplexValue {
  return fromExact(re, im);
}

function exactPair(value: ComplexValue): [ExactRational, ExactRational] | null {
  return value.exactRe && value.exactIm ? [value.exactRe, value.exactIm] : null;
}

function mapExact(
  left: ComplexValue,
  right: ComplexValue,
  operation: (a: ExactRational, b: ExactRational, c: ExactRational, d: ExactRational) => [ExactRational, ExactRational],
  fallback: () => [number, number],
): ComplexValue {
  const leftPair = exactPair(left);
  const rightPair = exactPair(right);
  if (leftPair && rightPair) {
    try {
      const [re, im] = operation(leftPair[0], leftPair[1], rightPair[0], rightPair[1]);
      return fromExact(re, im);
    } catch (error) {
      if (!(error instanceof ExactRationalLimitError)) throw error;
    }
  }
  const [re, im] = fallback();
  return complexFromNumbers(re, im);
}

export function complexAdd(left: ComplexValue, right: ComplexValue): ComplexValue {
  return mapExact(left, right, (a, b, c, d) => [addExactRational(a, c), addExactRational(b, d)], () => [left.re + right.re, left.im + right.im]);
}

export function complexSubtract(left: ComplexValue, right: ComplexValue): ComplexValue {
  return mapExact(left, right, (a, b, c, d) => [subtractExactRational(a, c), subtractExactRational(b, d)], () => [left.re - right.re, left.im - right.im]);
}

export function complexNegate(value: ComplexValue): ComplexValue {
  if (value.exactRe && value.exactIm) return fromExact(negateExactRational(value.exactRe), negateExactRational(value.exactIm));
  return complexFromNumbers(-value.re, -value.im);
}

export function complexConjugate(value: ComplexValue): ComplexValue {
  if (value.exactRe && value.exactIm) return fromExact(value.exactRe, negateExactRational(value.exactIm));
  return complexFromNumbers(value.re, -value.im);
}

export function complexMultiply(left: ComplexValue, right: ComplexValue): ComplexValue {
  return mapExact(
    left,
    right,
    (a, b, c, d) => [
      subtractExactRational(multiplyExactRational(a, c), multiplyExactRational(b, d)),
      addExactRational(multiplyExactRational(a, d), multiplyExactRational(b, c)),
    ],
    () => [left.re * right.re - left.im * right.im, left.re * right.im + left.im * right.re],
  );
}

export function complexDivide(left: ComplexValue, right: ComplexValue): ComplexValue {
  const denominatorSquared = right.re * right.re + right.im * right.im;
  if (denominatorSquared === 0 && right.exactRe?.numerator === "0" && right.exactIm?.numerator === "0") throw new RangeError("Division by zero is undefined.");
  if (denominatorSquared === 0) throw new RangeError("Division by zero is undefined.");
  return mapExact(
    left,
    right,
    (a, b, c, d) => {
      const denominator = addExactRational(multiplyExactRational(c, c), multiplyExactRational(d, d));
      if (isZeroExactRational(denominator)) throw new RangeError("Division by zero is undefined.");
      return [
        divideExactRational(addExactRational(multiplyExactRational(a, c), multiplyExactRational(b, d)), denominator),
        divideExactRational(subtractExactRational(multiplyExactRational(b, c), multiplyExactRational(a, d)), denominator),
      ];
    },
    () => [(left.re * right.re + left.im * right.im) / denominatorSquared, (left.im * right.re - left.re * right.im) / denominatorSquared],
  );
}

export function complexAbs(value: ComplexValue): { value: number; exact: ExactRational | null; representation: ComplexRepresentation } {
  const approximate = Math.hypot(value.re, value.im);
  if (value.exactRe && value.exactIm) {
    try {
      const squared = addExactRational(multiplyExactRational(value.exactRe, value.exactRe), multiplyExactRational(value.exactIm, value.exactIm));
      const exact = exactRationalSqrt(squared);
      if (exact) return { value: approximate, exact, representation: "exact-rational-complex" };
    } catch (error) {
      if (!(error instanceof ExactRationalLimitError)) throw error;
    }
  }
  return { value: approximate, exact: null, representation: "numerical-approximation" };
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

export function complexFromPolar(magnitude: ComplexValue, angle: ComplexValue, angleUnit: AngleUnit = "RAD"): ComplexValue {
  const radius = magnitude.re;
  const exactRadius = magnitude.exactRe && magnitude.exactIm && magnitude.exactIm.numerator === "0" ? magnitude.exactRe : null;
  if (angle.exactRe && angle.exactIm && angle.exactIm.numerator === "0") {
    if (angleUnit === "RAD" && angle.exactRe.numerator === "0" && exactRadius) return fromExact(exactRadius, makeExactRational(0n));
    if (angleUnit !== "RAD") {
      try {
        const quarterTurn = makeExactRational(angleUnit === "DEG" ? 90n : 100n);
        const ratio = divideExactRational(angle.exactRe, quarterTurn);
        if (ratio.denominator === "1") {
          const quadrant = Number(((BigInt(ratio.numerator) % 4n) + 4n) % 4n);
          const quadrants: readonly (readonly [bigint, bigint])[] = [[1n, 0n], [0n, 1n], [-1n, 0n], [0n, -1n]];
          const [cosine, sine] = quadrants[quadrant] ?? [1n, 0n];
          if (exactRadius) return fromExact(multiplyExactRational(exactRadius, makeExactRational(cosine)), multiplyExactRational(exactRadius, makeExactRational(sine)));
          return complexFromNumbers(radius * Number(cosine), radius * Number(sine));
        }
      } catch (error) {
        if (!(error instanceof ExactRationalLimitError)) throw error;
      }
    }
  }
  const radians = angleToRadians(angle.re, angleUnit);
  return complexFromNumbers(radius * Math.cos(radians), radius * Math.sin(radians));
}

export function complexToPolar(value: ComplexValue, angleUnit: AngleUnit = "RAD") {
  return {
    magnitude: Math.hypot(value.re, value.im),
    angle: radiansToAngle(Math.atan2(value.im, value.re), angleUnit),
  };
}

export function complexPower(value: ComplexValue, exponent: ComplexValue): ComplexValue {
  if (exponent.im !== 0) {
    const polarMagnitude = Math.hypot(value.re, value.im);
    if (polarMagnitude === 0) throw new RangeError("Zero cannot be raised to a complex power.");
    const angle = Math.atan2(value.im, value.re);
    const resultMagnitude = polarMagnitude ** exponent.re;
    return complexFromNumbers(resultMagnitude * Math.cos(exponent.re * angle), resultMagnitude * Math.sin(exponent.re * angle));
  }
  if (Number.isInteger(exponent.re)) {
    if (exponent.re === 0) return complexFromExact(makeExactRational(1n), makeExactRational(0n));
    if (value.re === 0 && value.im === 0 && exponent.re < 0) throw new RangeError("Zero cannot be raised to a negative power.");
    const count = Math.abs(exponent.re);
    if (count > 512) throw new RangeError("Complex integer powers are limited to ±512.");
    let result = fromExact(makeExactRational(1n), makeExactRational(0n));
    for (let index = 0; index < count; index++) result = complexMultiply(result, value);
    if (exponent.re < 0) return complexDivide(fromExact(makeExactRational(1n), makeExactRational(0n)), result);
    return result;
  }
  const polarMagnitude = Math.hypot(value.re, value.im);
  if (polarMagnitude === 0) throw new RangeError("Zero cannot be raised to a non-positive power.");
  const angle = Math.atan2(value.im, value.re);
  const resultMagnitude = polarMagnitude ** exponent.re;
  return complexFromNumbers(resultMagnitude * Math.cos(exponent.re * angle), resultMagnitude * Math.sin(exponent.re * angle));
}

export function complexSqrt(value: ComplexValue): ComplexValue {
  if (value.im === 0) {
    if (value.re >= 0) {
      const exact = value.exactRe ? exactRationalSqrt(value.exactRe) : null;
      if (exact) return fromExact(exact, makeExactRational(0n));
      return complexFromNumbers(Math.sqrt(value.re), 0);
    }
    const magnitude = Math.sqrt(-value.re);
    const exactMagnitude = value.exactRe ? exactRationalSqrt(negateExactRational(value.exactRe)) : null;
    if (exactMagnitude) return fromExact(makeExactRational(0n), exactMagnitude);
    return complexFromNumbers(0, magnitude);
  }
  const magnitude = Math.hypot(value.re, value.im);
  const realPart = Math.sqrt((magnitude + value.re) / 2);
  const imaginaryPart = Math.sign(value.im) * Math.sqrt((magnitude - value.re) / 2);
  return complexFromNumbers(realPart, imaginaryPart);
}

function trimNumber(value: number, precision = 12) {
  if (Object.is(value, -0) || value === 0) return "0";
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "-∞";
  const magnitude = Math.abs(value);
  if (magnitude >= 1e12 || magnitude < 1e-9) {
    const [mantissa, exponent] = value.toExponential(Math.max(0, precision - 1)).split("e");
    return `${Number(mantissa)}e${Number(exponent)}`;
  }
  const rounded = Number(value.toPrecision(precision));
  return String(rounded);
}

function componentText(re: number, im: number, exactRe: ExactRational | null, exactIm: ExactRational | null, part: "re" | "im") {
  const exact = part === "re" ? exactRe : exactIm;
  if (exact) return formatExactRationalImproper(exact);
  return trimNumber(part === "re" ? re : im);
}

export function formatComplex(value: ComplexValue, options: { exact?: boolean } = {}): string {
  const useExact = options.exact ?? Boolean(value.exactRe && value.exactIm);
  const exactRe = useExact ? value.exactRe : null;
  const exactIm = useExact ? value.exactIm : null;
  const reText = componentText(value.re, value.im, exactRe, exactIm, "re");
  const reIsZero = exactRe ? exactRe.numerator === "0" : value.re === 0;
  const imIsZero = exactIm ? exactIm.numerator === "0" : value.im === 0;
  const imNegative = exactIm ? exactIm.numerator.startsWith("-") : value.im < 0;
  const imMagnitude = exactIm && (exactIm.numerator === "1" || exactIm.numerator === "-1") && exactIm.denominator === "1"
    ? "1"
    : exactIm
      ? formatExactRationalImproper({ ...exactIm, numerator: exactIm.numerator.replace("-", "") })
      : trimNumber(Math.abs(value.im));
  const imTerm = imIsZero ? "" : `${imMagnitude === "1" ? "" : imMagnitude}i`;
  if (reIsZero && imIsZero) return "0";
  if (reIsZero) return `${imNegative ? "−" : ""}${imTerm}`;
  if (imIsZero) return exactRe ? formatExactRationalImproper(exactRe) : reText;
  return `${reText} ${imNegative ? "−" : "+"} ${imTerm}`;
}

export function formatComplexPolar(value: ComplexValue, angleUnit: AngleUnit = "RAD") {
  const polar = complexToPolar(value, angleUnit);
  const unit = angleUnit === "DEG" ? "°" : angleUnit === "GRAD" ? " grad" : " rad";
  return `${trimNumber(polar.magnitude)} ∠ ${trimNumber(polar.angle)}${unit}`;
}

type ComplexToken = { kind: "number" | "name" | "operator" | "open" | "close" | "polar"; value: string };

const COMPLEX_FUNCTIONS = new Set(["sqrt", "abs", "arg", "conj", "re", "im"]);
const COMPLEX_TOKEN = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z]+|[(),+\-−*/^×÷∠]/y;

function tokenizeComplex(source: string): ComplexToken[] {
  if (source.length > 256) throw new Error("Keep a complex expression under 257 characters.");
  const tokens: ComplexToken[] = [];
  let offset = 0;
  let depth = 0;
  while (offset < source.length) {
    if (/\s/.test(source[offset])) { offset++; continue; }
    COMPLEX_TOKEN.lastIndex = offset;
    const match = COMPLEX_TOKEN.exec(source);
    if (!match) throw new Error(`Unsupported character at position ${offset + 1}.`);
    const raw = match[0];
    offset = COMPLEX_TOKEN.lastIndex;
    if (/^(?:\d|\.)/.test(raw)) tokens.push({ kind: "number", value: raw });
    else if (raw === "−") tokens.push({ kind: "operator", value: "-" });
    else if (raw === "×") tokens.push({ kind: "operator", value: "*" });
    else if (raw === "÷") tokens.push({ kind: "operator", value: "/" });
    else if (raw === "(") { depth++; if (depth > 64) throw new Error("A complex expression may nest at most 64 parentheses deep."); tokens.push({ kind: "open", value: raw }); }
    else if (raw === ")") { depth--; if (depth < 0) throw new Error("Unexpected closing parenthesis."); tokens.push({ kind: "close", value: raw }); }
    else if (raw === ",") tokens.push({ kind: "operator", value: "," });
    else if (raw === "∠") tokens.push({ kind: "polar", value: raw });
    else if (COMPLEX_FUNCTIONS.has(raw.toLowerCase()) || raw.toLowerCase() === "i") tokens.push({ kind: "name", value: raw.toLowerCase() });
    else if (/^[A-Za-z]+$/.test(raw)) throw new Error(`Unknown complex symbol “${raw}”.`);
    else tokens.push({ kind: "operator", value: raw });
    if (tokens.length > 128) throw new Error("A complex expression may contain at most 128 tokens.");
  }
  if (depth !== 0) throw new Error("Add a closing parenthesis.");
  return tokens;
}

class ComplexParser {
  private index = 0;
  private readonly tokens: ComplexToken[];
  private readonly angleUnit: AngleUnit;
  constructor(tokens: ComplexToken[], angleUnit: AngleUnit) {
    this.tokens = tokens;
    this.angleUnit = angleUnit;
  }
  private peek() { return this.tokens[this.index]; }
  private take() { return this.tokens[this.index++]; }
  parse(): ComplexValue {
    if (!this.tokens.length) throw new Error("Enter a complex expression to calculate.");
    const value = this.additive();
    if (this.index !== this.tokens.length) throw new Error(`Unexpected “${this.peek()?.value ?? "end"}”.`);
    return value;
  }
  private additive(): ComplexValue {
    let value = this.multiplicative();
    while (this.peek()?.value === "+" || this.peek()?.value === "-") {
      const operator = this.take().value;
      const right = this.multiplicative();
      value = operator === "+" ? complexAdd(value, right) : complexSubtract(value, right);
    }
    return value;
  }
  private startsValue(token?: ComplexToken) {
    return token?.kind === "number" || token?.kind === "name" || token?.kind === "open";
  }
  private multiplicative(): ComplexValue {
    let value = this.unary();
    while (true) {
      const token = this.peek();
      if (token?.value === "*" || token?.value === "/") {
        const operator = this.take().value;
        const right = this.unary();
        value = operator === "*" ? complexMultiply(value, right) : complexDivide(value, right);
      } else if (token?.kind === "polar") {
        this.take();
        const angle = this.unary();
        value = complexFromPolar(value, angle, this.angleUnit);
      } else if (this.startsValue(token)) {
        value = complexMultiply(value, this.unary());
      } else break;
    }
    return value;
  }
  private unary(): ComplexValue {
    if (this.peek()?.value === "+") { this.take(); return this.unary(); }
    if (this.peek()?.value === "-") { this.take(); return complexNegate(this.unary()); }
    return this.power();
  }
  private power(): ComplexValue {
    let value = this.primary();
    if (this.peek()?.value === "^") {
      this.take();
      value = complexPower(value, this.unary());
    }
    return value;
  }
  private primary(): ComplexValue {
    const token = this.take();
    if (!token) throw new Error("Complete the complex expression before calculating.");
    if (token.kind === "number") {
      const exact = exactRationalFromLiteral(token.value);
      const numeric = exactRationalToNumber(exact);
      if (!Number.isFinite(numeric)) throw new Error("That number is outside the supported range.");
      return fromExact(exact, makeExactRational(0n));
    }
    if (token.kind === "open") {
      const value = this.additive();
      if (this.peek()?.kind !== "close") throw new Error("Add a closing parenthesis.");
      this.take();
      return value;
    }
    if (token.kind === "name") {
      if (token.value === "i") return fromExact(makeExactRational(0n), makeExactRational(1n));
      if (!COMPLEX_FUNCTIONS.has(token.value)) throw new Error(`Unknown complex symbol “${token.value}”.`);
      if (this.peek()?.kind !== "open") throw new Error(`Add parentheses after ${token.value}.`);
      this.take();
      const args: ComplexValue[] = [];
      if (this.peek()?.kind !== "close") {
        args.push(this.additive());
        while (this.peek()?.value === ",") { this.take(); args.push(this.additive()); }
      }
      if (this.peek()?.kind !== "close") throw new Error("Add a closing parenthesis to the function.");
      this.take();
      return this.applyFunction(token.value, args);
    }
    throw new Error(`Expected a number, i or opening parenthesis, found “${token.value}”.`);
  }
  private applyFunction(name: string, args: ComplexValue[]): ComplexValue {
    if (args.length !== 1) throw new Error(`${name} requires one argument.`);
    const [value] = args;
    if (name === "sqrt") return complexSqrt(value);
    if (name === "abs") {
      const magnitude = complexAbs(value);
      if (magnitude.exact) return fromExact(magnitude.exact, makeExactRational(0n));
      return complexFromNumbers(magnitude.value, 0);
    }
    if (name === "arg") {
      const angle = this.angleUnit === "DEG" ? Math.atan2(value.im, value.re) * 180 / Math.PI : this.angleUnit === "GRAD" ? Math.atan2(value.im, value.re) * 200 / Math.PI : Math.atan2(value.im, value.re);
      return complexFromNumbers(angle, 0);
    }
    if (name === "conj") return complexConjugate(value);
    if (name === "re") return fromExact(value.exactRe ?? makeExactRational(0n), makeExactRational(0n));
    if (name === "im") return value.exactIm ? fromExact(value.exactIm, makeExactRational(0n)) : complexFromNumbers(value.im, 0);
    throw new Error(`Unknown function ${name}.`);
  }
}

export function evaluateComplexExpression(source: string, angleUnit: AngleUnit = "RAD"): ComplexEvaluation {
  if (!source.trim()) return { ok: false, code: "empty", message: "Enter a complex expression to calculate." };
  try {
    const tokens = tokenizeComplex(source);
    const value = new ComplexParser(tokens, angleUnit).parse();
    const exact = Boolean(value.exactRe && value.exactIm);
    const steps = [
      exact ? "Evaluated with exact rational real and imaginary components." : "Evaluated with ECMAScript Math floating-point approximations.",
      `Rectangular form: ${formatComplex(value)}.`,
      `Polar form: ${formatComplexPolar(value, angleUnit)}.`,
    ];
    return {
      ok: true,
      value,
      valueText: formatComplex(value),
      polarText: formatComplexPolar(value, angleUnit),
      representation: exact ? "exact-rational-complex" : "numerical-approximation",
      steps,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The complex expression could not be evaluated.";
    const code = /Division by zero/.test(message)
      ? "division-by-zero"
      : /under 257|at most 128|nest at most|outside the supported|limited to/.test(message)
        ? "range"
        : /Unknown complex symbol|requires|undefined|Zero cannot/.test(message)
          ? "domain"
          : "syntax";
    return { ok: false, code, message };
  }
}