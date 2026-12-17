import {
  ExactRationalLimitError,
  UnsupportedExactRationalError,
  addExactRational,
  compareExactRational,
  divideExactRational,
  exactRationalFromText,
  exactRationalSqrt,
  exactRationalToNumber,
  formatExactRationalImproper,
  isZeroExactRational,
  makeExactRational,
  multiplyExactRational,
  negateExactRational,
  powerExactRational,
  subtractExactRational,
  type ExactRational,
} from "./exact-rational.ts";
import {
  complexAbs,
  complexAdd,
  complexFromExact,
  complexFromNumbers,
  complexMultiply,
  formatComplex,
} from "./complex-arithmetic.ts";
import { evaluateScientificExpression } from "./scientific-expression.ts";
import type { Verification } from "./linear-algebra.ts";

export type EquationErrorCode = "empty" | "syntax" | "unsupported" | "domain" | "division-by-zero" | "range";

export type EquationRoot = {
  form: string;
  exact: ExactRational | null;
  approximate: number | null;
  exactComplex: { re: ExactRational; im: ExactRational } | null;
  approximateComplex: { re: number; im: number } | null;
  representation: "exact-rational" | "numerical-approximation" | "exact-rational-complex" | "numerical-approximation-complex";
};

export type EquationSolution =
  | {
      ok: true;
      kind: "linear" | "quadratic" | "identity" | "no-solution";
      variable: string;
      equation: string;
      roots: EquationRoot[];
      resultText: string;
      representation: "exact-rational" | "numerical-approximation" | "exact-rational-complex" | "numerical-approximation-complex" | "mixed" | "identity" | "no-solution";
      steps: string[];
      verification: Verification;
    }
  | { ok: false; code: EquationErrorCode; message: string };

export type SimultaneousSolution =
  | {
      ok: true;
      kind: "simultaneous";
      variables: string[];
      equations: string[];
      solution: Record<string, EquationRoot>;
      resultText: string;
      representation: "exact-rational" | "no-solution" | "infinite";
      steps: string[];
      verification: Verification;
    }
  | { ok: false; code: EquationErrorCode; message: string };

export type SubstitutionResult =
  | {
      ok: true;
      kind: "substitution";
      expression: string;
      substitutedExpression: string;
      assignments: Record<string, string>;
      resultText: string;
      value: number;
      exact: ExactRational | null;
      representation: "exact-rational" | "floating-point" | "numerical-approximation";
      steps: string[];
      verification: Verification;
    }
  | { ok: false; code: EquationErrorCode; message: string };

class EquationInputError extends Error {
  code: EquationErrorCode;
  constructor(code: EquationErrorCode, message: string) {
    super(message);
    this.name = "EquationInputError";
    this.code = code;
  }
}

const SUPERSCRIPTS: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+" };
const ALLOWED_VARIABLE_LETTERS = new Set("abcdtnmuvwxyz".split(""));
const KNOWN_FUNCTIONS = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "log", "ln", "logbase", "sqrt", "cbrt", "nroot", "exp", "abs", "dms", "rand", "randint", "npr", "ncr", "det", "inv"]);

export function normalizeStructuredMathText(source: string) {
  const withSuperscripts = source.replace(/([A-Za-z0-9)])([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+)/g, (_, base: string, script: string) => `${base}^${[...script].map((character) => SUPERSCRIPTS[character] ?? character).join("")}`);
  return withSuperscripts
    .replace(/[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (character) => SUPERSCRIPTS[character] ?? character)
    .replace(/−/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/＝/g, "=")
    .trim();
}

type Poly = Map<string, ExactRational>;

type PolyToken = { kind: "number" | "variable" | "operator" | "open" | "close"; value: string };

function parseMonomialKey(key: string): Record<string, number> {
  const monomial: Record<string, number> = {};
  if (!key) return monomial;
  for (const part of key.split("*")) {
    const [variable, exponent] = part.split("^");
    monomial[variable] = Number(exponent ?? "1");
  }
  return monomial;
}

function serializeMonomial(monomial: Record<string, number>): string {
  return Object.entries(monomial)
    .filter(([, exponent]) => exponent > 0)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([variable, exponent]) => exponent === 1 ? variable : `${variable}^${exponent}`)
    .join("*");
}

function addTerm(poly: Poly, key: string, coefficient: ExactRational) {
  if (isZeroExactRational(coefficient)) return;
  const current = poly.get(key);
  const next = current ? addExactRational(current, coefficient) : coefficient;
  if (isZeroExactRational(next)) poly.delete(key);
  else poly.set(key, next);
}

function constantPoly(value: ExactRational): Poly {
  const poly: Poly = new Map();
  if (!isZeroExactRational(value)) poly.set("", value);
  return poly;
}

function polyAdd(left: Poly, right: Poly): Poly {
  const result: Poly = new Map(left);
  for (const [key, value] of right) addTerm(result, key, value);
  return result;
}

function polyNegate(poly: Poly): Poly {
  const result: Poly = new Map();
  for (const [key, value] of poly) addTerm(result, key, negateExactRational(value));
  return result;
}

function polySubtract(left: Poly, right: Poly): Poly {
  return polyAdd(left, polyNegate(right));
}

function polyMultiply(left: Poly, right: Poly): Poly {
  const result: Poly = new Map();
  for (const [leftKey, leftValue] of left) {
    for (const [rightKey, rightValue] of right) {
      const leftMonomial = parseMonomialKey(leftKey);
      const rightMonomial = parseMonomialKey(rightKey);
      for (const [variable, exponent] of Object.entries(rightMonomial)) leftMonomial[variable] = (leftMonomial[variable] ?? 0) + exponent;
      addTerm(result, serializeMonomial(leftMonomial), multiplyExactRational(leftValue, rightValue));
      if (result.size > 128) throw new EquationInputError("range", "Polynomial expansion exceeded the 128-term bound.");
    }
  }
  return result;
}

function constantValue(poly: Poly): ExactRational | null {
  if (poly.size === 0) return makeExactRational(0n);
  if (poly.size === 1 && poly.has("")) return poly.get("") ?? makeExactRational(0n);
  return null;
}

