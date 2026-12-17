import type { ExactRational } from "./exact-rational.ts";

export type NumericRepresentation =
  | { kind: "exact-integer"; value: string }
  | { kind: "exact-rational"; numerator: string; denominator: string }
  | { kind: "floating-point"; value: number; precisionBits: 53 }
  | { kind: "numerical-approximation"; value: number; engine: "ECMAScript Math"; errorBound: null }
  | { kind: "unsupported"; operation: string; reason: string };

export type NumericRepresentationCapability =
  | { kind: "arbitrary-precision-decimal"; status: "not-implemented"; candidate: "decimal.js@10.6.0"; reason: string }
  | { kind: "symbolic-exactness"; status: "not-implemented"; reason: string };

export const ARBITRARY_DECIMAL_CAPABILITY: NumericRepresentationCapability = {
  kind: "arbitrary-precision-decimal",
  status: "not-implemented",
  candidate: "decimal.js@10.6.0",
  reason: "Requires separate package installation authorization and an approved precision/rounding policy.",
};

export const SYMBOLIC_EXACTNESS_CAPABILITY: NumericRepresentationCapability = {
  kind: "symbolic-exactness",
  status: "not-implemented",
  reason: "No symbolic algebra engine is installed or authorized in ICSE Round 01.",
};

export function describeNumericRepresentation(value: number, exact: ExactRational | null, expression: string): NumericRepresentation {
  if (exact) {
    if (exact.denominator === "1") return { kind: "exact-integer", value: exact.numerator };
    return { kind: "exact-rational", numerator: exact.numerator, denominator: exact.denominator };
  }
  if (/\b(?:sqrt|cbrt|nroot|sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|asinh|acosh|atanh|log|ln|logbase|exp|dms|rand|randint)\s*\(|π|\bpi\b|\be\b/i.test(expression)) {
    return { kind: "numerical-approximation", value, engine: "ECMAScript Math", errorBound: null };
  }
  return { kind: "floating-point", value, precisionBits: 53 };
}
