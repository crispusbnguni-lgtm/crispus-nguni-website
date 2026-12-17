export type DecimalRule = { precision: number; scale: number; minimum?: string; maximum?: string; allowNegative?: boolean };
export type ExactDecimal = { canonical: string; unscaled: bigint; scale: number };
export type DecimalParseResult = { ok: true; value: ExactDecimal } | { ok: false; code: "DECIMAL_STRING_REQUIRED" | "DECIMAL_FORMAT_INVALID" | "DECIMAL_PRECISION_EXCEEDED" | "DECIMAL_SCALE_EXCEEDED" | "DECIMAL_RANGE_INVALID" | "DECIMAL_OUT_OF_RANGE" };

const scaledInteger = (text: string, scale: number): bigint => {
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const [whole, fraction = ""] = unsigned.split(".");
  return BigInt(`${negative ? "-" : ""}${whole}${fraction.padEnd(scale, "0")}`);
};

export function parseExactDecimal(input: unknown, rule: DecimalRule): DecimalParseResult {
  if (typeof input !== "string") return { ok: false, code: "DECIMAL_STRING_REQUIRED" };
  if (!Number.isInteger(rule.precision) || !Number.isInteger(rule.scale) || rule.precision < 1 || rule.scale < 0 || rule.scale >= rule.precision) return { ok: false, code: "DECIMAL_RANGE_INVALID" };
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(input) || (!rule.allowNegative && input.startsWith("-"))) return { ok: false, code: "DECIMAL_FORMAT_INVALID" };
  const unsigned = input.startsWith("-") ? input.slice(1) : input;
  const [whole, fraction = ""] = unsigned.split(".");
  if (fraction.length > rule.scale) return { ok: false, code: "DECIMAL_SCALE_EXCEEDED" };
  const integerDigits = whole === "0" ? 0 : whole.length;
  if (integerDigits + rule.scale > rule.precision || integerDigits > rule.precision - rule.scale) return { ok: false, code: "DECIMAL_PRECISION_EXCEEDED" };
  let value: bigint;
  try { value = scaledInteger(input, rule.scale); } catch { return { ok: false, code: "DECIMAL_FORMAT_INVALID" }; }
  if (rule.minimum !== undefined || rule.maximum !== undefined) {
    const min = rule.minimum === undefined ? null : scaledInteger(rule.minimum, rule.scale);
    const max = rule.maximum === undefined ? null : scaledInteger(rule.maximum, rule.scale);
    if (min !== null && max !== null && min > max) return { ok: false, code: "DECIMAL_RANGE_INVALID" };
    if ((min !== null && value < min) || (max !== null && value > max)) return { ok: false, code: "DECIMAL_OUT_OF_RANGE" };
  }
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(rule.scale + 1, "0");
  const canonical = rule.scale ? `${negative ? "-" : ""}${digits.slice(0, -rule.scale)}.${digits.slice(-rule.scale)}` : `${negative ? "-" : ""}${digits}`;
  return { ok: true, value: { canonical, unscaled: value, scale: rule.scale } };
}
