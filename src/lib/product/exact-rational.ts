export type ExactRational = {
  kind: "exact-rational";
  numerator: string;
  denominator: string;
};

const MAX_COMPONENT_BITS = 512;
const MAX_LITERAL_DIGITS = 128;
const MAX_POWER = 512;

export class ExactRationalLimitError extends Error {
  constructor(message: string) { super(message); this.name = "ExactRationalLimitError"; }
}

export class UnsupportedExactRationalError extends Error {
  constructor() { super("This expression requires approximate evaluation."); this.name = "UnsupportedExactRationalError"; }
}

function abs(value: bigint) { return value < 0n ? -value : value; }

function gcd(left: bigint, right: bigint): bigint {
  let a = abs(left);
  let b = abs(right);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function assertBounded(numerator: bigint, denominator: bigint) {
  if (numerator.toString(2).length > MAX_COMPONENT_BITS || denominator.toString(2).length > MAX_COMPONENT_BITS) {
    throw new ExactRationalLimitError(`Exact rational values are limited to ${MAX_COMPONENT_BITS} bits per component.`);
  }
}

export function makeExactRational(numerator: bigint, denominator = 1n): ExactRational {
  if (denominator === 0n) throw new ExactRationalLimitError("Division by zero is undefined.");
  const sign = denominator < 0n ? -1n : 1n;
  let n = numerator * sign;
  let d = abs(denominator);
  const divisor = gcd(n, d) || 1n;
  n /= divisor;
  d /= divisor;
  assertBounded(n, d);
  return { kind: "exact-rational", numerator: n.toString(), denominator: d.toString() };
}

export function exactRationalFromLiteral(literal: string): ExactRational {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(literal);
  if (!match || (!match[2] && !match[3])) throw new UnsupportedExactRationalError();
  const [, signText, whole = "", fraction = "", exponentText = "0"] = match;
  const digits = `${whole || "0"}${fraction}`;
  if (digits.length > MAX_LITERAL_DIGITS) throw new ExactRationalLimitError(`Exact numeric literals are limited to ${MAX_LITERAL_DIGITS} digits.`);
  const exponent = Number(exponentText);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 128) throw new ExactRationalLimitError("Exact decimal exponents are limited to ±128.");
  const scale = fraction.length - exponent;
  let numerator = BigInt(digits || "0") * (signText === "-" ? -1n : 1n);
  let denominator = 1n;
  if (scale > 0) denominator = 10n ** BigInt(scale);
  else if (scale < 0) numerator *= 10n ** BigInt(-scale);
  return makeExactRational(numerator, denominator);
}

function parts(value: ExactRational): [bigint, bigint] { return [BigInt(value.numerator), BigInt(value.denominator)]; }

export function addExactRational(left: ExactRational, right: ExactRational): ExactRational {
  const [a, b] = parts(left); const [c, d] = parts(right);
  return makeExactRational(a * d + c * b, b * d);
}

export function subtractExactRational(left: ExactRational, right: ExactRational): ExactRational {
  const [a, b] = parts(left); const [c, d] = parts(right);
  return makeExactRational(a * d - c * b, b * d);
}

export function multiplyExactRational(left: ExactRational, right: ExactRational): ExactRational {
  const [a, b] = parts(left); const [c, d] = parts(right);
  return makeExactRational(a * c, b * d);
}

export function divideExactRational(left: ExactRational, right: ExactRational): ExactRational {
  const [a, b] = parts(left); const [c, d] = parts(right);
  if (c === 0n) throw new ExactRationalLimitError("Division by zero is undefined.");
  return makeExactRational(a * d, b * c);
}

export function powerExactRational(value: ExactRational, exponent: number): ExactRational {
  if (!Number.isInteger(exponent) || Math.abs(exponent) > MAX_POWER) throw new ExactRationalLimitError(`Exact integer powers are limited to ±${MAX_POWER}.`);
  const [n, d] = parts(value);
  if (exponent < 0 && n === 0n) throw new ExactRationalLimitError("Zero cannot be raised to a negative power.");
  const nBits = n === 0n ? 0 : n.toString(2).length;
  const dBits = d.toString(2).length;
  if ((Math.max(nBits, dBits) * Math.abs(exponent)) > MAX_COMPONENT_BITS + Math.abs(exponent)) {
    throw new ExactRationalLimitError(`Exact rational values are limited to ${MAX_COMPONENT_BITS} bits per component.`);
  }
  const power = BigInt(Math.abs(exponent));
  return exponent < 0 ? makeExactRational(d ** power * (n < 0n && exponent % 2 ? -1n : 1n), abs(n) ** power) : makeExactRational(n ** power, d ** power);
}

