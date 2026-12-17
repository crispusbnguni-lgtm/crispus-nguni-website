import test from "node:test";
import assert from "node:assert/strict";
import {
  createAppearancePreferenceClientState,
  isAppearanceAccountContextCurrent,
  prepareLegacyAppearanceImport,
  transitionAppearancePreferenceState,
} from "../src/lib/product/appearance-preference-state.ts";
import { legacyRefractionStrength, mapAppearanceToLiquidGlass } from "../src/lib/product/appearance-glass-adapter.ts";
import { resolveAppearance } from "../src/lib/product/appearance-resolver.ts";
import { ACCOUNT_APPEARANCE_DEFAULT, ACCOUNT_APPEARANCE_DEFAULTS, accountAppearanceStorageKey, readAccountAppearance, writeAccountAppearance } from "../src/lib/product/account-appearance.ts";

const ocean = {
  version: 2,
  scope: "dashboard",
  presetId: "ocean-glass",
  compatibility: { mode: "version2" },
  surface: { opacity: 0.45 },
  geometry: { radiusPx: 26 },
};

test("legacy ReaderProvider v2 import is explicit, bounded and keeps opacity separate from refraction", () => {
  const result = prepareLegacyAppearanceImport(JSON.stringify({
    version: 2,
    overrides: { appearancePreset: "crystal", glassLevel: 0, frostLevel: 0.2, transparency: 0.7, reflectionLevel: 0, glassDepth: 0.4, reduceMotion: false, reduceTransparency: true },
  }), "portfolio");
  assert.equal(result.status, "ready");
  assert.equal(result.source, "reader-preferences");
  assert.equal(result.configuration.scope, "portfolio");
  assert.equal(result.configuration.presetId, "crystal");
  assert.equal(result.configuration.compatibility.mode, "legacy");
  assert.equal(result.configuration.compatibility.legacy.glassLevel, 0);
  assert.equal(result.configuration.compatibility.legacy.refractionStrength, undefined);
  assert.equal(result.configuration.surface?.opacity, undefined);
  assert.equal(result.configuration.motion.reducedMotion, false);
  assert.equal(result.reduceTransparency, true);
});

test("flat legacy import validates supported values and reports invalid fields", () => {
  const result = prepareLegacyAppearanceImport(JSON.stringify({ glassLevel: 1.2, appearancePreset: "private-preset", reduceMotion: "yes" }), "dashboard");
  assert.equal(result.version, 1);
  assert.equal(result.status, "invalid");
  assert.deepEqual(result.issues.map((issue) => issue.field).sort(), [
    "overrides.appearancePreset",
    "overrides.glassLevel",
    "overrides.reduceMotion",
  ]);
  assert.equal(result.configuration, null);
});

test("missing, malformed and unsupported local preference records remain distinguishable", () => {
  assert.equal(prepareLegacyAppearanceImport(null, "dashboard").status, "missing");
  assert.equal(prepareLegacyAppearanceImport("{", "dashboard").status, "invalid");
  const unsupported = prepareLegacyAppearanceImport(JSON.stringify({ version: 99, overrides: {} }), "dashboard");
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.version, 99);
});

test("empty local records are not reported as imported settings", () => {
  const result = prepareLegacyAppearanceImport(JSON.stringify({ version: 2, overrides: {} }), "dashboard");
  assert.equal(result.status, "empty");
  assert.equal(result.configuration, null);
});

test("import confirmation only fills an unsaved draft; cancel preserves confirmed state", () => {
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "import-prepared", configuration: ocean });
  assert.equal(state.draft, null);
  assert.ok(state.importCandidate);
  state = transitionAppearancePreferenceState(state, { type: "import-confirm" });
  assert.equal(state.phase, "editing");
  assert.equal(state.draft.surface.opacity, 0.45);
  assert.equal(state.serverStatus, "not-connected");
  state = transitionAppearancePreferenceState(state, { type: "cancel" });
  assert.equal(state.draft, null);
  assert.equal(state.message.includes("unchanged"), true);
});

