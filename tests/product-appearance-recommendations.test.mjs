import test from "node:test";
import assert from "node:assert/strict";
import { decideAppearanceRecommendation, recommendAppearance } from "../src/lib/product/appearance-recommendations.ts";

test("appearance recommendation is deterministic, evidenced, and never applies itself", () => {
  const input = { currentPresetId: "ocean-glass", currentPresetName: "Ocean Glass", performanceProfile: "ultra", reducedMotion: true, reducedTransparency: false, highContrast: false };
  const result = recommendAppearance(input);
  assert.deepEqual(result, recommendAppearance(input));
  assert.equal(result.proposedChange.performanceProfile, "efficient");
  assert.equal(result.kind, "deterministic");
  assert.ok(result.evidence.length >= 4);
  assert.equal(decideAppearanceRecommendation("pending", "reject"), "rejected");
  assert.equal(decideAppearanceRecommendation("pending", "apply"), "applied");
  assert.throws(() => decideAppearanceRecommendation("applied", "reject"));
  assert.equal(recommendAppearance({ ...input, currentPresetName: "" }), null);
});
