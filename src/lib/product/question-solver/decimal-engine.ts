import Decimal from "decimal.js";
import type { EngineAnswer, EngineExecution, PlannedOperation, VerificationResult } from "./contracts.ts";
import { UQS_LIMITS } from "./contracts.ts";
import { evaluateScientificExpression } from "../scientific-expression.ts";

type DecimalOperation = Extract<PlannedOperation, { kind: "decimal" }>;
type LocalDecimal = ReturnType<typeof Decimal.clone>;
type DecimalValue = InstanceType<typeof Decimal>;

const ROUNDING_MAP: Record<string, Decimal.Rounding> = {
  ROUND_UP: Decimal.ROUND_UP,
  ROUND_DOWN: Decimal.ROUND_DOWN,
  ROUND_CEIL: Decimal.ROUND_CEIL,
  ROUND_FLOOR: Decimal.ROUND_FLOOR,
  ROUND_HALF_UP: Decimal.ROUND_HALF_UP,
  ROUND_HALF_DOWN: Decimal.ROUND_HALF_DOWN,
  ROUND_HALF_EVEN: Decimal.ROUND_HALF_EVEN,
  ROUND_HALF_CEIL: Decimal.ROUND_HALF_CEIL,
  ROUND_HALF_FLOOR: Decimal.ROUND_HALF_FLOOR,
};

type DecimalFailure = { ok: false; code: string; message: string };
type DecimalSuccess = { ok: true; value: DecimalValue; exact: boolean };

type DecimalToken =
  | { kind: "number"; text: string }
  | { kind: "op"; text: string }
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "postfix" }
  | { kind: "name"; text: string };

function fail(code: string, message: string): DecimalFailure {
  return { ok: false, code, message };
}

function tokenize(source: string): { ok: true; tokens: DecimalToken[] } | DecimalFailure {
  if (!source || !source.trim()) return fail("empty", "Enter a decimal arithmetic expression.");
  if (source.length > UQS_LIMITS.maxExpressionCharacters) return fail("range", `Decimal expressions are limited to ${UQS_LIMITS.maxExpressionCharacters} characters.`);
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(source)) return fail("unsafe", "Expression contains control characters.");
  const normalized = source.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/π/g, "pi");
  const tokens: DecimalToken[] = [];
  let index = 0;
  let depth = 0;
  while (index < normalized.length) {
    const char = normalized[index];
    if (/\s/.test(char)) { index += 1; continue; }
    if (tokens.length >= 256) return fail("range", "Decimal expression exceeds the 256-token limit.");
    if (/[0-9.]/.test(char)) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(normalized.slice(index));
      if (!match) return fail("syntax", "Malformed numeric literal in decimal expression.");
      if (match[0].length > UQS_LIMITS.maxNumericLiteralCharacters) return fail("range", "Numeric literal exceeds the decimal expression limit.");
      tokens.push({ kind: "number", text: match[0] });
      index += match[0].length;
      continue;
    }
    if (char === "(") {
      depth += 1;
      if (depth > UQS_LIMITS.maxLatexDepth) return fail("range", "Decimal expression nesting exceeds the limit.");
      tokens.push({ kind: "open" });
      index += 1;
      continue;
    }
    if (char === ")") {
      depth -= 1;
      if (depth < 0) return fail("syntax", "Unexpected closing parenthesis in decimal expression.");
      tokens.push({ kind: "close" });
      index += 1;
      continue;
    }
    if ("+-*/^".includes(char)) {
      tokens.push({ kind: "op", text: char });
      index += 1;
      continue;
    }
    if (char === "%") {
      tokens.push({ kind: "postfix" });
      index += 1;
      continue;
    }
    if (/[A-Za-z]/.test(char)) {
      const match = /^[A-Za-z]+/.exec(normalized.slice(index));
      const name = match?.[0] ?? char;
      if (name !== "sqrt" && name !== "pi") return fail("unsupported", `Decimal evaluator supports only numeric arithmetic, sqrt(), and pi; found "${name}".`);
      tokens.push({ kind: "name", text: name });
      index += name.length;
      continue;
    }
    return fail("syntax", `Unsupported character "${char}" in decimal expression.`);
  }
  if (depth !== 0) return fail("syntax", "Add a closing parenthesis to the decimal expression.");
  if (!tokens.length) return fail("empty", "Enter a decimal arithmetic expression.");
  return { ok: true, tokens };
}

