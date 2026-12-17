import test from "node:test";
import assert from "node:assert/strict";
import { bootstrapOwner, evaluateOwnerOperation, evaluateScopedPermission, inspectWorkspaceReadOnly, lookupOwner, resolveMediaAttribution, revokeGrant, validateGrantDraft } from "../src/lib/par05a/governance-services.ts";
import { PrismaScopedGrantRepository } from "../src/lib/par05a/prisma-adapters.ts";

function ownerStore(records = []) {
  const used = new Set(); const accounts = new Set(["target"]); const auditEvents = [];
  return { auditEvents, transaction: async (work) => work({
    listOwnerRecords: async () => records,
    accountExists: async (id) => accounts.has(id),
    consumeBootstrapReplayToken: async (token) => { if (used.has(token)) return false; used.add(token); return true; },
    insertOwnerDesignation: async (record) => records.push(record),
    recordAuditEvent: async (event) => { auditEvents.push(event); return `audit-${auditEvents.length}`; },
  }) };
}
const now = new Date("2026-12-04T10:00:00Z");
const testGrantPolicy = { delegablePermissions: new Set(["CMS_MANAGE"]), supportedResourceTypes: new Set(["PORTFOLIO"]) };

test("Owner bootstrap requires server-resolved trusted operator, verified target, recent auth, confirmation and one-time token", async () => {
  const store = ownerStore(); const events = [];
  const request = { targetAccountId: "target", explicitConfirmation: true, replayToken: "once", now };
  const controls = { resolveAuthenticatedOperator: async () => ({ immutableAccountId: "operator", recentAuthenticationAt: new Date(+now - 60_000) }), verifyTrustedOperatorAuthority: async () => ({ allowed: true, authorityReference: "breakglass-ticket-1" }), verifyTargetAccount: async (id) => ({ immutableAccountId: id }), recentAuthenticationMaxAgeMs: 5 * 60_000 };
  const options = { newOwnerId: "owner-record", audit: async (e) => events.push(e) };
  const result = await bootstrapOwner(store, request, controls, options);
  assert.equal(result.code, "BOOTSTRAPPED");
  assert.equal(result.owner.id, "1");
  assert.equal(result.owner.appointedByAccountId, "operator");
  assert.equal(result.owner.auditReference, "audit-1");
  assert.equal((await bootstrapOwner(store, request, controls, options)).code, "BOOTSTRAP_DENIED");
  assert.equal(store.auditEvents.length, 2);
  assert.equal((await lookupOwner(store, "target")).code, "OWNER_FOUND");
  assert.equal((await lookupOwner(store, "operator")).code, "OWNER_IDENTITY_MISMATCH");
});

test("Owner record inconsistencies fail closed; transfer and recovery remain disabled", async () => {
  assert.equal((await lookupOwner(ownerStore([{ id: "1", immutableAccountId: "a", appointedByAccountId: "operator", auditReference: "event-1", state: "ACTIVE", version: 1 }, { id: "2", immutableAccountId: "b", state: "ACTIVE", version: 1 }]), "a")).code, "OWNER_INCONSISTENT");
  assert.equal((await lookupOwner(ownerStore([{ id: "1", immutableAccountId: "a", state: "ACTIVE", version: 1 }]), "a")).code, "OWNER_INCONSISTENT");
  assert.equal(evaluateOwnerOperation("OWNER", "TRANSFER"), false);
  assert.equal(evaluateOwnerOperation("OWNER", "RECOVER"), false);
  assert.equal(evaluateOwnerOperation("SUPER_ADMIN", "DESIGNATE"), false);
});

test("Scoped grants require approved exact scope and reject self escalation, unknown and reserved permissions", () => {
  const grant = { id: "g", subjectAccountId: "user", permission: "CMS_MANAGE", resourceType: "PORTFOLIO", resourceId: "p-1", grantedByAccountId: "owner", createdAt: now, effectiveAt: now, expiresAt: new Date(+now + 1000), revokedAt: null, revokedByAccountId: null, revokedAuditReference: null, version: 1, auditReference: "audit-1" };
  const policy = testGrantPolicy;
  assert.equal(evaluateScopedPermission({ accountId: "user", permission: "CMS_MANAGE", resource: { type: "PORTFOLIO", id: "p-1" }, grant: { ...grant, revokedAuditReference: null }, policy, now }).allowed, true);
  assert.equal(evaluateScopedPermission({ accountId: "user", permission: "CMS_MANAGE", resource: { type: "PORTFOLIO", id: "p-2" }, grant, policy, now }).code, "INVALID_GRANT");
  assert.equal(evaluateScopedPermission({ accountId: "user", permission: "CMS_MANAGE", resource: { type: "PORTFOLIO", id: "p-1" }, grant: { ...grant, revokedAuditReference: "event-2" }, policy, now }).code, "INVALID_GRANT");
  assert.equal(evaluateScopedPermission({ accountId: "user", permission: "ROLE_ASSIGN", resource: { type: "PORTFOLIO", id: "p-1" }, grant, policy, now }).code, "RESERVED");
  assert.equal(evaluateScopedPermission({ accountId: "user", permission: "UNKNOWN", resource: { type: "PORTFOLIO", id: "p-1" }, grant, policy, now }).code, "UNKNOWN_PERMISSION");
  assert.equal(validateGrantDraft({ ...grant, grantedByAccountId: "user", actorLevel: "OWNER", policy, now }), null);
  assert.equal(revokeGrant(grant, "SCOPED_ADMIN", "user", now, "revoke-audit"), null);
  const revoked = revokeGrant(grant, "OWNER", "owner", now, "revoke-audit");
  assert.equal(revoked.revokedByAccountId, "owner");
  assert.equal(revoked.revokedAuditReference, "revoke-audit");
});

