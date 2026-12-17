import test from "node:test";
import assert from "node:assert/strict";
import { canonicalResultIdentityKey, validateResultIdentity } from "../../src/lib/academic-persistence/result-identity.ts";

const identity = (overrides = {}) => ({ workspaceId: "w:1", academicYearId: "year", academicTermId: null, courseId: "course", assessmentKey: "assessment", attemptKey: "ordinary:1", ...overrides });

test("canonical identity includes workspace, course, period, assessment and attempt", () => {
  assert.notEqual(canonicalResultIdentityKey(identity()), canonicalResultIdentityKey(identity({ academicTermId: "term" })));
  assert.notEqual(canonicalResultIdentityKey(identity()), canonicalResultIdentityKey(identity({ attemptKey: "repeat:1" })));
  assert.notEqual(canonicalResultIdentityKey(identity()), canonicalResultIdentityKey(identity({ workspaceId: "w" })));
});

test("identity rejects untrusted owner fields and malformed identifiers", () => {
  assert.ok(validateResultIdentity({ ...identity(), ownerUserId: "attacker" }).includes("IDENTITY_UNSUPPORTED_FIELD"));
  assert.ok(validateResultIdentity(identity({ assessmentKey: " x" })).some((code) => code.includes("ASSESSMENT_KEY")));
  assert.deepEqual(validateResultIdentity(identity()), []);
});