class DecimalParser {
  private position = 0;
  private readonly tokens: DecimalToken[];
  private readonly D: LocalDecimal;
  private readonly pi: DecimalValue;

  constructor(tokens: DecimalToken[], D: LocalDecimal, pi: DecimalValue) {
    this.tokens = tokens;
    this.D = D;
    this.pi = pi;
  }

  parse(): DecimalSuccess | DecimalFailure {
    const value = this.additive();
    if (!value.ok) return value;
    if (this.position < this.tokens.length) return fail("syntax", "Unexpected trailing content in decimal expression.");
    return value;
  }

  private additive(): DecimalSuccess | DecimalFailure {
    let left = this.multiplicative();
    if (!left.ok) return left;
    while (true) {
      const token = this.tokens[this.position];
      if (!token || token.kind !== "op" || (token.text !== "+" && token.text !== "-")) break;
      this.position += 1;
      const right = this.multiplicative();
      if (!right.ok) return right;
      left = { ok: true, value: token.text === "+" ? left.value.plus(right.value) : left.value.minus(right.value), exact: left.exact && right.exact };
    }
    return left;
  }

  private multiplicative(): DecimalSuccess | DecimalFailure {
    let left = this.unary();
    if (!left.ok) return left;
    while (true) {
      const token = this.tokens[this.position];
      if (!token || token.kind !== "op" || (token.text !== "*" && token.text !== "/")) break;
      this.position += 1;
      const right = this.unary();
      if (!right.ok) return right;
      if (token.text === "/") {
        if (right.value.isZero()) return fail("division-by-zero", "Division by zero is undefined in decimal arithmetic.");
        const quotient: DecimalValue = left.value.div(right.value);
        const exact: boolean = left.exact && right.exact && quotient.times(right.value).eq(left.value);
        left = { ok: true, value: quotient, exact };
      } else {
        left = { ok: true, value: left.value.times(right.value), exact: left.exact && right.exact };
      }
    }
    return left;
  }

  private unary(): DecimalSuccess | DecimalFailure {
    const token = this.tokens[this.position];
    if (token && token.kind === "op" && (token.text === "+" || token.text === "-")) {
      this.position += 1;
      const value = this.unary();
      if (!value.ok) return value;
      return token.text === "-" ? { ...value, value: value.value.neg() } : value;
    }
    return this.power();
  }

  private power(): DecimalSuccess | DecimalFailure {
    const base = this.primary();
    if (!base.ok) return base;
    const token = this.tokens[this.position];
    if (!token || token.kind !== "op" || token.text !== "^") return base;
    this.position += 1;
    const exponent = this.unary();
    if (!exponent.ok) return exponent;
    if (!exponent.value.isFinite() || exponent.value.abs().gt(512)) return fail("range", "Decimal exponents are limited to magnitude 512.");
    if (!base.value.isFinite() || (!base.value.isFinite())) return fail("range", "Decimal base must be finite.");
    if (base.value.isZero() && exponent.value.lt(0)) return fail("division-by-zero", "Zero cannot be raised to a negative power.");
    if (base.value.lt(0) && !exponent.value.isInteger()) return fail("domain", "Negative bases require an integer exponent in the real decimal evaluator.");
    const result = base.value.pow(exponent.value);
    if (!result.isFinite()) return fail("range", "Decimal power result is not finite.");
    let exact = base.exact && exponent.exact && exponent.value.isInteger();
    if (exact && exponent.value.isInteger()) {
      const integerExponent = exponent.value.toNumber();
      if (integerExponent < 0) {
        const power = base.value.pow(-integerExponent);
        exact = result.times(power).eq(1);
      }
    } else {
      exact = false;
    }
    return { ok: true, value: result, exact };
  }

