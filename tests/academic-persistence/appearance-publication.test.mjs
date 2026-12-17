import test from "node:test";
import assert from "node:assert/strict";
import { validatePublishedAppearanceSnapshot } from "../../src/lib/academic-persistence/appearance-publication.ts";

const snapshot = { contractVersion: 1, sourcePreferenceRevision: 4, appearance: { version: 2, presetId: "ocean-glass", surface: { opacity: 0.45 }, geometry: { radiusPx: 26 } } };
test("public appearance snapshot keeps approved appearance values and explicitly uses public scope", () => {
  const result = validatePublishedAppearanceSnapshot(snapshot);
  assert.equal(result.ok, true);
  assert.equal(result.value.appearance.scope, "public");
  assert.equal(result.value.appearance.surface.opacity, 0.45);
  assert.equal(result.value.appearance.geometry.radiusPx, 26);
});
test("private dashboard preferences, account identifiers and unsafe config fields are rejected", () => {
  assert.ok(validatePublishedAppearanceSnapshot({ ...snapshot, dashboardPreference: { presetId: "private" } }).issues.includes("PUBLIC_APPEARANCE_PRIVATE_OR_UNKNOWN_FIELD"));
  assert.ok(validatePublishedAppearanceSnapshot({ ...snapshot, ownerUserId: "user" }).issues.includes("PUBLIC_APPEARANCE_PRIVATE_OR_UNKNOWN_FIELD"));
  assert.equal(validatePublishedAppearanceSnapshot({ ...snapshot, appearance: { version: 2, surface: { opacity: 2 } } }).ok, false);
});
