import assert from "node:assert/strict";
import test from "node:test";

const { matchesActiveOwnerDesignation, scopedGrantAllows } = await import("../src/lib/governance-foundation.ts");

test("Owner designation requires a trusted active record matching the authenticated identity", () => {
  assert.equal(matchesActiveOwnerDesignation("owner-1", { userId: "owner-1", state: "ACTIVE" }), true);
  assert.equal(matchesActiveOwnerDesignation("user-1", { userId: "owner-1", state: "ACTIVE" }), false);
  assert.equal(matchesActiveOwnerDesignation("owner-1", { userId: "owner-1", state: "PENDING" }), false);
  assert.equal(matchesActiveOwnerDesignation("owner-1", null), false);
});

test("scoped grants require exact user, permission, resource, active state and expiry", () => {
  const now = new Date("2026-12-04T00:00:00.000Z");
  const grant = { subjectUserId: "admin-1", permission: "CMS_MANAGE", scopeType: "portfolio", scopeId: "portfolio-1", revokedAt: null, expiresAt: new Date("2026-12-05T00:00:00.000Z") };
  assert.equal(scopedGrantAllows("admin-1", grant, "CMS_MANAGE", { type: "portfolio", id: "portfolio-1" }, now), true);
  assert.equal(scopedGrantAllows("other-1", grant, "CMS_MANAGE", { type: "portfolio", id: "portfolio-1" }, now), false);
  assert.equal(scopedGrantAllows("admin-1", grant, "CMS_MANAGE", { type: "portfolio", id: "portfolio-2" }, now), false);
  assert.equal(scopedGrantAllows("admin-1", { ...grant, revokedAt: now }, "CMS_MANAGE", { type: "portfolio", id: "portfolio-1" }, now), false);
  assert.equal(scopedGrantAllows("admin-1", { ...grant, expiresAt: now }, "CMS_MANAGE", { type: "portfolio", id: "portfolio-1" }, now), false);
  assert.equal(scopedGrantAllows("admin-1", { ...grant, scopeId: "" }, "CMS_MANAGE", { type: "portfolio", id: "" }, now), false);
});