  private primary(): DecimalSuccess | DecimalFailure {
    const token = this.tokens[this.position];
    if (!token) return fail("syntax", "Unexpected end of decimal expression.");
    if (token.kind === "number") {
      this.position += 1;
      const value = new this.D(token.text);
      if (!value.isFinite()) return fail("range", "Numeric literal is outside the supported decimal range.");
      return { ok: true, value, exact: true };
    }
    if (token.kind === "open") {
      this.position += 1;
      const value = this.additive();
      if (!value.ok) return value;
      const closing = this.tokens[this.position];
      if (!closing || closing.kind !== "close") return fail("syntax", "Unbalanced parentheses in decimal expression.");
      this.position += 1;
      return value;
    }
    if (token.kind === "name" && token.text === "pi") {
      this.position += 1;
      return { ok: true, value: this.pi, exact: false };
    }
    if (token.kind === "name" && token.text === "sqrt") {
      this.position += 1;
      const opening = this.tokens[this.position];
      if (!opening || opening.kind !== "open") return fail("syntax", "sqrt requires parentheses.");
      this.position += 1;
      const argument = this.additive();
      if (!argument.ok) return argument;
      const closing = this.tokens[this.position];
      if (!closing || closing.kind !== "close") return fail("syntax", "Add a closing parenthesis after sqrt argument.");
      this.position += 1;
      if (argument.value.lt(0)) return fail("domain", "sqrt requires a nonnegative argument.");
      const root = argument.value.sqrt();
      const exact = argument.exact && root.times(root).eq(argument.value);
      return { ok: true, value: root, exact };
    }
    return fail("syntax", "Expected a number or opening parenthesis in decimal expression.");
  }
}

function parseDecimalInput(text: string, label: string, D: LocalDecimal): { ok: true; value: DecimalValue } | DecimalFailure {
  const trimmed = text.trim();
  if (!trimmed) return fail("syntax", `${label} is required.`);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return fail("syntax", `${label} must be a finite decimal number.`);
  if (trimmed.length > UQS_LIMITS.maxNumericLiteralCharacters) return fail("range", `${label} exceeds the numeric literal limit.`);
  const value = new D(trimmed);
  if (!value.isFinite()) return fail("range", `${label} is outside the supported decimal range.`);
  return { ok: true, value };
}

function evaluateDecimalExpression(expression: string, D: LocalDecimal, pi: DecimalValue): DecimalSuccess | DecimalFailure {
  const tokenized = tokenize(expression);
  if (!tokenized.ok) return tokenized;
  return new DecimalParser(tokenized.tokens, D, pi).parse();
}

// Postfix percent handling is injected before parsing by a small token rewrite pass.
function applyPercentPostfix(expression: string): string {
  return expression.replace(/(\d+(?:\.\d+)?|\))\s*%/g, "$1/100");
}

function formatDecimal(value: DecimalValue, decimalPlaces: number | undefined, currency: string | undefined, rounding: Decimal.Rounding): { display: string; rounded?: string } {
  if (currency) {
    const places = decimalPlaces ?? 2;
    const rounded = value.toDecimalPlaces(places, rounding).toFixed(places);
    return { display: `${currency} ${rounded}`, rounded };
  }
  if (decimalPlaces !== undefined) {
    const rounded = value.toDecimalPlaces(decimalPlaces, rounding).toFixed(decimalPlaces);
    return { display: rounded, rounded };
  }
  return { display: value.toString() };
}

function verifyAgainstScientific(label: string, scientificExpression: string, reported: DecimalValue, precision: number): VerificationResult {
  const independent = evaluateScientificExpression(scientificExpression, "RAD");
  if (!independent.ok) {
    return {
      verified: false,
      method: "Independent scientific-expression engine comparison (not Decimal.js)",
      details: [`Reported Decimal.js result = ${reported.toString()}.`],
      unavailableReason: `Independent scientific evaluator could not evaluate the reference expression: ${independent.message}`,
    };
  }
  const reportedNumber = Number(reported.toString());
  if (!Number.isFinite(reportedNumber)) {
    return {
      verified: false,
      method: "Independent scientific-expression engine comparison (not Decimal.js)",
      details: [`Reported Decimal.js result = ${reported.toString()}.`],
      unavailableReason: "Reported decimal magnitude exceeds the IEEE-754 comparison range.",
    };
  }
  if (independent.exact) {
    const D = Decimal.clone({ precision: Math.min(UQS_LIMITS.maxDecimalPrecision, Math.max(precision, 40)), rounding: Decimal.ROUND_HALF_EVEN });
    const exact = new D(independent.exact.numerator).div(independent.exact.denominator);
    const tolerance = new D(10).pow(-(precision - 4));
    const diff = reported.minus(exact).abs();
    const ok = diff.lte(tolerance.times(D.max(1, exact.abs())));
    return {
      verified: ok,
      method: "Independent exact-rational reference comparison (ExactParser, not Decimal.js)",
      details: [
        `Exact-rational reference ${independent.exact.numerator}/${independent.exact.denominator} converted at ${precision + Math.max(0, precision - 40)} digits gives ${exact.toString()}.`,
        `Absolute difference ${diff.toString()} against tolerance ${tolerance.toString()} (scaled by magnitude).`,
      ],
      ...(ok ? {} : { unavailableReason: "Independent exact-rational reference disagreed with Decimal.js output." }),
    };
  }
  const diff = Math.abs(independent.value - reportedNumber);
  const tolerance = 1e-10 * Math.max(1, Math.abs(independent.value), Math.abs(reportedNumber));
  const ok = diff <= tolerance;
  return {
    verified: ok,
    method: "Independent scientific-expression engine comparison (IEEE-754 double, not Decimal.js)",
    details: [
      `Independent scientific engine value = ${independent.value}.`,
      `Difference from Decimal.js value (converted only for comparison) = ${diff.toExponential(3)}; tolerance = ${tolerance.toExponential(3)}.`,
      `High-precision Decimal.js output was not rounded before this comparison: ${reported.toString()}.`,
    ],
    ...(ok ? {} : { unavailableReason: "Independent double-precision reference disagreed beyond 1e-10 relative tolerance." }),
  };
}