function polyDivideByConstant(dividend: Poly, divisor: ExactRational): Poly {
  if (isZeroExactRational(divisor)) throw new EquationInputError("division-by-zero", "Division by zero is undefined.");
  const result: Poly = new Map();
  for (const [key, value] of dividend) addTerm(result, key, divideExactRational(value, divisor));
  return result;
}

function polyPower(base: Poly, exponent: number): Poly {
  let result = constantPoly(makeExactRational(1n));
  for (let step = 0; step < exponent; step++) result = polyMultiply(result, base);
  return result;
}

function tokenizePolynomial(source: string, allowedVariables: Set<string>): PolyToken[] {
  if (source.length > 512) throw new EquationInputError("range", "Keep each equation side under 513 characters.");
  const tokens: PolyToken[] = [];
  let offset = 0;
  let depth = 0;
  while (offset < source.length) {
    const character = source[offset];
    if (/\s/.test(character)) { offset++; continue; }
    const numberMatch = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(offset));
    if (numberMatch) {
      tokens.push({ kind: "number", value: numberMatch[0] });
      offset += numberMatch[0].length;
    } else if (/[A-Za-z]/.test(character)) {
      const letterMatch = /^[A-Za-z]+/.exec(source.slice(offset));
      const run = letterMatch ? letterMatch[0] : character;
      offset += run.length;
      const lower = run.toLowerCase();
      if (KNOWN_FUNCTIONS.has(lower)) throw new EquationInputError("unsupported", `Function “${run}” is not supported in polynomial equations.`);
      const letters = lower.split("");
      if (letters.some((letter) => !ALLOWED_VARIABLE_LETTERS.has(letter) || !allowedVariables.has(letter))) {
        throw new EquationInputError("unsupported", `Unsupported symbol “${run}”. Only polynomial expressions in ${[...allowedVariables].join(", ")} are supported.`);
      }
      for (const letter of letters) tokens.push({ kind: "variable", value: letter });
    } else if (character === "(") {
      depth++;
      if (depth > 32) throw new EquationInputError("range", "An equation side may nest at most 32 parentheses deep.");
      tokens.push({ kind: "open", value: character });
      offset++;
    } else if (character === ")") {
      depth--;
      if (depth < 0) throw new EquationInputError("syntax", "Unexpected closing parenthesis.");
      tokens.push({ kind: "close", value: character });
      offset++;
    } else if ("+-*/^".includes(character)) {
      tokens.push({ kind: "operator", value: character });
      offset++;
    } else {
      throw new EquationInputError("syntax", `Unsupported character “${character}” at position ${offset + 1}.`);
    }
    if (tokens.length > 256) throw new EquationInputError("range", "An equation side may contain at most 256 tokens.");
  }
  if (depth !== 0) throw new EquationInputError("syntax", "Add a closing parenthesis.");
  return tokens;
}

class PolynomialParser {
  private index = 0;
  private readonly tokens: PolyToken[];
  constructor(tokens: PolyToken[]) { this.tokens = tokens; }
  private peek() { return this.tokens[this.index]; }
  private take() { return this.tokens[this.index++]; }
  parse(): Poly {
    if (!this.tokens.length) throw new EquationInputError("empty", "Enter an expression side to evaluate.");
    const result = this.additive();
    if (this.index !== this.tokens.length) throw new EquationInputError("syntax", `Unexpected “${this.peek()?.value ?? "end"}”.`);
    return result;
  }
  private additive(): Poly {
    let value = this.multiplicative();
    while (this.peek()?.value === "+" || this.peek()?.value === "-") {
      const operator = this.take().value;
      const right = this.multiplicative();
      value = operator === "+" ? polyAdd(value, right) : polySubtract(value, right);
    }
    return value;
  }
  private startsValue(token?: PolyToken) {
    return token?.kind === "number" || token?.kind === "variable" || token?.kind === "open";
  }
  private multiplicative(): Poly {
    let value = this.unary();
    while (true) {
      const token = this.peek();
      if (token?.value === "*" || token?.value === "/") {
        const operator = this.take().value;
        const right = this.unary();
        if (operator === "*") value = polyMultiply(value, right);
        else {
          const divisor = constantValue(right);
          if (!divisor) throw new EquationInputError("unsupported", "Division by a variable expression is not supported; only polynomial equations are supported.");
          value = polyDivideByConstant(value, divisor);
        }
      } else if (this.startsValue(token)) {
        value = polyMultiply(value, this.unary());
      } else break;
    }
    return value;
  }
  private unary(): Poly {
    if (this.peek()?.value === "+") { this.take(); return this.unary(); }
    if (this.peek()?.value === "-") { this.take(); return polyNegate(this.unary()); }
    return this.power();
  }
  private power(): Poly {
    let value = this.primary();
    if (this.peek()?.value === "^") {
      this.take();
      const exponentPoly = this.unary();
      const exponent = constantValue(exponentPoly);
      if (!exponent || exponent.denominator !== "1") throw new EquationInputError("unsupported", "Polynomial exponents must be whole numbers from 0 to 6.");
      const integer = Number(exponent.numerator);
      if (!Number.isInteger(integer) || integer < 0 || integer > 6) throw new EquationInputError("unsupported", "Polynomial exponents must be whole numbers from 0 to 6.");
      value = polyPower(value, integer);
    }
    return value;
  }
  private primary(): Poly {
    const token = this.take();
    if (!token) throw new EquationInputError("syntax", "Complete the equation side before solving.");
    if (token.kind === "number") {
      try {
        return constantPoly(exactRationalFromText(token.value));
      } catch (error) {
        if (error instanceof ExactRationalLimitError) throw new EquationInputError("range", error.message);
        throw new EquationInputError("syntax", `Invalid number “${token.value}”.`);
      }
    }
    if (token.kind === "variable") {
      const poly: Poly = new Map();
      poly.set(token.value, makeExactRational(1n));
      return poly;
    }
    if (token.kind === "open") {
      const value = this.additive();
      if (this.peek()?.kind !== "close") throw new EquationInputError("syntax", "Add a closing parenthesis.");
      this.take();
      return value;
    }
    throw new EquationInputError("syntax", `Unexpected “${token.value}”.`);
  }
}