export function factorialExactRational(value: ExactRational): ExactRational {
  const [numerator, denominator] = parts(value);
  if (denominator !== 1n || numerator < 0n || numerator > 170n) throw new ExactRationalLimitError("Factorial requires a whole number from 0 to 170.");
  let result = 1n;
  for (let number = 2n; number <= numerator; number++) result *= number;
  return makeExactRational(result);
}

function leadingMagnitude(value: bigint) {
  const digits = abs(value).toString();
  const head = digits.slice(0, 16);
  const mantissa = Number(head[0] + (head.length > 1 ? `.${head.slice(1)}` : ""));
  return { digits, mantissa };
}

export function exactRationalToNumber(value: ExactRational): number {
  const [numerator, denominator] = parts(value);
  if (numerator === 0n) return 0;
  const n = leadingMagnitude(numerator);
  const d = leadingMagnitude(denominator);
  const exponent = n.digits.length - d.digits.length;
  if (exponent > 308) return numerator < 0n ? -Infinity : Infinity;
  if (exponent < -324) return numerator < 0n ? -0 : 0;
  const magnitude = (n.mantissa / d.mantissa) * (10 ** exponent);
  return numerator < 0n ? -magnitude : magnitude;
}

export function formatExactRational(value: ExactRational): string {
  const [numerator, denominator] = parts(value);
  if (denominator === 1n) return numerator.toString();
  const sign = numerator < 0n ? "−" : "";
  const magnitude = abs(numerator);
  const whole = magnitude / denominator;
  const remainder = magnitude % denominator;
  return whole === 0n ? `${sign}${remainder}/${denominator}` : `${sign}${whole} ${remainder}/${denominator}`;
}

export function formatExactRationalImproper(value: ExactRational): string {
  return value.denominator === "1" ? value.numerator : `${value.numerator}/${value.denominator}`;
}

export function toExactRationalExpression(value: ExactRational): string {
  return value.denominator === "1" ? value.numerator : `(${value.numerator}/${value.denominator})`;
}

export function isZeroExactRational(value: ExactRational): boolean {
  return value.numerator === "0";
}

export function negateExactRational(value: ExactRational): ExactRational {
  return makeExactRational(-BigInt(value.numerator), BigInt(value.denominator));
}

export function absExactRational(value: ExactRational): ExactRational {
  return makeExactRational(abs(BigInt(value.numerator)), BigInt(value.denominator));
}

export function compareExactRational(left: ExactRational, right: ExactRational): -1 | 0 | 1 {
  const [a, b] = parts(left); const [c, d] = parts(right);
  const difference = a * d - c * b;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export function exactRationalFromText(text: string): ExactRational {
  const normalized = text.trim().replace(/−/g, "-");
  if (!normalized) throw new UnsupportedExactRationalError();
  const fraction = normalized.split("/");
  if (fraction.length === 1) return exactRationalFromLiteral(normalized);
  if (fraction.length === 2 && fraction[0].trim() && fraction[1].trim()) {
    return divideExactRational(exactRationalFromLiteral(fraction[0].trim()), exactRationalFromLiteral(fraction[1].trim()));
  }
  throw new UnsupportedExactRationalError();
}

function integerSquareRoot(value: bigint): bigint {
  if (value < 2n) return value;
  let estimate = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  while (true) {
    const next = (estimate + value / estimate) >> 1n;
    if (next >= estimate) return estimate;
    estimate = next;
  }
}

export function exactRationalSqrt(value: ExactRational): ExactRational | null {
  const [numerator, denominator] = parts(value);
  if (numerator < 0n) return null;
  const n = integerSquareRoot(numerator);
  const d = integerSquareRoot(denominator);
  if (n * n === numerator && d * d === denominator) return makeExactRational(n, d);
  return null;
}
