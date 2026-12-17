import assert from "node:assert/strict";
import test from "node:test";
import {
  OCEAN_GLASS_REFERENCE_V2,
  adaptLegacyAccountAppearance,
  validateAppearanceConfiguration,
} from "../src/lib/product/appearance-contract.ts";

test("v2 configuration preserves explicit zero and false while validating units", () => {
  const parsed = validateAppearanceConfiguration({
    version: 2,
    surface: { opacity: 0, blurPx: 0, borderOpacity: 0 },
    geometry: { radiusPx: 0 },
    motion: { enabled: false, reducedMotion: false },
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.surface.opacity, 0);
  assert.equal(parsed.value.geometry.radiusPx, 0);
  assert.equal(parsed.value.motion.enabled, false);
  assert.equal(parsed.value.motion.reducedMotion, false);
});

test("invalid values and unsupported keys are rejected or recorded without coercion", () => {
  const parsed = validateAppearanceConfiguration({ version: 2, surface: { opacity: 1.2, blurPx: -1 }, optics: { rainbowMode: true } });
  assert.equal(parsed.ok, false);
  assert.ok(parsed.issues.some(({ field, reason }) => field === "surface.opacity" && reason === "invalid"));
  assert.ok(parsed.issues.some(({ field, reason }) => field === "optics.rainbowMode" && reason === "unsupported"));
  assert.equal(parsed.value.surface.opacity, undefined);
});

test("unknown config versions are held for compatibility handling", () => {
  const parsed = validateAppearanceConfiguration({ version: 99, surface: { opacity: 0.4 } });
  assert.equal(parsed.ok, false);
  assert.equal(parsed.unsupportedVersion, 99);
  assert.equal(parsed.value, null);
});

test("Ocean Glass v2 target is actual 45 percent surface opacity and 26px, with no invented refraction", () => {
  assert.equal(OCEAN_GLASS_REFERENCE_V2.surface.opacity, 0.45);
  assert.equal(OCEAN_GLASS_REFERENCE_V2.geometry.radiusPx, 26);
  assert.equal(OCEAN_GLASS_REFERENCE_V2.optics, undefined);
});

test("legacy account conversion is read-only and retains legacy intensity semantics", () => {
  const legacy = { version: 1, dashboard: { mode: "override", presetId: "ocean-glass", performanceProfile: "balanced", glassIntensity: 45, radius: 26, reduceMotion: false }, portfolio: { mode: "inherit", presetId: "crispus" } };
  const before = structuredClone(legacy);
  const result = adaptLegacyAccountAppearance(legacy, "dashboard");
  assert.equal(result.status, "supported");
  assert.equal(result.layer.value.compatibility.mode, "legacy");
  assert.equal(result.layer.value.compatibility.legacy.glassLevel, 0.45);
  assert.equal(result.layer.value.surface, undefined);
  assert.deepEqual(legacy, before);
  assert.equal(adaptLegacyAccountAppearance({ version: 9 }, "dashboard").status, "unsupported");
});
