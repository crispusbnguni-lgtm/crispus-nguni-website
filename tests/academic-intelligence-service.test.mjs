import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/academic-computation") return { url: new URL("../src/lib/academic-computation.ts", import.meta.url).href, shortCircuit: true };
  if (specifier === "@/lib/academic-intelligence-contracts") return { url: new URL("../src/lib/academic-intelligence-contracts.ts", import.meta.url).href, shortCircuit: true };
  if (specifier === "@/lib/product/formula-registry") return { url: new URL("../src/lib/product/formula-registry.ts", import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
} });

const contracts = await import("../src/lib/academic-intelligence-contracts.ts");
const service = await import("../src/lib/academic-intelligence-core.ts");
const goal = (overrides = {}) => ({ contractVersion: 1, goalId: "goal-1", scope: "CUMULATIVE", scopeId: "programme", metric: "PERCENTAGE_MEAN", targetValue: 75, effectiveFrom: "2026-01-01", effectiveTo: null, primary: true, policyId: null, policyVersion: null, revision: 0, status: "ACTIVE", ...overrides });
const ledger = (overrides = {}) => ({ contractVersion: 1, resultId: "result-1", workspaceId: "workspace-1", academicProfileId: "profile-1", institutionAssociationId: null, programmeAssociationId: null, academicPeriodId: "period-1", courseId: "course-1", assessmentId: "assessment-1", category: "EXAM", maximumMarks: 100, obtainedMarks: 0, weightPercent: 100, credits: 3, availability: "AVAILABLE", verification: "SELF_ENTERED_UNVERIFIED", outcome: "FAILED", dispute: "NONE", attemptType: "ORDINARY", attemptId: "attempt-1", originalResultId: null, correctsResultId: null, correctionReasonCode: null, evidenceReference: null, sourceReference: null, recoveryState: "NONE", policyId: null, policyVersion: null, revision: 0, origin: "USER_ENTERED", createdAt: "2026-01-01T00:00:00.000Z", modifiedAt: "2026-01-01T00:00:00.000Z", ...overrides });
const result = (overrides = {}) => ({ resultId: "result-1", courseId: "course-1", periodId: "period-1", availability: "AVAILABLE", percentage: 0, credits: 3, verification: "SELF_REPORTED", outcome: "FAIL", attemptId: "attempt-1", ...overrides });
const input = (overrides = {}) => ({ contractVersion: 1, calculation: { scope: "CUMULATIVE", view: "CLEAN_COMPLETED", method: "CREDIT" }, results: [result()], assessments: [], goals: [goal()], goalEvaluations: [{ goalId: "goal-1", completedValues: [72, 74], remainingCount: 2 }], ledgerRecords: [ledger()], ...overrides });

test("versioned result ledger validates zero, keeps provenance axes separate", () => {
  assert.deepEqual(contracts.validateAcademicResultLedgerRecord(ledger()), []);
  assert.deepEqual(contracts.validateAcademicResultLedgerRecord(ledger({ obtainedMarks: null, availability: "MISSING", outcome: "UNKNOWN" })), []);
  assert.ok(contracts.validateAcademicResultLedgerRecord(ledger({ obtainedMarks: null })).length > 0);
  assert.ok(contracts.validateAcademicResultLedgerRecord(ledger({ verification: "INSTITUTION_CONFIRMED" })).length > 0);
});

test("corrected results retain original and correction identity", () => {
  assert.deepEqual(contracts.validateAcademicResultLedgerRecord(ledger({ resultId: "result-2", obtainedMarks: 65, correctsResultId: "result-1", originalResultId: "result-1", correctionReasonCode: "SOURCE_CORRECTION", sourceReference: "synthetic-source", recoveryState: "CORRECTED" })), []);
  assert.ok(contracts.validateAcademicResultLedgerRecord(ledger({ resultId: "result-2", obtainedMarks: 65, correctsResultId: "result-1", originalResultId: "result-1", recoveryState: "CORRECTED" })).length > 0);
  assert.equal(contracts.canAppendAcademicCorrection(2, 2, true, true), true);
  assert.equal(contracts.canAppendAcademicCorrection(3, 2, true, true), false);
});

