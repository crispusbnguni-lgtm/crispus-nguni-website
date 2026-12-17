import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePolicyApplicability, validatePolicyEventAppend } from "../../src/lib/academic-persistence/policy-applicability.ts";

const base = { policyId: "p", status: "APPROVED", sourceReference: "official policy document", sourceSha256: "a".repeat(64), effectiveFrom: "2025-01-01", effectiveTo: null, institutionAssociationId: "i", programmeAssociationId: "pr", requestedAt: "2026-02-01", institutionId: "i", programmeId: "pr", events: [{ kind: "APPROVED", effectiveAt: "2025-01-01" }] };
test("official calculation requires an approved source and matching institution/programme", () => {
  assert.deepEqual(evaluatePolicyApplicability(base), { officialAllowed: true, code: "APPLICABLE" });
  assert.equal(evaluatePolicyApplicability({ ...base, programmeId: "other" }).code, "POLICY_SCOPE_MISMATCH");
  assert.equal(evaluatePolicyApplicability({ ...base, sourceSha256: "bad" }).code, "POLICY_SOURCE_UNVERIFIED");
});
test("revoked/superseded policies deny new calculation and require explicit historical use", () => {
  const revoked = { ...base, requestedAt: "2025-12-01", events: [{ kind: "APPROVED", effectiveAt: "2025-01-01" }, { kind: "REVOKED", effectiveAt: "2026-01-01" }] };
  assert.equal(evaluatePolicyApplicability(revoked).code, "POLICY_REVOKED");
  assert.deepEqual(evaluatePolicyApplicability({ ...revoked, historicalUseAuthorized: true }), { officialAllowed: true, code: "APPLICABLE" });
  assert.equal(evaluatePolicyApplicability({ ...revoked, requestedAt: "2026-02-01", historicalUseAuthorized: true }).code, "POLICY_REVOKED");
  assert.equal(evaluatePolicyApplicability({ ...base, status: "DRAFT" }).code, "POLICY_NOT_APPROVED");
});
test("policy content lifecycle begins with approval and revocation/supersession are terminal", () => {
  const approved = [{ kind: "APPROVED", effectiveAt: "2025-01-01" }];
  assert.deepEqual(validatePolicyEventAppend([], { kind: "APPROVED", effectiveAt: "2025-01-01" }), []);
  assert.deepEqual(validatePolicyEventAppend(approved, { kind: "REVOKED", effectiveAt: "2026-01-01" }), []);
  assert.ok(validatePolicyEventAppend(approved, { kind: "APPROVED", effectiveAt: "2026-01-01" }).includes("POLICY_DUPLICATE_APPROVAL"));
  assert.ok(validatePolicyEventAppend([...approved, { kind: "REVOKED", effectiveAt: "2026-01-01" }], { kind: "APPROVED", effectiveAt: "2027-01-01" }).includes("POLICY_TERMINAL_EVENT"));
});
