import test from "node:test";
import assert from "node:assert/strict";
import { classifyCalculatorIntent } from "../src/lib/product/calculation-intent.ts";

test("known formula queries map to deterministic existing domains and disclosed modes", () => {
  const cases = [
    ["calculate average speed", "physics", "physics", "average speed"],
    ["compound annual growth rate", "investment", "investment", "compound annual growth"],
    ["mean squared error", "research", "statistics", "mean squared error"],
    ["circle area", "geometry", "engineering", "circle area"],
    ["risk to reward", "trading", "investment", "risk to reward"],
    ["compound interest", "finance", "financial", "compound interest"],
  ];
  for (const [query, domain, modeId, phrase] of cases) {
    const result = classifyCalculatorIntent(query);
    assert.equal(result?.domain, domain, query);
    assert.equal(result?.recommendedMode.id, modeId, query);
    assert.equal(result?.matchedPhrase, phrase, query);
  }
});

test("unrecognized and empty searches do not invent an intent or score", () => {
  assert.equal(classifyCalculatorIntent(""), null);
  assert.equal(classifyCalculatorIntent("make a new forecast for me"), null);
});