test("Inspection resolves a server-side Super Admin and scope, and requires recent auth, reason, configured duration and successful audit", async () => {
  const events = []; let returned;
  const repo = { recordAudit: async (e) => events.push(e), readAllowlistedProjection: async (scope) => { returned = scope; return { id: "p", portfolioTitle: "Sample", passwordHash: "secret", mfaSecret: "secret", privateKey: "secret", encryptedVaultPayload: "secret" }; } };
  const input = { targetAccountId: "user", workspaceId: "w", resourceType: "PORTFOLIO_SUMMARY", resourceId: "p", purpose: "Support review", justification: "Review a reported display problem", correlationId: "req-1", now, requestedDurationMs: 60_000 };
  const controls = { resolveAuthenticatedActor: async () => ({ immutableAccountId: "admin", lastAuthenticatedAt: new Date(+now - 60_000) }), verifyExistingSuperAdmin: async () => true, verifyWorkspaceScope: async () => true, isApprovedPurpose: async () => true, maximumDurationMs: 3 * 60_000, maximumRecentAuthenticationAgeMs: 5 * 60_000 };
  const result = await inspectWorkspaceReadOnly(input, controls, repo);
  assert.equal(result.allowed, true);
  assert.deepEqual(result.record, { id: "p", portfolioTitle: "Sample" });
  assert.deepEqual(events.map((event) => event.outcome), ["STARTED", "SUCCEEDED"]);
  assert.equal(returned.workspaceId, "w");
  assert.equal((await inspectWorkspaceReadOnly(input, { ...controls, verifyExistingSuperAdmin: async () => false }, repo)).allowed, false);
  assert.equal((await inspectWorkspaceReadOnly(input, { ...controls, maximumDurationMs: null }, repo)).allowed, false);
  assert.equal((await inspectWorkspaceReadOnly({ ...input, resourceType: "SECURITY_VAULT" }, controls, repo)).allowed, false);
  assert.equal((await inspectWorkspaceReadOnly(input, controls, { ...repo, recordAudit: async () => { throw new Error("audit unavailable"); } })).code, "AUDIT_UNAVAILABLE");
});

test("destination user owns quota for admin uploads; global assets stay separate and unverified destinations fail closed", () => {
  assert.equal(resolveMediaAttribution({ uploaderAccountId: "admin", destinationOwnerAccountId: "user", authorizedDestination: true, isGlobalAdministrativeAsset: false }).ownerAccountId, "user");
  assert.equal(resolveMediaAttribution({ uploaderAccountId: "admin", destinationOwnerAccountId: null, authorizedDestination: true, isGlobalAdministrativeAsset: false }).category, "UNRESOLVED_OWNERSHIP");
  assert.equal(resolveMediaAttribution({ uploaderAccountId: "admin", destinationOwnerAccountId: null, authorizedDestination: true, isGlobalAdministrativeAsset: true }).category, "GLOBAL_ADMIN_MEDIA");
});

test("Prisma grant adapter verifies persisted Owner authority and atomically links audit evidence", async () => {
  const calls = []; let ownerActive = true; let grantRow = null;
  const grant = { id: "g-adapter", subjectAccountId: "user", permission: "CMS_MANAGE", resourceType: "PORTFOLIO", resourceId: "p-1", grantedByAccountId: "owner", createdAt: now, effectiveAt: now, expiresAt: new Date(+now + 1000), revokedAt: null, revokedByAccountId: null, revokedAuditReference: null, version: 1, auditReference: "placeholder" };
  const db = {
    ownerDesignation: { findFirst: async (args) => { calls.push(["owner", args]); return ownerActive ? { id: 1 } : null; } },
    auditLog: { create: async ({ data }) => { calls.push(["audit", data]); return data; } },
    scopedAdminGrant: {
      create: async ({ data }) => { calls.push(["create", data]); grantRow = { ...data }; return grantRow; },
      findUnique: async () => ({ grantedByUserId: "owner", subjectUserId: "user", permission: "CMS_MANAGE", scopeType: "PORTFOLIO", scopeId: "p-1" }),
      updateMany: async ({ data }) => { calls.push(["update", data]); return { count: 1 }; },
    },
  };
  const repo = new PrismaScopedGrantRepository({ $transaction: async (work) => work(db) }, testGrantPolicy, () => now);
  const created = await repo.create({ ...grant, revokedAuditReference: null, reasonCode: "APPROVED_SCOPE" });
  assert.equal(created.auditReference, calls.find(([kind]) => kind === "audit")[1].eventId);
  assert.equal(calls.find(([kind]) => kind === "create")[1].auditReference, created.auditReference);
  ownerActive = false;
  assert.equal(await repo.create({ ...grant, id: "rejected", revokedAuditReference: null, reasonCode: "APPROVED_SCOPE" }), null);
  assert.equal(await repo.revoke("g", 1, "owner", now), false);
  assert.equal(calls.filter(([kind]) => kind === "audit").length, 1);
  ownerActive = true;
  assert.equal(await repo.revoke("g", 1, "owner", now), true);
  assert.equal(calls.at(-1)[1].revokedAuditReference, calls.filter(([kind]) => kind === "audit").at(-1)[1].eventId);
});