function parsePolynomialSide(side: string, allowedVariables: Set<string>): Poly {
  return new PolynomialParser(tokenizePolynomial(side, allowedVariables)).parse();
}

function detectVariables(text: string): string[] {
  const variables: string[] = [];
  for (const match of text.matchAll(/[A-Za-z]+/g)) {
    const run = match[0];
    const lower = run.toLowerCase();
    if (KNOWN_FUNCTIONS.has(lower)) throw new EquationInputError("unsupported", `Function “${run}” is not supported in polynomial equations.`);
    for (const letter of lower) {
      if (!ALLOWED_VARIABLE_LETTERS.has(letter)) throw new EquationInputError("unsupported", `Unsupported symbol “${run}”. Supported equation variables are single letters a–d, t, n, m, u–z; e and i are reserved.`);
      if (!variables.includes(letter)) variables.push(letter);
    }
  }
  return variables;
}

function splitEquation(equation: string) {
  const normalized = normalizeStructuredMathText(equation);
  const parts = normalized.split("=");
  if (parts.length !== 2) throw new EquationInputError("syntax", "Enter an equation with exactly one equals sign.");
  if (!parts[0].trim() || !parts[1].trim()) throw new EquationInputError("syntax", "Enter expressions on both sides of the equals sign.");
  return { normalized, left: parts[0].trim(), right: parts[1].trim() };
}

function polynomialEquation(equation: string, allowedVariables: Set<string>) {
  const { normalized, left, right } = splitEquation(equation);
  const difference = polySubtract(parsePolynomialSide(left, allowedVariables), parsePolynomialSide(right, allowedVariables));
  return { normalized, left, right, difference };
}

type Univariate = { coefficients: ExactRational[]; degree: number };

function univariateCoefficients(poly: Poly, variable: string): Univariate {
  const coefficients: ExactRational[] = [makeExactRational(0n)];
  let degree = 0;
  for (const [key, coefficient] of poly) {
    const monomial = parseMonomialKey(key);
    for (const [name, exponent] of Object.entries(monomial)) {
      if (name !== variable && exponent > 0) throw new EquationInputError("unsupported", "Use the simultaneous equation solver for equations with more than one variable.");
    }
    const exponent = monomial[variable] ?? 0;
    if (exponent > 4) throw new EquationInputError("unsupported", "This solver supports linear and quadratic (degree 2) equations only.");
    degree = Math.max(degree, exponent);
    if (exponent >= coefficients.length) {
      while (coefficients.length <= exponent) coefficients.push(makeExactRational(0n));
    }
    coefficients[exponent] = addExactRational(coefficients[exponent], coefficient);
  }
  while (degree > 0 && isZeroExactRational(coefficients[degree])) degree--;
  return { coefficients, degree };
}

function formatRootExact(value: ExactRational, variable: string): EquationRoot {
  return {
    form: `${variable} = ${formatExactRationalImproper(value)}`,
    exact: value,
    approximate: exactRationalToNumber(value),
    exactComplex: null,
    approximateComplex: null,
    representation: "exact-rational",
  };
}

function radicalTerm(coeff: ExactRational, radicand: number) {
  const coefficient = formatExactRationalImproper(coeff);
  const radical = radicand === 1 ? "1" : `√${radicand}`;
  if (radicand === 1) return coefficient;
  if (coeff.numerator === "1" && coeff.denominator === "1") return radical;
  return coeff.denominator === "1" ? `${coefficient}${radical}` : `(${coefficient})${radical}`;
}

function composeSurd(realPart: ExactRational, sign: 1 | -1, term: string) {
  if (isZeroExactRational(realPart)) return sign > 0 ? term : `−${term}`;
  const realText = formatExactRationalImproper(realPart).replace("-", "−");
  return `${realText} ${sign > 0 ? "+" : "−"} ${term}`;
}

function simplifySqrtRational(value: ExactRational): { coefficient: ExactRational; radicand: number } | null {
  try {
    const numerator = BigInt(value.numerator);
    const denominator = BigInt(value.denominator);
    if (numerator < 0n) return null;
    const product = numerator * denominator;
    if (product > 1000000000000n) return null;
    let remaining = Number(product);
    let square = 1;
    let radicand = 1;
    for (let factor = 2; factor * factor <= remaining; factor++) {
      let exponent = 0;
      while (remaining % factor === 0) { remaining /= factor; exponent++; }
      square *= factor ** Math.floor(exponent / 2);
      if (exponent % 2 === 1) radicand *= factor;
    }
    if (remaining > 1) radicand *= remaining;
    if (radicand === 1) return { coefficient: makeExactRational(BigInt(square), denominator), radicand: 1 };
    return { coefficient: makeExactRational(BigInt(square), denominator), radicand };
  } catch (error) {
    if (error instanceof ExactRationalLimitError) return null;
    return null;
  }
}

function evaluatePolyAtExact(poly: Poly, values: Record<string, ExactRational>): ExactRational {
  let total = makeExactRational(0n);
  for (const [key, coefficient] of poly) {
    const monomial = parseMonomialKey(key);
    let term = coefficient;
    for (const [variable, exponent] of Object.entries(monomial)) {
      const value = values[variable];
      if (!value) return makeExactRational(0n);
      term = multiplyExactRational(term, powerExactRational(value, exponent));
    }
    total = addExactRational(total, term);
  }
  return total;
}

function evaluatePolyAtFloat(poly: Poly, values: Record<string, number>): number {
  let total = 0;
  for (const [key, coefficient] of poly) {
    const monomial = parseMonomialKey(key);
    let term = exactRationalToNumber(coefficient);
    for (const [variable, exponent] of Object.entries(monomial)) term *= (values[variable] ?? 0) ** exponent;
    total += term;
  }
  return total;
}

