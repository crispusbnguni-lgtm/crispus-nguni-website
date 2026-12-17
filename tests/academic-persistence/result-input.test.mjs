import test from "node:test";
import assert from "node:assert/strict";
import { validateResultSubmission } from "../../src/lib/academic-persistence/result-input.ts";

const input = (overrides = {}) => ({ assessmentTitle: "CAT 1", category: "CAT", maximumMarks: "100.0000", obtainedMarks: "0.0000", weightPercent: "20.0000", creditsSnapshot: "3.000", availability: "AVAILABLE", outcome: "FAILED", dispute: "NONE", attemptType: "ORDINARY", correctionReasonCode: null, institutionAssociationId: null, programmeAssociationId: null, sourceReference: null, evidenceReference: null, ...overrides });
test("result submission preserves a real zero and stamps self-entered provenance", () => {
  const result = validateResultSubmission(input());
  assert.equal(result.ok, true);
  assert.equal(result.value.obtainedMarks, "0.0000");
  assert.equal(result.value.origin, "USER_ENTERED");
  assert.equal(result.value.verification, "SELF_ENTERED_UNVERIFIED");
});
test("configured missing/pending results can retain maximum and weight without a mark", () => {
  const result = validateResultSubmission(input({ availability: "MISSING", obtainedMarks: null, outcome: "UNKNOWN" }));
  assert.equal(result.ok, true);
  assert.equal(result.value.maximumMarks, "100.0000");
  assert.equal(result.value.obtainedMarks, null);
});
test("client cannot claim ownership, policy, verification, origin, revision or result IDs", () => {
  for (const field of ["workspaceId", "actorUserId", "policyKey", "verification", "origin", "revision", "resultId"]) {
    assert.ok(validateResultSubmission(input({ [field]: "forged" })).errors.includes("RESULT_UNSUPPORTED_FIELD"), field);
  }
});
test("exact marks, range and association pairing are checked before persistence", () => {
  assert.ok(validateResultSubmission(input({ obtainedMarks: "100.0001" })).errors.includes("RESULT_OBTAINED_EXCEEDS_MAXIMUM"));
  assert.ok(validateResultSubmission(input({ maximumMarks: "0" })).errors.includes("RESULT_MAXIMUM_MARKS_INVALID"));
  assert.ok(validateResultSubmission(input({ weightPercent: "100.0001" })).errors.includes("RESULT_WEIGHT_INVALID"));
  assert.ok(validateResultSubmission(input({ institutionAssociationId: null, programmeAssociationId: "p" })).errors.includes("RESULT_PROGRAMME_REQUIRES_INSTITUTION"));
});
