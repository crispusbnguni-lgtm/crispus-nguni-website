import assert from "node:assert/strict";
import test from "node:test";
import { OCEAN_GLASS_REFERENCE_V2, SAFE_SYSTEM_APPEARANCE } from "../src/lib/product/appearance-contract.ts";
import { resolveAppearance, resolvePublishedAppearance } from "../src/lib/product/appearance-resolver.ts";

test("fixed precedence is global, preset, account, context, then preview", () => {
  const resolved = resolveAppearance([
    { source: "preview", value: { version: 2, surface: { opacity: 0 } } },
    { source: "account", value: { version: 2, surface: { opacity: 0.3 } } },
    { source: "global", value: { version: 2, surface: { opacity: 0.7 } } },
    { source: "context", value: { version: 2, geometry: { radiusPx: 18 } } },
    { source: "preset", value: { version: 2, geometry: { radiusPx: 26 } } },
  ], { capability: { supportsOpticalRendering: true } });
  assert.equal(resolved.configuration.surface.opacity, 0);
  assert.equal(resolved.configuration.geometry.radiusPx, 18);
  assert.equal(resolved.metadata.sourceByField["surface.opacity"], "preview");
  assert.equal(resolved.metadata.sourceByField["geometry.radiusPx"], "context");
});

test("explicit zero and false override earlier layers without being treated as missing", () => {
  const resolved = resolveAppearance([
    { source: "global", value: { version: 2, surface: { opacity: 0.4 }, motion: { enabled: true } } },
    { source: "account", value: { version: 2, surface: { opacity: 0 }, motion: { enabled: false } } },
  ], { capability: { supportsOpticalRendering: true } });
  assert.equal(resolved.configuration.surface.opacity, 0);
  assert.equal(resolved.configuration.motion.enabled, false);
});

test("global changes affect inherited values but leave explicit account values intact", () => {
  const inheritedA = resolveAppearance([{ source: "global", value: { version: 2, surface: { opacity: 0.3 } } }]);
  const inheritedB = resolveAppearance([{ source: "global", value: { version: 2, surface: { opacity: 0.8 } } }]);
  const personal = { version: 2, surface: { opacity: 0.45 } };
  const personalA = resolveAppearance([{ source: "global", value: { version: 2, surface: { opacity: 0.3 } } }, { source: "account", value: personal }]);
  const personalB = resolveAppearance([{ source: "global", value: { version: 2, surface: { opacity: 0.8 } } }, { source: "account", value: personal }]);
  assert.equal(inheritedA.configuration.surface.opacity, 0.3);
  assert.equal(inheritedB.configuration.surface.opacity, 0.8);
  assert.equal(personalA.configuration.surface.opacity, 0.45);
  assert.equal(personalB.configuration.surface.opacity, 0.45);
  assert.deepEqual(personal, { version: 2, surface: { opacity: 0.45 } });
});

test("preview layers remain ephemeral and do not mutate saved configuration", () => {
  const saved = { version: 2, surface: { opacity: 0.6 }, geometry: { radiusPx: 24 } };
  const snapshot = structuredClone(saved);
  const result = resolveAppearance([{ source: "account", value: saved }, { source: "preview", value: { version: 2, surface: { opacity: 0.45 } } }]);
  assert.equal(result.configuration.surface.opacity, 0.45);
  assert.deepEqual(saved, snapshot);
});

test("dashboard and portfolio contexts resolve independently and reset returns to current global defaults", () => {
  const global = { source: "global", value: { version: 2, surface: { opacity: 0.72 } } };
  const dashboard = resolveAppearance([global, { source: "context", value: { version: 2, scope: "dashboard", surface: { opacity: 0.3 } } }]);
  const portfolio = resolveAppearance([global, { source: "context", value: { version: 2, scope: "portfolio", surface: { opacity: 0.45 } } }]);
  const reset = resolveAppearance([global]);
  assert.equal(dashboard.configuration.surface.opacity, 0.3);
  assert.equal(dashboard.configuration.scope, "dashboard");
  assert.equal(portfolio.configuration.surface.opacity, 0.45);
  assert.equal(portfolio.configuration.scope, "portfolio");
  assert.equal(reset.configuration.surface.opacity, 0.72);
});

test("accessibility and device adaptations affect effective config and report provenance", () => {
  const input = { version: 2, surface: { opacity: 0.45, blurPx: 12 }, optics: { refractionStrength: 0.2 }, motion: { enabled: true } };
  const before = structuredClone(input);
  const reduced = resolveAppearance([{ source: "preset", value: input }], { accessibility: { reducedMotion: true, reducedTransparency: true } });
  assert.equal(reduced.configuration.motion.enabled, false);
  assert.equal(reduced.configuration.surface.opacity, 1);
  assert.equal(reduced.configuration.surface.blurPx, 0);
  assert.equal(reduced.configuration.rendering.forceFallback, true);
  assert.equal(reduced.metadata.sourceByField["surface.opacity"], "accessibility");
  assert.ok(reduced.metadata.adaptations.includes("reduced-transparency"));
  const capability = resolveAppearance([{ source: "preset", value: input }], { capability: { supportsOpticalRendering: false } });
  assert.equal(capability.configuration.rendering.forceFallback, true);
  assert.ok(capability.metadata.adaptations.includes("unsupported-optics-fallback"));
  assert.deepEqual(input, before);
});

test("invalid and unsupported versions retain safe values and expose fallback metadata", () => {
  const resolved = resolveAppearance([
    { source: "global", value: { version: 2, surface: { opacity: 1.5 } } },
    { source: "account", value: { version: 8, surface: { opacity: 0.1 } } },
  ]);
  assert.equal(resolved.configuration.surface.opacity, SAFE_SYSTEM_APPEARANCE.surface.opacity);
  assert.equal(resolved.metadata.fallbackApplied, true);
  assert.deepEqual(resolved.metadata.unsupportedVersions, [8]);
  assert.ok(resolved.metadata.issues.length > 0);
});

test("public resolver only accepts a published public snapshot, not private account data", () => {
  const privateAccount = { version: 2, surface: { opacity: 0.12 } };
  const publicResult = resolvePublishedAppearance({ version: 2, presetId: "ocean-glass", surface: { opacity: 0.45 }, accountPreferences: privateAccount }, { capability: { supportsOpticalRendering: true } });
  assert.equal(publicResult.configuration.surface.opacity, 0.45);
  assert.ok(publicResult.metadata.issues.some((issue) => issue.field === "accountPreferences"));
  assert.equal(resolvePublishedAppearance(null).configuration.rendering.forceFallback, true);
  assert.equal(OCEAN_GLASS_REFERENCE_V2.surface.opacity, 0.45);
});