function verifySides(left: string, right: string, variables: Record<string, { exact: ExactRational | null; value: number }>): Verification {
  const normalizedLeft = normalizeStructuredMathText(left);
  const normalizedRight = normalizeStructuredMathText(right);
  const variableMap: Record<string, { value: number; exact: ExactRational | null }> = {};
  for (const [name, entry] of Object.entries(variables)) variableMap[name.toUpperCase()] = { value: entry.value, exact: entry.exact };
  const leftResult = evaluateScientificExpression(normalizedLeft, "DEG", { variables: variableMap });
  const rightResult = evaluateScientificExpression(normalizedRight, "DEG", { variables: variableMap });
  if (leftResult.ok && rightResult.ok) {
    if (leftResult.exact && rightResult.exact) {
      const verified = leftResult.exact.numerator === rightResult.exact.numerator && leftResult.exact.denominator === rightResult.exact.denominator;
      return {
        verified,
        method: "Independent side-by-side substitution with exact rational arithmetic",
        details: [`Left side = ${formatExactRationalImproper(leftResult.exact)}; right side = ${formatExactRationalImproper(rightResult.exact)}.`],
      };
    }
    const scale = Math.max(1, Math.abs(leftResult.value), Math.abs(rightResult.value));
    const verified = Math.abs(leftResult.value - rightResult.value) <= 1e-9 * scale;
    return {
      verified,
      method: "Independent side-by-side substitution with symbolic expression evaluator",
      details: [`Left side ≈ ${leftResult.value}; right side ≈ ${rightResult.value}.`],
    };
  }
  return {
    verified: false,
    method: "Side-by-side substitution unavailable",
    details: [leftResult.ok ? "" : leftResult.message, rightResult.ok ? "" : rightResult.message].filter(Boolean),
  };
}