test("account switching clears private draft, import and revision state", () => {
  assert.equal(isAppearanceAccountContextCurrent("account-a", "account-b", true), false);
  assert.equal(isAppearanceAccountContextCurrent("account-a", "account-a", false), false);
  assert.equal(isAppearanceAccountContextCurrent("account-a", "account-a", true), true);
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "draft", configuration: ocean });
  state = transitionAppearancePreferenceState(state, { type: "import-prepared", configuration: ocean });
  state = { ...state, revision: 8, lastConfirmedServerState: { version: 2, context: "dashboard", revision: 8, updatedAt: "2026-12-09T00:00:00Z", configuration: ocean } };
  state = transitionAppearancePreferenceState(state, { type: "account-changed", accountId: "account-b", context: "dashboard" });
  assert.equal(state.authenticatedAccountId, "account-b");
  assert.equal(state.draft, null);
  assert.equal(state.importCandidate, null);
  assert.equal(state.revision, null);
  assert.equal(state.lastConfirmedServerState, null);
});

test("stale account and request responses cannot overwrite current client state", () => {
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "draft", configuration: ocean });
  state = transitionAppearancePreferenceState(state, { type: "save-start", accountId: "account-a", requestId: "req-a" });
  state = transitionAppearancePreferenceState(state, { type: "account-changed", accountId: "account-b", context: "dashboard" });
  const stale = transitionAppearancePreferenceState(state, { type: "save-success", accountId: "account-a", requestId: "req-a", snapshot: { version: 2, context: "dashboard", revision: 1, updatedAt: "2026-12-09T00:00:00Z", configuration: ocean } });
  assert.equal(stale.authenticatedAccountId, "account-b");
  assert.equal(stale.revision, null);
  assert.equal(stale.serverStatus, "not-connected");
});

test("revision conflicts require review and never automatically retry or replace the draft", () => {
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  const userDraft = { ...ocean, surface: { opacity: 0.6 } };
  state = transitionAppearancePreferenceState(state, { type: "draft", configuration: userDraft });
  state = transitionAppearancePreferenceState(state, { type: "save-start", accountId: "account-a", requestId: "req-1" });
  state = transitionAppearancePreferenceState(state, { type: "conflict", accountId: "account-a", requestId: "req-1", snapshot: { version: 2, context: "dashboard", revision: 3, updatedAt: "2026-12-09T00:00:00Z", configuration: ocean } });
  assert.equal(state.phase, "conflict");
  assert.equal(state.draft.surface.opacity, 0.6);
  assert.equal(state.revision, 3);
  state = transitionAppearancePreferenceState(state, { type: "reload-confirmed" });
  assert.equal(state.draft.surface.opacity, 0.45);

  state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "draft", configuration: userDraft });
  state = transitionAppearancePreferenceState(state, { type: "save-start", accountId: "account-a", requestId: "req-2" });
  state = transitionAppearancePreferenceState(state, { type: "conflict", accountId: "account-a", requestId: "req-2", snapshot: { version: 2, context: "dashboard", revision: 3, updatedAt: "2026-12-09T00:00:00Z", configuration: ocean } });
  state = transitionAppearancePreferenceState(state, { type: "keep-local-draft" });
  assert.equal(state.phase, "editing");
  assert.equal(state.draft.surface.opacity, 0.6);
});

test("server responses require a matching pending request and valid context revision", () => {
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "draft", configuration: ocean });
  state = transitionAppearancePreferenceState(state, { type: "save-start", accountId: "account-a", requestId: "req-1" });
  const wrongRequest = transitionAppearancePreferenceState(state, { type: "save-success", accountId: "account-a", requestId: "old", snapshot: { version: 2, context: "dashboard", revision: 1, updatedAt: "2026-12-09T00:00:00Z", configuration: ocean } });
  assert.equal(wrongRequest.phase, "saving");
  const wrongContext = transitionAppearancePreferenceState(state, { type: "save-success", accountId: "account-a", requestId: "req-1", snapshot: { version: 2, context: "portfolio", revision: 1, updatedAt: "2026-12-09T00:00:00Z", configuration: { ...ocean, scope: "portfolio" } } });
  assert.equal(wrongContext.phase, "error");
  assert.equal(wrongContext.serverStatus, "not-connected");
});