function decimalFailure(operationId: string, code: string, message: string, steps: readonly string[] = []): EngineExecution {
  return { ok: false, engineId: "decimal-high-precision", operationId, code, message, steps };
}

function makeAnswer(text: string, options: Partial<EngineAnswer> & { representation: string }): EngineAnswer {
  return { text, ...options };
}

export function executeDecimalOperation(operationId: string, operation: DecimalOperation): EngineExecution {
  const precision = operation.precision ?? 40;
  if (!Number.isInteger(precision) || precision < 1 || precision > UQS_LIMITS.maxDecimalPrecision) {
    return decimalFailure(operationId, "invalid-precision", `Decimal precision must be an integer from 1 to ${UQS_LIMITS.maxDecimalPrecision}.`);
  }
  const roundingName = operation.rounding ?? "ROUND_HALF_UP";
  const rounding = ROUNDING_MAP[roundingName];
  if (rounding === undefined) return decimalFailure(operationId, "invalid-rounding", `Unknown decimal rounding mode ${roundingName}.`);
  const decimalPlaces = operation.decimalPlaces;
  if (decimalPlaces !== undefined && (!Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > UQS_LIMITS.maxDecimalPrecision)) {
    return decimalFailure(operationId, "invalid-decimal-places", `decimalPlaces must be an integer from 0 to ${UQS_LIMITS.maxDecimalPrecision}.`);
  }
  if (operation.currency !== undefined && !/^[A-Z]{3}$/.test(operation.currency)) {
    return decimalFailure(operationId, "invalid-currency", "currency must be a three-letter uppercase code.");
  }
  const D = Decimal.clone({ precision, rounding, toExpNeg: -40, toExpPos: 40 });
  const pi = Decimal.acos(-1).toSignificantDigits(precision + 2);
  const steps: string[] = [
    `Configure isolated Decimal.js context: precision = ${precision} significant digits, rounding = ${roundingName}.`,
  ];

  if (operation.operation === "evaluate") {
    const raw = operation.expression ?? "";
    const rewritten = applyPercentPostfix(raw.trim());
    const evaluated = evaluateDecimalExpression(rewritten, D, new D(pi.toString()));
    if (!evaluated.ok) return decimalFailure(operationId, evaluated.code, evaluated.message, steps);
    const result = evaluated.value;
    const displayed = formatDecimal(result, decimalPlaces, operation.currency, rounding);
    const exactText = evaluated.exact ? result.toString() : undefined;
    steps.push(`Evaluate ${raw.trim()} with Decimal.js arithmetic.`);
    steps.push(`Raw result = ${result.toString()} (${evaluated.exact ? "exact finite decimal" : "rounded at configured precision/operation"}).`);
    if (displayed.rounded) steps.push(`Display rounding to ${decimalPlaces ?? 2} decimal places = ${displayed.rounded}.`);
    const verification = verifyAgainstScientific("Decimal expression", rewritten.replace(/\bpi\b/g, String(Math.PI)), result, precision);
    return {
      ok: true,
      engineId: "decimal-high-precision",
      operationId,
      answer: makeAnswer(displayed.display, {
        ...(exactText ? { exactText } : {}),
        approximateText: result.toSignificantDigits(Math.min(precision, 32)).toString(),
        ...(displayed.rounded ? { roundedText: displayed.rounded } : {}),
        ...(operation.currency ? { currency: operation.currency, unit: operation.currency } : {}),
        representation: `Decimal.js arbitrary-precision decimal (precision ${precision}, rounding ${roundingName}${evaluated.exact ? ", exact finite result" : ", rounded/inexact result"})`,
        valueText: result.toString(),
      }),
      steps,
      verification,
    };
  }

  if (operation.operation === "simple-interest" || operation.operation === "compound-interest") {
    const principalInput = parseDecimalInput(operation.principal ?? "", "principal", D);
    if (!principalInput.ok) return decimalFailure(operationId, principalInput.code, principalInput.message, steps);
    const rateInput = parseDecimalInput(operation.ratePercent ?? "", "ratePercent", D);
    if (!rateInput.ok) return decimalFailure(operationId, rateInput.code, rateInput.message, steps);
    const yearsInput = parseDecimalInput(operation.years ?? "", "years", D);
    if (!yearsInput.ok) return decimalFailure(operationId, yearsInput.code, yearsInput.message, steps);
    if (principalInput.value.lt(0) || yearsInput.value.lt(0) || rateInput.value.lt(0)) {
      return decimalFailure(operationId, "domain", "Principal, ratePercent, and years must be nonnegative for this financial decimal operation.", steps);
    }
    if (operation.operation === "simple-interest") {
      const rate = rateInput.value.div(100);
      const interest = principalInput.value.times(rate).times(yearsInput.value);
      const exact = principalInput.value.times(rateInput.value).times(yearsInput.value).div(100).eq(interest);
      const displayed = formatDecimal(interest, decimalPlaces, operation.currency, rounding);
      steps.push(`Simple interest I = P × r × t = ${principalInput.value.toString()} × (${rateInput.value.toString()} / 100) × ${yearsInput.value.toString()}.`);
      steps.push(`I = ${interest.toString()}.`);
      const verification = verifyAgainstScientific(
        "Simple interest",
        `${principalInput.value.toString()} * ${rateInput.value.toString()} / 100 * ${yearsInput.value.toString()}`,
        interest,
        precision,
      );
      return {
        ok: true,
        engineId: "decimal-high-precision",
        operationId,
        answer: makeAnswer(displayed.display, {
          ...(exact ? { exactText: interest.toString() } : {}),
          approximateText: interest.toSignificantDigits(Math.min(precision, 32)).toString(),
          ...(displayed.rounded ? { roundedText: displayed.rounded } : {}),
          ...(operation.currency ? { currency: operation.currency, unit: operation.currency } : {}),
          representation: `Decimal.js arbitrary-precision decimal (precision ${precision}, rounding ${roundingName}); simple-interest reference formula`,
          valueText: interest.toString(),
        }),
        steps,
        verification,
      };
    }
    const compounds = operation.compoundsPerYear ?? 1;
    if (!Number.isInteger(compounds) || compounds < 1 || compounds > 365) {
      return decimalFailure(operationId, "domain", "compoundsPerYear must be an integer from 1 to 365.", steps);
    }
    const periodicRate = rateInput.value.div(100).div(compounds);
    const periodCount = yearsInput.value.times(compounds);
    if (periodCount.abs().gt(10000)) return decimalFailure(operationId, "range", "Compound-interest period count is limited to 10000.");
    const factor = new D(1).plus(periodicRate);
    if (factor.lte(0)) return decimalFailure(operationId, "domain", "Compound-interest growth factor must be positive.", steps);
    const amount = principalInput.value.times(factor.pow(periodCount));
    const displayed = formatDecimal(amount, decimalPlaces, operation.currency, rounding);
    steps.push(`Compound amount A = P × (1 + r / (100 × n))^(n × t) = ${principalInput.value.toString()} × (1 + ${rateInput.value.toString()} / (100 × ${compounds}))^(${compounds} × ${yearsInput.value.toString()}).`);
    steps.push(`A = ${amount.toString()}.`);
    const scientificExpression = `${principalInput.value.toString()} * (1 + ${rateInput.value.toString()} / (100 * ${compounds}))^(${compounds} * ${yearsInput.value.toString()})`;
    const verification = verifyAgainstScientific("Compound interest", scientificExpression, amount, precision);
    return {
      ok: true,
      engineId: "decimal-high-precision",
      operationId,
      answer: makeAnswer(displayed.display, {
        approximateText: amount.toSignificantDigits(Math.min(precision, 32)).toString(),
        ...(displayed.rounded ? { roundedText: displayed.rounded } : {}),
        ...(operation.currency ? { currency: operation.currency, unit: operation.currency } : {}),
        representation: `Decimal.js arbitrary-precision decimal (precision ${precision}, rounding ${roundingName}); compound-interest reference formula`,
        valueText: amount.toString(),
      }),
      steps,
      verification,
    };
  }

  if (operation.operation === "percent-of") {
    const percentInput = parseDecimalInput(operation.percent ?? "", "percent", D);
    if (!percentInput.ok) return decimalFailure(operationId, percentInput.code, percentInput.message, steps);
    const valueInput = parseDecimalInput(operation.value ?? "", "value", D);
    if (!valueInput.ok) return decimalFailure(operationId, valueInput.code, valueInput.message, steps);
    const result = valueInput.value.times(percentInput.value).div(100);
    const displayed = formatDecimal(result, decimalPlaces, operation.currency, rounding);
    steps.push(`Percent of a value = value × percent / 100 = ${valueInput.value.toString()} × ${percentInput.value.toString()} / 100.`);
    steps.push(`Result = ${result.toString()}.`);
    const verification = verifyAgainstScientific(
      "Percent of value",
      `${valueInput.value.toString()} * ${percentInput.value.toString()} / 100`,
      result,
      precision,
    );
    return {
      ok: true,
      engineId: "decimal-high-precision",
      operationId,
      answer: makeAnswer(displayed.display, {
        exactText: result.toString(),
        approximateText: result.toSignificantDigits(Math.min(precision, 32)).toString(),
        ...(displayed.rounded ? { roundedText: displayed.rounded } : {}),
        ...(operation.currency ? { currency: operation.currency, unit: operation.currency } : {}),
        representation: `Decimal.js arbitrary-precision decimal (precision ${precision}, rounding ${roundingName}); exact percent-of calculation`,
        valueText: result.toString(),
      }),
      steps,
      verification,
    };
  }

  if (operation.operation === "round") {
    const valueInput = parseDecimalInput(operation.value ?? "", "value", D);
    if (!valueInput.ok) return decimalFailure(operationId, valueInput.code, valueInput.message, steps);
    const places = decimalPlaces ?? 0;
    if (!Number.isInteger(places) || places < 0 || places > UQS_LIMITS.maxDecimalPrecision) {
      return decimalFailure(operationId, "invalid-decimal-places", `decimalPlaces must be an integer from 0 to ${UQS_LIMITS.maxDecimalPrecision}.`, steps);
    }
    const rounded = valueInput.value.toDecimalPlaces(places, rounding);
    const displayed = formatDecimal(rounded, places, operation.currency, rounding);
    steps.push(`Round ${valueInput.value.toString()} to ${places} decimal places using ${roundingName}.`);
    steps.push(`Rounded value = ${rounded.toFixed(places)}.`);
    const unit = new D(10).pow(-places);
    const halfUnit = unit.div(2);
    const halfMode = /^ROUND_HALF_/.test(roundingName);
    const bound = (halfMode ? halfUnit : unit).times(new D("1.0000001"));
    const withinBound = valueInput.value.minus(rounded).abs().lte(bound);
    const verification: VerificationResult = {
      verified: withinBound,
      method: halfMode
        ? "Independent rounding-bound check using configured decimal half-unit step"
        : "Independent directed-rounding-bound check using configured decimal unit step",
      details: [
        `|original − rounded| = ${valueInput.value.minus(rounded).abs().toString()}; ${halfMode ? "half-unit" : "directed unit"} bound = ${(halfMode ? halfUnit : unit).toString()}.`,
        `Rounding direction mode ${roundingName} applied to ${valueInput.value.toString()}.`,
      ],
      ...(withinBound ? {} : { unavailableReason: "Rounded result exceeded the configured rounding unit bound." }),
    };
    return {
      ok: true,
      engineId: "decimal-high-precision",
      operationId,
      answer: makeAnswer(displayed.display, {
        exactText: rounded.toFixed(places),
        roundedText: rounded.toFixed(places),
        ...(operation.currency ? { currency: operation.currency, unit: operation.currency } : {}),
        representation: `Decimal.js arbitrary-precision decimal rounding (precision ${precision}, rounding ${roundingName}, ${places} decimal places)`,
        valueText: rounded.toString(),
      }),
      steps,
      verification,
    };
  }

  return decimalFailure(operationId, "unsupported-operation", `Decimal operation ${String((operation as { operation?: unknown }).operation)} is not supported.`);
}

export function decimalLooksSupported(expression: string): boolean {
  return tokenize(applyPercentPostfix(expression)).ok;
}