function solveQuadratic(variable: string, normalized: string, left: string, right: string, coefficients: ExactRational[], steps: string[]): EquationSolution {
  let [constant, linear, quadratic] = coefficients;
  if (compareExactRational(quadratic, makeExactRational(0n)) < 0) {
    constant = negateExactRational(constant);
    linear = negateExactRational(linear);
    quadratic = negateExactRational(quadratic);
    steps.push("Normalized the coefficient of the squared term to be positive.");
  }
  const a = quadratic, b = linear, c = constant;
  const twoA = multiplyExactRational(a, makeExactRational(2n));
  const discriminant = subtractExactRational(multiplyExactRational(b, b), multiplyExactRational(multiplyExactRational(makeExactRational(4n), a), c));
  steps.push(`Read coefficients a = ${formatExactRationalImproper(a)}, b = ${formatExactRationalImproper(b)}, c = ${formatExactRationalImproper(c)}.`);
  steps.push(`Computed discriminant D = b² − 4ac = ${formatExactRationalImproper(discriminant)}.`);
  const exactDiscriminantSign = compareExactRational(discriminant, makeExactRational(0n));
  const roots: EquationRoot[] = [];
  let representation: "exact-rational" | "numerical-approximation" | "exact-rational-complex" | "numerical-approximation-complex" | "mixed" = "exact-rational";

  if (exactDiscriminantSign === 0) {
    const root = divideExactRational(negateExactRational(b), twoA);
    roots.push(formatRootExact(root, variable));
    roots[0] = { ...roots[0], form: `${variable} = ${formatExactRationalImproper(root)} (repeated root)` };
    steps.push("D = 0, so the quadratic has one repeated real root.");
  } else if (exactDiscriminantSign > 0) {
    const exactSqrt = exactRationalSqrt(discriminant);
    if (exactSqrt) {
      const rootOne = divideExactRational(addExactRational(negateExactRational(b), exactSqrt), twoA);
      const rootTwo = divideExactRational(subtractExactRational(negateExactRational(b), exactSqrt), twoA);
      roots.push(formatRootExact(rootOne, variable), formatRootExact(rootTwo, variable));
      steps.push(`D is a perfect rational square (√D = ${formatExactRationalImproper(exactSqrt)}), so both roots are exact rationals.`);
    } else {
      const simplified = simplifySqrtRational(discriminant);
      const rationalPart = divideExactRational(negateExactRational(b), twoA);
      const discriminantNumber = exactRationalToNumber(discriminant);
      const sqrtNumber = Math.sqrt(discriminantNumber);
      const approximateOne = (-exactRationalToNumber(b) + sqrtNumber) / exactRationalToNumber(twoA);
      const approximateTwo = (-exactRationalToNumber(b) - sqrtNumber) / exactRationalToNumber(twoA);
      if (simplified) {
        const radicalCoefficient = divideExactRational(simplified.coefficient, twoA);
        const term = radicalTerm(radicalCoefficient, simplified.radicand);
        roots.push({
          form: composeSurd(rationalPart, 1, term),
          exact: null,
          approximate: approximateOne,
          exactComplex: null,
          approximateComplex: null,
          representation: "numerical-approximation",
        }, {
          form: composeSurd(rationalPart, -1, term),
          exact: null,
          approximate: approximateTwo,
          exactComplex: null,
          approximateComplex: null,
          representation: "numerical-approximation",
        });
        steps.push(`D is not a perfect square; √D simplified to ${radicalTerm(simplified.coefficient, simplified.radicand)} and roots are presented in exact surd form with decimal approximations.`);
      } else {
        roots.push({
          form: String(Number(approximateOne.toPrecision(12))),
          exact: null,
          approximate: approximateOne,
          exactComplex: null,
          approximateComplex: null,
          representation: "numerical-approximation",
        }, {
          form: String(Number(approximateTwo.toPrecision(12))),
          exact: null,
          approximate: approximateTwo,
          exactComplex: null,
          approximateComplex: null,
          representation: "numerical-approximation",
        });
        steps.push("D is positive but too large for bounded surd simplification; roots are decimal approximations.");
      }
      representation = "numerical-approximation";
    }
  } else {
    const positiveDiscriminant = negateExactRational(discriminant);
    const realPart = divideExactRational(negateExactRational(b), twoA);
    const sqrtNegative = exactRationalSqrt(positiveDiscriminant);
    steps.push("D < 0, so the quadratic has two complex conjugate roots.");
    if (sqrtNegative) {
      const imaginaryPart = divideExactRational(sqrtNegative, twoA);
      const rootOne = complexFromExact(realPart, imaginaryPart);
      const rootTwo = complexFromExact(realPart, negateExactRational(imaginaryPart));
      roots.push({
        form: `${variable} = ${formatComplex(rootOne, { exact: true })}`,
        exact: null,
        approximate: null,
        exactComplex: { re: realPart, im: imaginaryPart },
        approximateComplex: { re: rootOne.re, im: rootOne.im },
        representation: "exact-rational-complex",
      }, {
        form: `${variable} = ${formatComplex(rootTwo, { exact: true })}`,
        exact: null,
        approximate: null,
        exactComplex: { re: realPart, im: negateExactRational(imaginaryPart) },
        approximateComplex: { re: rootTwo.re, im: rootTwo.im },
        representation: "exact-rational-complex",
      });
      representation = "exact-rational-complex";
    } else {
      const simplified = simplifySqrtRational(positiveDiscriminant);
      const sqrtValue = Math.sqrt(exactRationalToNumber(positiveDiscriminant));
      const realNumber = exactRationalToNumber(realPart);
      const imaginaryNumber = sqrtValue / exactRationalToNumber(twoA);
      const rootOne = complexFromNumbers(realNumber, imaginaryNumber);
      const rootTwo = complexFromNumbers(realNumber, -imaginaryNumber);
      const radicalHint = simplified ? radicalTerm(divideExactRational(simplified.coefficient, twoA), simplified.radicand) : null;
      roots.push({
        form: `${variable} = ${formatComplex(rootOne)}${radicalHint ? `  [imaginary part = ${radicalHint}]` : ""}`,
        exact: null,
        approximate: null,
        exactComplex: null,
        approximateComplex: { re: realNumber, im: imaginaryNumber },
        representation: "numerical-approximation-complex",
      }, {
        form: `${variable} = ${formatComplex(rootTwo)}${radicalHint ? `  [imaginary part = −${radicalHint}]` : ""}`,
        exact: null,
        approximate: null,
        exactComplex: null,
        approximateComplex: { re: realNumber, im: -imaginaryNumber },
        representation: "numerical-approximation-complex",
      });
      representation = "numerical-approximation-complex";
    }
  }

  const verificationDetails: string[] = [];
  let verified = true;
  if (roots.every((root) => root.exactComplex)) {
    const aComplex = complexFromExact(a, makeExactRational(0n));
    const bComplex = complexFromExact(b, makeExactRational(0n));
    const cComplex = complexFromExact(c, makeExactRational(0n));
    for (const root of roots) {
      const z = complexFromExact(root.exactComplex!.re, root.exactComplex!.im);
      const residual = complexAdd(complexAdd(complexMultiply(aComplex, complexMultiply(z, z)), complexMultiply(bComplex, z)), cComplex);
      const zero = residual.exactRe?.numerator === "0" && residual.exactIm?.numerator === "0";
      verified &&= zero;
      verificationDetails.push(`Polynomial residual at ${formatComplex(z, { exact: true })} = ${formatComplex(residual, { exact: true })}.`);
    }
  } else {
    const scale = Math.max(1, Math.abs(exactRationalToNumber(a)), Math.abs(exactRationalToNumber(b)), Math.abs(exactRationalToNumber(c)));
    for (const root of roots) {
      if (root.approximateComplex) {
        const z = complexFromNumbers(root.approximateComplex.re, root.approximateComplex.im);
        const aComplex = complexFromNumbers(exactRationalToNumber(a), 0);
        const bComplex = complexFromNumbers(exactRationalToNumber(b), 0);
        const cComplex = complexFromNumbers(exactRationalToNumber(c), 0);
        const residual = complexAdd(complexAdd(complexMultiply(aComplex, complexMultiply(z, z)), complexMultiply(bComplex, z)), cComplex);
        const magnitude = complexAbs(residual).value;
        const passed = magnitude <= 1e-9 * scale;
        verified &&= passed;
        verificationDetails.push(`Residual magnitude ≈ ${magnitude.toExponential(3)} for ${formatComplex(z)}.`);
      } else if (root.approximate !== null) {
        const residual = Math.abs(evaluatePolyAtFloat(new Map([["", c], [variable, b], [`${variable}^2`, a]]), { [variable]: root.approximate }));
        const passed = residual <= 1e-9 * scale;
        verified &&= passed;
        verificationDetails.push(`Residual |ar² + br + c| ≈ ${residual.toExponential(3)}.`);
      }
    }
  }
  const vietaScale = Math.max(1, Math.abs(exactRationalToNumber(a)), Math.abs(exactRationalToNumber(b)), Math.abs(exactRationalToNumber(c)));
  const approximateRoots: number[] = roots.map((root) => root.approximate ?? root.approximateComplex?.re ?? 0);
  if (roots.length === 2 && roots.every((root) => root.exact)) {
    const sum = addExactRational(roots[0].exact!, roots[1].exact!);
    const product = multiplyExactRational(roots[0].exact!, roots[1].exact!);
    const expectedSum = divideExactRational(negateExactRational(b), a);
    const expectedProduct = divideExactRational(c, a);
    const passed = compareExactRational(sum, expectedSum) === 0 && compareExactRational(product, expectedProduct) === 0;
    verified &&= passed;
    verificationDetails.push(`Vieta check: sum = ${formatExactRationalImproper(sum)}, product = ${formatExactRationalImproper(product)}.`);
  } else if (roots.length === 2 && roots.every((root) => root.representation === "exact-rational-complex")) {
    const sum = complexAdd(complexFromExact(roots[0].exactComplex!.re, roots[0].exactComplex!.im), complexFromExact(roots[1].exactComplex!.re, roots[1].exactComplex!.im));
    const product = complexMultiply(complexFromExact(roots[0].exactComplex!.re, roots[0].exactComplex!.im), complexFromExact(roots[1].exactComplex!.re, roots[1].exactComplex!.im));
    const expectedSum = divideExactRational(negateExactRational(b), a);
    const expectedProduct = divideExactRational(c, a);
    const passed = sum.exactRe?.numerator === expectedSum.numerator && sum.exactIm?.numerator === "0" && product.exactRe?.numerator === expectedProduct.numerator && product.exactIm?.numerator === "0";
    verified &&= passed;
    verificationDetails.push(`Complex Vieta check: sum = ${formatComplex(sum, { exact: true })}, product = ${formatComplex(product, { exact: true })}.`);
  } else if (roots.length === 2 && roots.every((root) => root.approximate !== null)) {
    const sumError = Math.abs(approximateRoots[0] + approximateRoots[1] - (-exactRationalToNumber(b) / exactRationalToNumber(a)));
    const productError = Math.abs(approximateRoots[0] * approximateRoots[1] - exactRationalToNumber(c) / exactRationalToNumber(a));
    const passed = sumError <= 1e-8 * vietaScale && productError <= 1e-8 * vietaScale;
    verified &&= passed;
    verificationDetails.push(`Approximate Vieta check errors: sum ${sumError.toExponential(3)}, product ${productError.toExponential(3)}.`);
  }
  if (roots.every((root) => root.exact)) {
    for (const root of roots) {
      const sideCheck = verifySides(left, right, { [variable]: { exact: root.exact, value: exactRationalToNumber(root.exact!) } });
      verified &&= sideCheck.verified;
      verificationDetails.push(...sideCheck.details);
    }
  }
  const resultText = roots.map((root) => root.form).join("; ");
  steps.push("Applied the quadratic formula and checked each root independently.");
  return {
    ok: true,
    kind: "quadratic",
    variable,
    equation: normalized,
    roots,
    resultText,
    representation,
    steps,
    verification: { verified, method: "Polynomial residual, Vieta relations and side-by-side substitution", details: verificationDetails },
  };
}