test("persistence-unavailable state does not claim an account save", () => {
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "draft", configuration: ocean });
  state = transitionAppearancePreferenceState(state, { type: "persistence-unavailable" });
  assert.equal(state.phase, "local-only");
  assert.equal(state.serverStatus, "unavailable");
  assert.equal(state.lastConfirmedServerState, null);
  assert.match(state.message, /no successful account save/i);
});

test("context reset rejects a configuration for another scope", () => {
  let state = createAppearancePreferenceClientState("account-a", "dashboard");
  state = transitionAppearancePreferenceState(state, { type: "reset-context", configuration: { ...ocean, scope: "portfolio" } });
  assert.equal(state.phase, "error");
  assert.match(state.message, /does not match this context/i);
});

test("adapter applies independent v2 opacity and radius while leaving unspecified refraction unset", () => {
  const resolved = resolveAppearance([{ source: "preview", value: ocean }], { capability: { supportsOpticalRendering: true } }).configuration;
  const mapped = mapAppearanceToLiquidGlass(resolved);
  assert.equal(mapped.radiusPx, 26);
  assert.match(String(mapped.style.background), /45%/);
  assert.equal(mapped.optics?.strength, undefined);
});

test("legacy compatibility strength is reused only when explicitly requested", () => {
  assert.equal(Math.round(legacyRefractionStrength(0.72) * 1000) / 1000, 0.178);
  assert.equal(legacyRefractionStrength(0), 0.07);
  assert.equal(legacyRefractionStrength(2), 0.22);
});

test("explicit zero opacity, border, highlight and refraction remain effective", () => {
  const resolved = resolveAppearance([{ source: "preview", value: {
    ...ocean,
    surface: { opacity: 0, borderOpacity: 0, highlightOpacity: 0 },
    optics: { refractionStrength: 0 },
  } }], { capability: { supportsOpticalRendering: true } }).configuration;
  const mapped = mapAppearanceToLiquidGlass(resolved);
  assert.match(String(mapped.style.background), /0%/);
  assert.match(String(mapped.style.borderColor), /0%/);
  assert.match(String(mapped.style.boxShadow), /0%/);
  assert.equal(mapped.optics?.strength, 0);
});

test("account-local v1 envelope round-trips v2 explicit zeros without rewriting legacy records", () => {
  const records = new Map();
  const storage = { setItem: (key, value) => records.set(key, value), getItem: (key) => records.get(key) ?? null };
  const key = accountAppearanceStorageKey("account-a");
  const saved = writeAccountAppearance(storage, "account-a", {
    version: 1,
    dashboard: { ...ACCOUNT_APPEARANCE_DEFAULT, mode: "override", reduceTransparency: false, appearanceV2: { ...ocean, surface: { opacity: 0, borderOpacity: 0, highlightOpacity: 0 }, optics: { refractionStrength: 0 }, geometry: { radiusPx: 0 } } },
    portfolio: ACCOUNT_APPEARANCE_DEFAULTS.portfolio,
  });
  assert.equal(key, "crispus:appearance-scope:v1:account-a");
  assert.equal(saved.dashboard.appearanceV2.surface.opacity, 0);
  assert.equal(saved.dashboard.appearanceV2.optics.refractionStrength, 0);
  assert.equal(saved.dashboard.reduceTransparency, false);
  let wrote = false;
  const legacyStorage = { getItem: () => JSON.stringify({ version: 1, dashboard: { ...ACCOUNT_APPEARANCE_DEFAULT, mode: "override", glassIntensity: 64 }, portfolio: ACCOUNT_APPEARANCE_DEFAULTS.portfolio }), setItem: () => { wrote = true; } };
  const legacy = readAccountAppearance(legacyStorage, "account-a");
  assert.equal(legacy.dashboard.glassIntensity, 64);
  assert.equal(legacy.dashboard.appearanceV2, undefined);
  assert.equal(wrote, false);
});
