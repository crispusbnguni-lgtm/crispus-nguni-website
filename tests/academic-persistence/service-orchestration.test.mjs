import test from "node:test";
import assert from "node:assert/strict";
import { appendAcademicResult } from "../../src/lib/academic-persistence/result-service.ts";
import { appendAcademicGoal } from "../../src/lib/academic-persistence/goal-service.ts";
import { saveAccountAppearance } from "../../src/lib/academic-persistence/appearance-service.ts";

const actor = { actorUserId: "user-1", workspaceId: "workspace-1" };
const resultInput = {
  assessmentTitle: "CAT 1", category: "CAT", maximumMarks: "20", obtainedMarks: "0", weightPercent: "20", creditsSnapshot: null,
  availability: "AVAILABLE", outcome: "FAILED", dispute: "NONE", attemptType: "ORDINARY", correctionReasonCode: null,
  institutionAssociationId: null, programmeAssociationId: null, sourceReference: null, evidenceReference: null,
};

test("result service derives workspace and preserves a genuine zero for atomic repository write", async () => {
  let received;
  const port = { appendRevision: async (command) => { received = command; return { ok: true, value: { id: "record-1", revision: 1, value: command.value } }; } };
  const result = await appendAcademicResult(actor, {
    identity: { academicYearId: "year-1", academicTermId: null, courseId: "course-1", assessmentKey: "cat-1", attemptKey: "ordinary" },
    expectedRevision: null, input: resultInput, idempotencyKey: "result:1",
  }, port);
  assert.equal(result.ok, true);
  assert.equal(received.identity.workspaceId, actor.workspaceId);
  assert.equal(received.value.obtainedMarks, "0.0000");
  assert.equal(received.expectedRevision, null);
  assert.equal(received.nextRevision, 1);
});

test("result service fails closed without durable repository and rejects invalid input", async () => {
  assert.deepEqual(await appendAcademicResult(actor, {
    identity: { academicYearId: "year-1", academicTermId: null, courseId: "course-1", assessmentKey: "cat-1", attemptKey: "ordinary" },
    expectedRevision: null, input: resultInput, idempotencyKey: "result:1",
  }, null), { ok: false, code: "PERSISTENCE_UNAVAILABLE", retryable: true });
  let called = false;
  const bad = await appendAcademicResult(actor, {
    identity: { academicYearId: "year-1", academicTermId: null, courseId: "course-1", assessmentKey: "cat-1", attemptKey: "ordinary" },
    expectedRevision: null, input: { ...resultInput, obtainedMarks: "21" }, idempotencyKey: "result:2",
  }, { appendRevision: async () => { called = true; return { ok: true, value: { id: "bad", revision: 1, value: {} } }; } });
  assert.equal(bad.ok, false);
  assert.equal(called, false);
});

test("result correction requires a reason before the durable port is called", async () => {
  let called = false;
  const result = await appendAcademicResult(actor, {
    identity: { academicYearId: "year-1", academicTermId: null, courseId: "course-1", assessmentKey: "cat-1", attemptKey: "ordinary" },
    expectedRevision: 1, input: resultInput, idempotencyKey: "result:correction",
  }, { appendRevision: async () => { called = true; return { ok: true, value: { id: "x", revision: 2, value: {} } }; } });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});

test("personal goal supports a term goal without policy and canonicalizes TERM identity", async () => {
  let received;
  const result = await appendAcademicGoal(actor, {
    scope: { scope: "TERM", academicTermId: "term-1" }, goalId: null, expectedRevision: null,
    input: { metric: "PERCENTAGE_MEAN", targetValue: "70", effectiveFrom: "2026-01-01", policyId: null }, idempotencyKey: "goal:1",
  }, { appendRevision: async (command) => { received = command; return { ok: true, value: { id: "goal-revision-1", revision: 1, value: command.input } }; } });
  assert.equal(result.ok, true);
  assert.equal(received.scopeKey, "term:term-1");
  assert.equal(received.input.policyId, null);
});

test("goal create rejects caller-supplied current revision", async () => {
  let called = false;
  const result = await appendAcademicGoal(actor, {
    scope: { scope: "COURSE", courseId: "course-1" }, goalId: null, expectedRevision: 2,
    input: { metric: "PERCENTAGE_MEAN", targetValue: "70", effectiveFrom: "2026-01-01" }, idempotencyKey: "goal:2",
  }, { appendRevision: async () => { called = true; return { ok: true, value: { id: "x", revision: 1, value: {} } }; } });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});

test("goal service rejects non-object bodies without calling the durable port", async () => {
  let called = false;
  const result = await appendAcademicGoal(actor, {
    scope: { scope: "COURSE", courseId: "course-1" }, goalId: null, expectedRevision: null,
    input: null, idempotencyKey: "goal:null",
  }, { appendRevision: async () => { called = true; return { ok: true, value: { id: "x", revision: 1, value: {} } }; } });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});

test("appearance service validates configuration and keeps contexts separate", async () => {
  let received;
  const result = await saveAccountAppearance(actor, {
    scope: "dashboard", expectedRevision: null, idempotencyKey: "appearance:1",
    configuration: { version: 2, surface: { opacity: 0.45 }, geometry: { radiusPx: 26 } },
  }, { saveOverride: async (command) => { received = command; return { ok: true, value: { id: "appearance-revision-1", revision: 1, value: command.configuration } }; } });
  assert.equal(result.ok, true);
  assert.equal(received.configuration.scope, "dashboard");
  assert.equal(received.configuration.surface.opacity, 0.45);
  assert.equal(received.configuration.geometry.radiusPx, 26);
});

test("appearance service rejects cross-context configuration and returns unavailable without repository", async () => {
  const invalid = await saveAccountAppearance(actor, {
    scope: "dashboard", expectedRevision: null, idempotencyKey: "appearance:2",
    configuration: { version: 2, scope: "portfolio" },
  }, { saveOverride: async () => { throw new Error("must not call"); } });
  assert.equal(invalid.ok, false);
  const unavailable = await saveAccountAppearance(actor, {
    scope: "portfolio", expectedRevision: null, idempotencyKey: "appearance:3", configuration: { version: 2 },
  }, null);
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, "PERSISTENCE_UNAVAILABLE");
});