function solveLinear(variable: string, normalized: string, left: string, right: string, coefficients: ExactRational[], steps: string[]): EquationSolution {
  const constant = coefficients[0] ?? makeExactRational(0n);
  const linear = coefficients[1] ?? makeExactRational(0n);
  steps.push(`Collected the equation as (${formatExactRationalImproper(linear)})${variable} + (${formatExactRationalImproper(constant)}) = 0.`);
  if (isZeroExactRational(linear)) {
    if (isZeroExactRational(constant)) {
      return {
        ok: true,
        kind: "identity",
        variable,
        equation: normalized,
        roots: [],
        resultText: "Identity — every value satisfies the equation.",
        representation: "identity",
        steps: [...steps, "Both variable and constant terms cancelled, leaving 0 = 0."],
        verification: { verified: true, method: "Exact coefficient comparison", details: ["Both sides reduce to the same polynomial."] },
      };
    }
    return {
      ok: true,
      kind: "no-solution",
      variable,
      equation: normalized,
      roots: [],
      resultText: "No solution.",
      representation: "no-solution",
      steps: [...steps, "No variable term remains and the constant is nonzero."],
      verification: { verified: true, method: "Exact coefficient comparison", details: ["The equation reduces to a nonzero constant = 0."] },
    };
  }
  const root = divideExactRational(negateExactRational(constant), linear);
  steps.push(`Subtracted the constant and divided both sides by ${formatExactRationalImproper(linear)}.`);
  steps.push(`${variable} = ${formatExactRationalImproper(root)}.`);
  const sideCheck = verifySides(left, right, { [variable]: { exact: root, value: exactRationalToNumber(root) } });
  if (!sideCheck.verified) {
    steps.push("Side-by-side substitution reported a mismatch.");
  }
  return {
    ok: true,
    kind: "linear",
    variable,
    equation: normalized,
    roots: [formatRootExact(root, variable)],
    resultText: `${variable} = ${formatExactRationalImproper(root)}`,
    representation: "exact-rational",
    steps,
    verification: sideCheck,
  };
}

export function solveEquationInput(equation: string, options: { variable?: string } = {}): EquationSolution {
  try {
    if (!equation.trim()) return { ok: false, code: "empty", message: "Enter an equation such as 2x + 3 = 7." };
    const detected = detectVariables(equation);
    let variable: string;
    if (options.variable) {
      variable = options.variable.trim().toLowerCase();
      if (!ALLOWED_VARIABLE_LETTERS.has(variable)) return { ok: false, code: "unsupported", message: "Choose a single-letter variable other than e or i." };
      const others = detected.filter((name) => name !== variable);
      if (others.length) return { ok: false, code: "unsupported", message: "Use the simultaneous equation solver for equations with more than one variable." };
    } else if (detected.length > 1) {
      return { ok: false, code: "unsupported", message: "Use the simultaneous equation solver for equations with more than one variable." };
    } else {
      variable = detected[0] ?? "x";
    }
    const allowed = new Set([variable]);
    const { normalized, left, right, difference } = polynomialEquation(equation, allowed);
    const { coefficients, degree } = univariateCoefficients(difference, variable);
    const steps = [`Normalized input to ${normalized}.`, "Moved all terms to the left side so the right side is 0."];
    if (degree === 0) return solveLinear(variable, normalized, left, right, coefficients, steps);
    if (degree === 1) return solveLinear(variable, normalized, left, right, coefficients, steps);
    if (degree === 2) return solveQuadratic(variable, normalized, left, right, coefficients, steps);
    return { ok: false, code: "unsupported", message: "This solver supports linear and quadratic equations only." };
  } catch (error) {
    if (error instanceof EquationInputError) return { ok: false, code: error.code, message: error.message };
    if (error instanceof ExactRationalLimitError) return { ok: false, code: "range", message: error.message };
    if (error instanceof UnsupportedExactRationalError) return { ok: false, code: "syntax", message: "The equation could not be parsed as a bounded polynomial." };
    return { ok: false, code: "syntax", message: error instanceof Error ? error.message : "The equation could not be solved." };
  }
}

function linearSystemRow(poly: Poly, variables: string[]): { row: ExactRational[]; constant: ExactRational } {
  const row = variables.map(() => makeExactRational(0n));
  let constant = makeExactRational(0n);
  for (const [key, coefficient] of poly) {
    const monomial = parseMonomialKey(key);
    let totalDegree = 0;
    for (const [name, exponent] of Object.entries(monomial)) {
      if (!variables.includes(name)) throw new EquationInputError("unsupported", `Unknown variable “${name}”.`);
      totalDegree += exponent;
      if (totalDegree > 1) throw new EquationInputError("unsupported", "Simultaneous solver supports linear equations only.");
      const index = variables.indexOf(name);
      row[index] = addExactRational(row[index], coefficient);
    }
    if (totalDegree === 0) constant = addExactRational(constant, coefficient);
  }
  return { row, constant };
}

