import assert from "node:assert/strict";
import test from "node:test";
import { resolveAppearance } from "../src/lib/product/appearance-resolver.ts";

const version2 = {
  version: 2,
  surface: { opacity: 0.45, blurPx: 28 },
  optics: { refractionStrength: 0.9, dispersion: 0.8, specular: 1.4, sheen: 1.2, glow: 0.8 },
  motion: { enabled: true },
  rendering: { supportsOpticalRendering: true },
};

test("efficient profile caps v2 blur and optical cost without coupling opacity to refraction", () => {
  const resolved = resolveAppearance([{ source: "account", value: version2 }], { capability: { supportsOpticalRendering: true }, performanceProfile: "efficient" });
  assert.equal(resolved.configuration.surface.opacity, 0.45);
  assert.equal(resolved.configuration.surface.blurPx, 8);
  assert.equal(resolved.configuration.optics.refractionStrength, 0.35);
  assert.equal(resolved.configuration.optics.dispersion, 0);
  assert.equal(resolved.configuration.motion.enabled, false);
  assert.ok(resolved.metadata.adaptations.includes("performance-profile-efficient"));
});

test("essential profile selects a non-optical fallback while retaining surface opacity", () => {
  const resolved = resolveAppearance([{ source: "account", value: version2 }], { capability: { supportsOpticalRendering: true }, performanceProfile: "essential" });
  assert.equal(resolved.configuration.surface.opacity, 0.45);
  assert.equal(resolved.configuration.surface.blurPx, 0);
  assert.equal(resolved.configuration.optics.refractionStrength, 0);
  assert.equal(resolved.configuration.rendering.forceFallback, true);
  assert.equal(resolved.configuration.rendering.supportsOpticalRendering, false);
});

test("accessibility reductions remain stronger than selected performance profile", () => {
  const resolved = resolveAppearance([{ source: "account", value: version2 }], { accessibility: { reducedTransparency: true, reducedMotion: true }, capability: { supportsOpticalRendering: true }, performanceProfile: "ultra" });
  assert.equal(resolved.configuration.surface.opacity, 1);
  assert.equal(resolved.configuration.surface.blurPx, 0);
  assert.equal(resolved.configuration.optics.refractionStrength, 0);
  assert.equal(resolved.configuration.motion.reducedMotion, true);
});
