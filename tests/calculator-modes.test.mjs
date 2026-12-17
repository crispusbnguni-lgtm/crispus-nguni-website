import test from "node:test";
import assert from "node:assert/strict";
import { CALCULATOR_MODE_REGISTRY, getCalculatorMode, getSelectableCalculatorModes } from "../src/lib/product/calculator-modes.ts";

test("approved calculator mode registry includes the exact 32 identities and groups", () => {
  assert.equal(CALCULATOR_MODE_REGISTRY.length, 32);
  assert.equal(new Set(CALCULATOR_MODE_REGISTRY.map(({ id }) => id)).size, 32);
  assert.equal(CALCULATOR_MODE_REGISTRY.filter(({ group }) => group === "mathematics-science").length, 12);
  assert.equal(CALCULATOR_MODE_REGISTRY.filter(({ group }) => group === "finance-business").length, 8);
  assert.equal(CALCULATOR_MODE_REGISTRY.filter(({ group }) => group === "engineering-professional").length, 12);
});

test("only fully available modes are selectable; partial, planned and blocked modes stay disclosed", () => {
  assert.deepEqual(getSelectableCalculatorModes().map(({ id }) => id), ["standard"]);
  assert.equal(getCalculatorMode("scientific").status, "partially-available");
  assert.equal(getCalculatorMode("healthcare").status, "blocked");
  assert.equal(getCalculatorMode("graphing").status, "planned");
  assert.equal(getCalculatorMode("unknown"), null);
});
