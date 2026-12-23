import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNT_APPEARANCE_DEFAULTS,
  accountAppearanceStorageKey,
  reconcileAccountAppearance,
  readAccountAppearance,
  readAccountAppearanceResult,
  resolveAppearanceSyncState,
  sanitizeAccountAppearance,
  writeAccountAppearance,
} from "../src/lib/product/account-appearance.ts";
import { resolveAppearanceEffects } from "../src/lib/product/appearance.ts";

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    values,
  };
}

test("appearance preferences are isolated by account and scope", () => {
  const storage = memoryStorage();
  const accountA = structuredClone(ACCOUNT_APPEARANCE_DEFAULTS);
  accountA.dashboard = { ...accountA.dashboard, mode: "override", presetId: "ocean-glass" };
  writeAccountAppearance(storage, "account-a", accountA);
  assert.equal(readAccountAppearance(storage, "account-a").dashboard.presetId, "ocean-glass");
  assert.equal(readAccountAppearance(storage, "account-a").portfolio.mode, "inherit");
  assert.equal(readAccountAppearance(storage, "account-b").dashboard.presetId, "crispus");
  assert.notEqual(accountAppearanceStorageKey("account-a"), accountAppearanceStorageKey("account-b"));
});

test("appearance settings are sanitized and malformed storage falls back to defaults", () => {
  const clean = sanitizeAccountAppearance({ version: 1, dashboard: { mode: "override", presetId: "not-a-preset", glassIntensity: 200, radius: 999, reduceMotion: true }, portfolio: null });
  assert.equal(clean.dashboard.mode, "override");
  assert.equal(clean.dashboard.presetId, "crispus");
  assert.equal(clean.dashboard.glassIntensity, 100);
  assert.equal(clean.dashboard.radius, 24);
  assert.equal(clean.dashboard.reduceMotion, true);
  assert.deepEqual(sanitizeAccountAppearance({ version: 9 }), ACCOUNT_APPEARANCE_DEFAULTS);
  const storage = memoryStorage();
  storage.setItem(accountAppearanceStorageKey("broken"), "{");
  assert.deepEqual(readAccountAppearance(storage, "broken"), ACCOUNT_APPEARANCE_DEFAULTS);
  assert.throws(() => accountAppearanceStorageKey("  "));
});

test("inaccessible browser storage is distinguished from an empty or malformed preference record", () => {
  const inaccessible = { getItem() { throw new Error("SecurityError"); } };
  assert.deepEqual(readAccountAppearanceResult(inaccessible, "account-a"), {
    preferences: ACCOUNT_APPEARANCE_DEFAULTS,
    storageAvailable: false,
  });

  const malformed = memoryStorage();
  malformed.setItem(accountAppearanceStorageKey("account-a"), "{");
  assert.deepEqual(readAccountAppearanceResult(malformed, "account-a"), {
    preferences: ACCOUNT_APPEARANCE_DEFAULTS,
    storageAvailable: true,
  });
  assert.deepEqual(readAccountAppearance(inaccessible, "account-a"), ACCOUNT_APPEARANCE_DEFAULTS);
});

test("appearance labels only local fallback or unsaved preview without a sync contract", () => {
  assert.deepEqual(resolveAppearanceSyncState(false), { kind: "local-fallback" });
  assert.deepEqual(resolveAppearanceSyncState(true), { kind: "unsaved-preview" });
});

test("appearance performance profiles disable decorative motion without a reduced-motion preference", () => {
  assert.equal(resolveAppearanceEffects("balanced").decorativeMotion, true);
  assert.equal(resolveAppearanceEffects("efficient").decorativeMotion, false);
  assert.equal(resolveAppearanceEffects("essential").decorativeMotion, false);
  assert.equal(resolveAppearanceEffects("balanced", { reducedMotion: true }).transitionMs, 0);
});

const appearanceInitial = () => structuredClone(ACCOUNT_APPEARANCE_DEFAULTS);
const appearanceChange = (value, scope, patch) => ({ ...value, [scope]: { ...value[scope], ...patch } });

test("adopts another tab's changes without a local preview", () => {
  const saved = appearanceInitial();
  const incoming = appearanceChange(saved, "dashboard", { mode: "override", radius: 26 });
  assert.deepEqual(reconcileAccountAppearance(saved, saved, incoming), { saved: incoming, draft: incoming, conflicts: [] });
});

test("preserves unrelated unsaved previews when another scope changes", () => {
  const saved = appearanceInitial();
  const draft = appearanceChange(saved, "dashboard", { mode: "override", radius: 26 });
  const incoming = appearanceChange(saved, "portfolio", { mode: "override", radius: 28 });
  const result = reconcileAccountAppearance(saved, draft, incoming);
  assert.deepEqual(result.draft.dashboard, draft.dashboard);
  assert.deepEqual(result.draft.portfolio, incoming.portfolio);
  assert.deepEqual(result.conflicts, []);
});

test("retains divergent previews and reports conflicts until resolved", () => {
  const saved = appearanceInitial();
  const draft = appearanceChange(saved, "dashboard", { mode: "override", radius: 26 });
  const incoming = appearanceChange(saved, "dashboard", { mode: "override", radius: 28 });
  const result = reconcileAccountAppearance(saved, draft, incoming);
  assert.deepEqual(result.conflicts, ["dashboard"]);
  assert.equal(result.draft.dashboard.radius, 26);
  assert.equal(result.saved.dashboard.radius, 28);
  assert.deepEqual(reconcileAccountAppearance(result.saved, result.draft, incoming, result.conflicts).conflicts, ["dashboard"]);
});

test("matching edits and cleared storage are reconciled safely", () => {
  const saved = appearanceInitial();
  const updated = appearanceChange(saved, "dashboard", { mode: "override", radius: 26 });
  assert.deepEqual(reconcileAccountAppearance(saved, updated, updated).conflicts, []);
  const draft = appearanceChange(updated, "dashboard", { radius: 28 });
  const result = reconcileAccountAppearance(updated, draft, saved);
  assert.equal(result.draft.dashboard.radius, 28);
  assert.deepEqual(result.conflicts, ["dashboard"]);
});
