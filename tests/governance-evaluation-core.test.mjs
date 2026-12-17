import assert from "node:assert/strict";
import test from "node:test";

const { resolveGovernanceAuthority, ownerOnlyOperationAllowed, evaluateScopedGrant, createScopedGrantDraft, revokeScopedGrant, revokeScopedGrantByOwner, scopedGrantStatus, createGovernanceAuditEvent } = await import("../src/lib/governance-evaluation-core.ts");
const now = new Date("2026-12-04T00:00:00.000Z");
const grant = (patch = {}) => ({ subjectUserId: "admin-1", permission: "ACCOUNT_VIEW", scopeType: "ACCOUNT", scopeId: "acct-1", revokedAt: null, expiresAt: null, ...patch });

test("Owner designation takes precedence while legacy Super Admin remains recognized", () => {
  assert.deepEqual(resolveGovernanceAuthority({ userId: "owner-1", role: "USER" }, { userId: "owner-1", state: "ACTIVE" }), { level: "OWNER", provenance: "TRUSTED_OWNER_DESIGNATION" });
  assert.deepEqual(resolveGovernanceAuthority({ userId: "admin-1", role: "SUPER_ADMIN" }, null), { level: "SUPER_ADMIN", provenance: "EXISTING_ROLE" });
  assert.equal(resolveGovernanceAuthority({ userId: "admin-1", role: "SUPER_ADMIN" }, { userId: "admin-1", state: "SUSPENDED" }).level, "SUPER_ADMIN");
  assert.equal(ownerOnlyOperationAllowed({ level: "OWNER", provenance: "TRUSTED_OWNER_DESIGNATION" }, "GRANT_ADMIN"), true);
  assert.equal(ownerOnlyOperationAllowed({ level: "SUPER_ADMIN", provenance: "EXISTING_ROLE" }, "GRANT_ADMIN"), false);
});

test("scoped grants require exact user, permission, resource and Owner-approved delegation", () => {
  const input = { principalUserId: "admin-1", grant: grant(), permission: "ACCOUNT_VIEW", resource: { type: "ACCOUNT", id: "acct-1" }, delegablePermissions: new Set(["ACCOUNT_VIEW"]), now };
  assert.equal(evaluateScopedGrant(input).allowed, true);
  assert.equal(evaluateScopedGrant({ ...input, resource: { type: "ACCOUNT", id: "acct-2" } }).allowed, false);
  assert.equal(evaluateScopedGrant({ ...input, principalUserId: "admin-2" }).allowed, false);
  assert.equal(evaluateScopedGrant({ ...input, delegablePermissions: new Set() }).reason, "PERMISSION_NOT_APPROVED_FOR_DELEGATION");
});

test("expired and revoked grants fail closed", () => {
  const input = { principalUserId: "admin-1", permission: "ACCOUNT_VIEW", resource: { type: "ACCOUNT", id: "acct-1" }, delegablePermissions: new Set(["ACCOUNT_VIEW"]), now };
  assert.equal(evaluateScopedGrant({ ...input, grant: grant({ expiresAt: new Date(now.getTime()) }) }).reason, "GRANT_INVALID_OR_EXPIRED");
  assert.equal(evaluateScopedGrant({ ...input, grant: grant({ revokedAt: new Date(now.getTime() - 1) }) }).allowed, false);
  const revoked = revokeScopedGrant(grant(), now);
  assert.equal(scopedGrantStatus(revoked, now), "REVOKED");
  assert.equal(scopedGrantStatus(grant({ expiresAt: new Date(now.getTime() - 1) }), now), "EXPIRED");
  assert.equal(revokeScopedGrantByOwner(grant(), { level: "SUPER_ADMIN", provenance: "EXISTING_ROLE" }, now), null);
  assert.equal(revokeScopedGrantByOwner(grant(), { level: "OWNER", provenance: "TRUSTED_OWNER_DESIGNATION" }, now).revokedAt, now);
});

test("grant drafting requires Owner, approved permission, exact finite scope and bounded expiry", () => {
  const input = { id: "grant-1", authority: { level: "OWNER", provenance: "TRUSTED_OWNER_DESIGNATION" }, grantedByUserId: "owner-1", subjectUserId: "admin-1", permission: "ACCOUNT_VIEW", scopeType: "ACCOUNT", scopeId: "acct-1", reasonCode: "SUPPORT_CASE", expiresAt: new Date(now.getTime() + 60_000), delegablePermissions: new Set(["ACCOUNT_VIEW"]), now };
  assert.equal(createScopedGrantDraft(input)?.subjectUserId, "admin-1");
  assert.equal(createScopedGrantDraft({ ...input, scopeId: "*" }), null);
  assert.equal(createScopedGrantDraft({ ...input, subjectUserId: "owner-1" }), null);
  assert.equal(createScopedGrantDraft({ ...input, authority: { level: "SUPER_ADMIN", provenance: "EXISTING_ROLE" } }), null);
  assert.equal(createScopedGrantDraft({ ...input, expiresAt: now }), null);
});

test("sensitive resource and privilege grants remain excluded", () => {
  const input = { principalUserId: "admin-1", grant: grant({ permission: "ROLE_ASSIGN", scopeType: "ACCOUNT", scopeId: "acct-1" }), permission: "ROLE_ASSIGN", resource: { type: "ACCOUNT", id: "acct-1" }, delegablePermissions: new Set(["ROLE_ASSIGN"]), now };
  assert.equal(evaluateScopedGrant(input).reason, "OWNER_ONLY_EXCLUDED");
  assert.equal(evaluateScopedGrant({ ...input, permission: "ACCOUNT_VIEW", resource: { type: "SECURITY_VAULT", id: "vault-1" }, grant: grant({ scopeType: "SECURITY_VAULT", scopeId: "vault-1" }) }).reason, "OWNER_ONLY_EXCLUDED");
});

test("audit construction records identifiers and reason without arbitrary payloads", () => {
  const event = createGovernanceAuditEvent({ actorUserId: "owner-1", targetUserId: "user-1", action: "GRANT_REVOKED", outcome: "SUCCEEDED", reasonCode: "OWNER_REQUEST", correlationId: "corr-1", occurredAt: now });
  assert.equal(event.occurredAt, now.toISOString());
  assert.equal("secret" in event, false);
});
