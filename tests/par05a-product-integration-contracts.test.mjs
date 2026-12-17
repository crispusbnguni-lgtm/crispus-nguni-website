import test from "node:test";
import assert from "node:assert/strict";
import { PAR05A_PRODUCT_CONTRACTS, approveRecommendation, prepareApprovedRecommendationAction, validateFlashcard, validateFormulaRun, validateMediaQuotaView, validateNotificationPreferences } from "../src/lib/par05a/product-integration-contracts.ts";

test("media quota response enforces byte ledger and fixed 50 MiB cap", () => {
  const valid = { committedBytes: 10, reservedBytes: 5, orphanBytes: 0, remainingBytes: 52_428_785, quotaBytes: 52_428_800, overQuota: false, replacementHeadroomAvailable: true, cleanupPending: false, outcomeUnknown: false, serverVersion: 1 };
  assert.equal(validateMediaQuotaView(valid), true);
  assert.equal(validateMediaQuotaView({ ...valid, remainingBytes: 52_428_800 }), false);
  assert.equal(validateMediaQuotaView({ ...valid, quotaBytes: 52_428_801 }), false);
});

test("intelligence recommendations require explicit approval and server revalidation before action preparation", async () => {
  const proposal = { id: "r", modelId: "none-executable", modelVersion: "candidate", provenance: ["synthetic"], classification: "D1", actionAuthority: "A0", state: "PROPOSED", userApprovedAt: null, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  assert.equal(approveRecommendation(proposal, false), null);
  const approved = approveRecommendation(proposal, true);
  assert.equal(approved.state, "APPROVED");
  assert.equal((await prepareApprovedRecommendationAction({ recommendation: approved, revalidateOnServer: async () => ({ allowed: false, payload: null }) })).code, "REVALIDATION_DENIED");
  assert.equal((await prepareApprovedRecommendationAction({ recommendation: approved, revalidateOnServer: async () => ({ allowed: true, payload: { action: "draft-only" } }) })).prepared, true);
});

test("notification, computation and academic payloads validate without triggering external effects", () => {
  assert.equal(validateNotificationPreferences({ quietStart: "22:00", quietEnd: "07:00", timezone: "Africa/Nairobi", hideSensitivePreviews: true, version: 1 }), true);
  assert.equal(validateNotificationPreferences({ quietStart: "25:00", quietEnd: null, timezone: "x", hideSensitivePreviews: true, version: 1 }), false);
  assert.equal(validateFormulaRun({ formulaId: "geometry.circle-area", formulaVersion: 1, inputs: { radius: 3 }, output: 28.27, outputUnit: "length²", definition: "pi r²", assumptions: [], provenance: ["formula registry"], createdAt: new Date().toISOString() }), true);
  assert.equal(validateFlashcard({ id: "c", front: "Q", back: "A", deckId: "d", ownerAccountId: "u", updatedAt: new Date().toISOString() }), true);
});

test("contract families remain individually gated and explicit about inactive functionality", () => {
  assert.equal(PAR05A_PRODUCT_CONTRACTS.length, 20);
  assert.equal(PAR05A_PRODUCT_CONTRACTS.find((x) => x.family === "PAYMENT").state, "ADDITIVE_INACTIVE");
  assert.equal(PAR05A_PRODUCT_CONTRACTS.find((x) => x.family === "AUTH").state, "EXISTING_VERIFIED");
  assert.equal(PAR05A_PRODUCT_CONTRACTS.find((x) => x.family === "INTELLIGENCE").activationGate.includes("revalidation"), true);
});