test("goal validation supports policy-based targets and dated primary scopes", () => {
  assert.deepEqual(contracts.validateAcademicGoal(goal({ metric: "CGPA", targetValue: 4, policyId: "policy-1", policyVersion: "v2" })), []);
  assert.ok(contracts.validateAcademicGoals([goal(), goal({ goalId: "goal-2" })]).some((error) => error.includes("one active primary")));
  assert.equal(contracts.canTransitionAcademicGoal("ACTIVE", "PAUSED"), true);
  assert.equal(contracts.canTransitionAcademicGoal("ARCHIVED", "ACTIVE"), false);
});

test("result availability, verification and dispute transitions stay independent", () => {
  assert.equal(contracts.canTransitionAcademicAvailability("PENDING", "AVAILABLE"), true);
  assert.equal(contracts.canTransitionAcademicAvailability("AVAILABLE", "MISSING"), false);
  assert.equal(contracts.canTransitionAcademicVerification("SELF_ENTERED_UNVERIFIED", "USER_CONFIRMED"), true);
  assert.equal(contracts.canTransitionAcademicVerification("USER_CONFIRMED", "INSTITUTION_CONFIRMED"), false);
  assert.equal(contracts.canTransitionAcademicVerification("USER_CONFIRMED", "INSTITUTION_CONFIRMED", true), true);
  assert.equal(contracts.canTransitionAcademicDispute("NONE", "OPEN"), true);
  assert.equal(contracts.canTransitionAcademicDispute("RESOLVED", "OPEN"), false);
});

test("computation service composes existing engine, assessments, goals, and explicit non-persistence", () => {
  const computed = service.computeAcademicIntelligence(input());
  assert.equal(computed.ok, true);
  assert.equal(computed.average.status, "OK");
  assert.equal(computed.average.value.average, 0);
  assert.equal(computed.goals[0].result.value.maximumAchievable, 86.5);
  assert.equal(computed.persisted, false);
  assert.equal(computed.contractVersion, 1);
});

test("official view abstains without policy while preserving failure inputs", () => {
  const computed = service.computeAcademicIntelligence(input({ calculation: { scope: "CUMULATIVE", view: "OFFICIAL", method: "CREDIT" }, policy: undefined }));
  assert.equal(computed.average.status, "UNAVAILABLE_POLICY");
  assert.equal(computed.average.value, undefined);
});

test("unsupported policy based goals do not pretend to compute GPA or classification", () => {
  const computed = service.computeAcademicIntelligence(input({ goals: [goal({ metric: "CLASSIFICATION", targetValue: "First Class", policyId: "policy-1", policyVersion: "v1" })], goalEvaluations: [{ goalId: "goal-1", completedValues: [72], remainingCount: 1 }] }));
  assert.equal(computed.goals[0].status, "UNAVAILABLE_POLICY");
});

test("recovery scenarios compose R03A and stay hypothetical and non-persistent", () => {
  const scenario = { contractVersion: 1, scenarioId: "makeup-1", scenarioType: "MAKEUP", treatment: "REPLACE_FOR_PROJECTION", courseId: "course-1", assessments: [{ assessmentId: "exam-1", courseId: "course-1", category: "EXAM", maximumMarks: 100, weightPercent: 100, availability: "AVAILABLE", obtainedMarks: 40, verification: "SELF_REPORTED", outcome: "UNKNOWN", attemptId: "attempt-1" }], assessmentId: "exam-1", hypotheticalObtainedMarks: 70, attemptId: "attempt-2" };
  const before = structuredClone(scenario);
  const computed = service.computeAcademicIntelligence(input({ recoveryScenarios: [scenario] }));
  assert.equal(computed.recoveryProjections[0].status, "OK");
  assert.equal(computed.recoveryProjections[0].value.persisted, false);
  assert.deepEqual(scenario, before);
});

test("invalid ownership or result ledger context is rejected before computation", () => {
  const records = [ledger()];
  assert.deepEqual(contracts.validateAcademicLedgerContext(records, "workspace-1", "profile-1"), []);
  assert.equal(contracts.validateAcademicLedgerContext(records, "workspace-2", "profile-1").length, 1);
  assert.equal(contracts.validateAcademicLedgerContext(records, "workspace-1", "profile-2").length, 1);
});

test("input records are not mutated by the orchestration layer", () => {
  const request = input();
  const before = structuredClone(request);
  service.computeAcademicIntelligence(request);
  assert.deepEqual(request, before);
});