export function solveSimultaneousInput(input: string, options: { variables?: string[] } = {}): SimultaneousSolution {
  try {
    if (!input.trim()) return { ok: false, code: "empty", message: "Enter simultaneous equations such as 2x + y = 5; x - y = 1." };
    const pieces = input.split(/[;\n]+/).map((piece) => piece.trim()).filter(Boolean);
    if (pieces.length < 2) return { ok: false, code: "unsupported", message: "Enter at least two equations separated by semicolons or new lines." };
    if (pieces.length > 4) return { ok: false, code: "range", message: "Simultaneous solver supports at most four equations." };
    const detected = detectVariables(input);
    let variables: string[];
    if (options.variables?.length) {
      variables = options.variables.map((name) => name.trim().toLowerCase());
      if (variables.some((name) => !ALLOWED_VARIABLE_LETTERS.has(name))) return { ok: false, code: "unsupported", message: "Choose single-letter variables other than e or i." };
    } else variables = detected;
    if (variables.length < 2) return { ok: false, code: "unsupported", message: "Enter at least two different variables for a simultaneous system." };
    if (variables.length > 4) return { ok: false, code: "range", message: "Simultaneous solver supports at most four variables." };
    if (variables.length !== pieces.length) return { ok: false, code: "unsupported", message: `Need ${variables.length} equations for ${variables.length} variables; received ${pieces.length}.` };
    const allowed = new Set(variables);
    const normalizedEquations: string[] = [];
    const differences: Poly[] = [];
    const lefts: string[] = [];
    const rights: string[] = [];
    for (const piece of pieces) {
      const parsed = polynomialEquation(piece, allowed);
      normalizedEquations.push(parsed.normalized);
      differences.push(parsed.difference);
      lefts.push(parsed.left);
      rights.push(parsed.right);
    }
    const size = variables.length;
    const augmented = differences.map((difference) => {
      const { row, constant } = linearSystemRow(difference, variables);
      return [...row, negateExactRational(constant)];
    });
    const steps = [`Wrote ${size} linear equations in ${variables.join(", ")}.`, `Estimated coefficients for ${variables.join(", ")} and formed the augmented matrix.`];
    let pivotRow = 0;
    const pivotColumns: number[] = [];
    for (let col = 0; col < size && pivotRow < size; col++) {
      let selected = -1;
      for (let row = pivotRow; row < size; row++) {
        if (!isZeroExactRational(augmented[row][col])) { selected = row; break; }
      }
      if (selected === -1) continue;
      if (selected !== pivotRow) {
        [augmented[selected], augmented[pivotRow]] = [augmented[pivotRow], augmented[selected]];
        steps.push(`Swapped row ${selected + 1} with row ${pivotRow + 1}.`);
      }
      const pivot = augmented[pivotRow][col];
      if (pivot.numerator !== "1" || pivot.denominator !== "1") {
        for (let index = col; index <= size; index++) augmented[pivotRow][index] = divideExactRational(augmented[pivotRow][index], pivot);
        steps.push(`Normalized pivot for ${variables[col]} in row ${pivotRow + 1}.`);
      }
      for (let row = 0; row < size; row++) {
        if (row === pivotRow) continue;
        const factor = augmented[row][col];
        if (isZeroExactRational(factor)) continue;
        for (let index = col; index <= size; index++) augmented[row][index] = subtractExactRational(augmented[row][index], multiplyExactRational(factor, augmented[pivotRow][index]));
        steps.push(`Eliminated ${variables[col]} from row ${row + 1}.`);
      }
      pivotColumns.push(col);
      pivotRow++;
    }
    for (let row = pivotRow; row < size; row++) {
      const allZero = augmented[row].slice(0, size).every(isZeroExactRational);
      const constant = augmented[row][size];
      if (allZero && !isZeroExactRational(constant)) {
        return {
          ok: true,
          kind: "simultaneous",
          variables,
          equations: normalizedEquations,
          solution: {},
          resultText: "No solution — the equations are inconsistent.",
          representation: "no-solution",
          steps: [...steps, "A row reduced to 0 = nonzero, proving inconsistency."],
          verification: { verified: true, method: "Exact row-reduction contradiction", details: ["Row-reduction produced a nonzero constant in a zero-coefficient row."] },
        };
      }
    }
    if (pivotRow < size) {
      steps.push("Fewer independent equations than variables remained.");
      return {
        ok: true,
        kind: "simultaneous",
        variables,
        equations: normalizedEquations,
        solution: {},
        resultText: "Infinitely many solutions — the equations are dependent.",
        representation: "infinite",
        steps,
        verification: { verified: true, method: "Exact rank comparison", details: [`Rank ${pivotRow} is less than ${size} variables with a consistent system.`] },
      };
    }
    steps.push("Read each variable from its reduced pivot row.");
    const solution: Record<string, EquationRoot> = {};
    const variableValues: Record<string, { exact: ExactRational | null; value: number }> = {};
    const valueMap: Record<string, ExactRational> = {};
    for (let index = 0; index < size; index++) {
      const variable = variables[pivotColumns[index]];
      const value = augmented[index][size];
      solution[variable] = formatRootExact(value, variable);
      valueMap[variable] = value;
      variableValues[variable] = { exact: value, value: exactRationalToNumber(value) };
    }
    let verified = true;
    const details: string[] = [];
    for (let index = 0; index < differences.length; index++) {
      const residual = evaluatePolyAtExact(differences[index], valueMap);
      const passed = isZeroExactRational(residual);
      verified &&= passed;
      details.push(`Equation ${index + 1} exact residual = ${formatExactRationalImproper(residual)}.`);
      const sideCheck = verifySides(lefts[index], rights[index], variableValues);
      verified &&= sideCheck.verified;
      details.push(`Equation ${index + 1} side substitution: ${sideCheck.verified ? "matched" : "mismatch"}.`);
    }
    const resultText = variables.map((variable) => `${variable} = ${formatExactRationalImproper(valueMap[variable])}`).join(", ");
    return {
      ok: true,
      kind: "simultaneous",
      variables,
      equations: normalizedEquations,
      solution,
      resultText,
      representation: "exact-rational",
      steps,
      verification: { verified, method: "Exact substitution into every original equation plus row-reduction check", details },
    };
  } catch (error) {
    if (error instanceof EquationInputError) return { ok: false, code: error.code, message: error.message };
    if (error instanceof ExactRationalLimitError) return { ok: false, code: "range", message: error.message };
    if (error instanceof UnsupportedExactRationalError) return { ok: false, code: "syntax", message: "The system could not be parsed as bounded linear polynomials." };
    return { ok: false, code: "syntax", message: error instanceof Error ? error.message : "The simultaneous system could not be solved." };
  }
}

