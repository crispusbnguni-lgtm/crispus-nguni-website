import test from "node:test";
import assert from "node:assert/strict";
import { parseExactDecimal } from "../../src/lib/academic-persistence/decimal-input.ts";

test("decimal parsing preserves exact scale without binary-number conversion", () => {
  const parsed = parseExactDecimal("12.3400", { precision: 12, scale: 4, minimum: "0", maximum: "100" });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.canonical, "12.3400");
  assert.equal(parsed.value.unscaled, 123400n);
});
test("decimal parser rejects numbers, exponent notation and excess scale", () => {
  assert.equal(parseExactDecimal(1.25, { precision: 8, scale: 2 }).code, "DECIMAL_STRING_REQUIRED");
  assert.equal(parseExactDecimal("1e2", { precision: 8, scale: 2 }).code, "DECIMAL_FORMAT_INVALID");
  assert.equal(parseExactDecimal("1.001", { precision: 8, scale: 2 }).code, "DECIMAL_SCALE_EXCEEDED");
});
test("precision and explicit range failures are not rounded into range", () => {
  assert.equal(parseExactDecimal("1234567", { precision: 6, scale: 2 }).code, "DECIMAL_PRECISION_EXCEEDED");
  assert.equal(parseExactDecimal("100.0001", { precision: 8, scale: 4, minimum: "0", maximum: "100" }).code, "DECIMAL_OUT_OF_RANGE");
  assert.equal(parseExactDecimal("-0.01", { precision: 8, scale: 2, minimum: "0" }).code, "DECIMAL_FORMAT_INVALID");
});