function parseAssignments(assignments: string | Record<string, string | number>): Record<string, { text: string; exact: ExactRational | null; value: number }> {
  const pairs: [string, string][] = [];
  if (typeof assignments === "string") {
    for (const piece of assignments.split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean)) {
      const parts = piece.split("=");
      if (parts.length !== 2) throw new EquationInputError("syntax", "Write substitutions like x = 2, y = 1/2.");
      pairs.push([parts[0].trim(), parts[1].trim()]);
    }
  } else {
    for (const [name, value] of Object.entries(assignments)) pairs.push([name, String(value)]);
  }
  if (!pairs.length) throw new EquationInputError("empty", "Provide at least one variable assignment such as x = 2.");
  const result: Record<string, { text: string; exact: ExactRational | null; value: number }> = {};
  for (const [rawName, rawValue] of pairs) {
    const name = rawName.toLowerCase();
    if (!/^[a-z]$/.test(name) || !ALLOWED_VARIABLE_LETTERS.has(name)) throw new EquationInputError("unsupported", `Unsupported variable “${rawName}”. Use a single letter other than e or i.`);
    if (result[name]) throw new EquationInputError("syntax", `Variable ${name} was assigned more than once.`);
    const normalizedValue = normalizeStructuredMathText(rawValue);
    if (!normalizedValue) throw new EquationInputError("syntax", `Enter a value for ${name}.`);
    let exact: ExactRational | null = null;
    let value: number;
    try {
      exact = exactRationalFromText(normalizedValue);
      value = exactRationalToNumber(exact);
    } catch (error) {
      if (error instanceof UnsupportedExactRationalError || error instanceof ExactRationalLimitError) {
        const evaluated = evaluateScientificExpression(normalizedValue);
        if (!evaluated.ok) throw new EquationInputError("syntax", `Assignment ${name} = ${rawValue} could not be evaluated: ${evaluated.message}`);
        exact = evaluated.exact;
        value = evaluated.value;
      } else throw error;
    }
    if (!Number.isFinite(value)) throw new EquationInputError("range", `Assignment ${name} is outside the supported numeric range.`);
    result[name] = { text: exact ? formatExactRationalImproper(exact) : String(value), exact, value };
  }
  return result;
}

export function substituteVariables(expression: string, assignments: string | Record<string, string | number>): SubstitutionResult {
  try {
    if (!expression.trim()) return { ok: false, code: "empty", message: "Enter an expression such as 2x^2 + y." };
    const normalizedExpression = normalizeStructuredMathText(expression);
    const parsedAssignments = parseAssignments(assignments);
    const variableMap: Record<string, { value: number; exact: ExactRational | null }> = {};
    for (const [name, entry] of Object.entries(parsedAssignments)) variableMap[name.toUpperCase()] = { value: entry.value, exact: entry.exact };
    const evaluated = evaluateScientificExpression(normalizedExpression, "DEG", { variables: variableMap });
    if (!evaluated.ok) return { ok: false, code: evaluated.code === "division-by-zero" ? "division-by-zero" : evaluated.code === "empty" ? "empty" : evaluated.code === "range" ? "range" : "syntax", message: evaluated.message };
    const substitutedExpression = normalizedExpression.replace(/(?<![A-Za-z])([A-Za-z])(?![A-Za-z])/g, (letter) => {
      const replacement = parsedAssignments[letter.toLowerCase()];
      return replacement ? `(${replacement.text})` : letter;
    });
    const steps = [
      `Parsed substitutions: ${Object.entries(parsedAssignments).map(([name, entry]) => `${name} = ${entry.text}`).join(", ")}.`,
      `Substituted into ${normalizedExpression} to get ${substitutedExpression}.`,
      `Evaluated with exact rational arithmetic${evaluated.exact ? "" : " using floating-point/approximation rules"}.`,
    ];
    const directCheck = evaluateScientificExpression(substitutedExpression, "DEG");
    let verified = directCheck.ok;
    const details: string[] = [];
    if (directCheck.ok && evaluated.exact && directCheck.exact) verified = evaluated.exact.numerator === directCheck.exact.numerator && evaluated.exact.denominator === directCheck.exact.denominator;
    else if (directCheck.ok) verified = Math.abs(directCheck.value - evaluated.value) <= 1e-9 * Math.max(1, Math.abs(evaluated.value));
    details.push(directCheck.ok ? `Direct substituted evaluation = ${directCheck.exact ? formatExactRationalImproper(directCheck.exact) : directCheck.value}.` : directCheck.message);
    return {
      ok: true,
      kind: "substitution",
      expression: normalizedExpression,
      substitutedExpression,
      assignments: Object.fromEntries(Object.entries(parsedAssignments).map(([name, entry]) => [name, entry.text])),
      resultText: evaluated.exact ? formatExactRationalImproper(evaluated.exact) : String(evaluated.value),
      value: evaluated.value,
      exact: evaluated.exact,
      representation: evaluated.exact ? "exact-rational" : evaluated.representation.kind === "numerical-approximation" ? "numerical-approximation" : "floating-point",
      steps,
      verification: { verified, method: "Independent re-evaluation of the substituted expression", details },
    };
  } catch (error) {
    if (error instanceof EquationInputError) return { ok: false, code: error.code, message: error.message };
    if (error instanceof ExactRationalLimitError) return { ok: false, code: "range", message: error.message };
    return { ok: false, code: "syntax", message: error instanceof Error ? error.message : "The substitution could not be evaluated." };
  }
}
