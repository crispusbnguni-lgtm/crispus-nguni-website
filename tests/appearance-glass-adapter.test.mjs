import assert from "node:assert/strict";
import test from "node:test";
import { OCEAN_GLASS_REFERENCE_V2 } from "../src/lib/product/appearance-contract.ts";
import { mapAppearanceToLiquidGlass } from "../src/lib/product/appearance-glass-adapter.ts";
import { resolveAppearance } from "../src/lib/product/appearance-resolver.ts";

test("legacy adapter preserves current account appearance optics and radius semantics", () => {
  const resolved = resolveAppearance([{
    source: "context",
    value: { version: 2, compatibility: { mode: "legacy", legacy: { glassLevel: 0.45, frostLevel: 0.3, transparency: 0.72, reflectionLevel: 0.65, depth: 0.65, radiusPx: 24 } }, geometry: { radiusPx: 24 }, rendering: { supportsOpticalRendering: true, forceFallback: false } },
  }], { capability: { supportsOpticalRendering: true } }).configuration;
  const mapped = mapAppearanceToLiquidGlass(resolved);
  assert.equal(mapped.mode, "legacy-compatibility");
  assert.equal(mapped.radiusPx, 24);
  assert.equal(mapped.optics.strength, 0.07 + 0.45 * 0.15);
  assert.equal(mapped.optics.frost, 1.5);
  assert.equal(mapped.style.background, undefined);
});

test("Ocean Glass reference maps opacity to surface CSS and leaves refraction unspecified", () => {
  const resolved = resolveAppearance([{ source: "preview", value: OCEAN_GLASS_REFERENCE_V2 }], { capability: { supportsOpticalRendering: true } }).configuration;
  const mapped = mapAppearanceToLiquidGlass(resolved);
  assert.equal(mapped.fallback, false);
  assert.equal(mapped.mode, "version2-reference");
  assert.equal(mapped.radiusPx, 26);
  assert.match(mapped.style.background, /45%/);
  assert.equal(mapped.optics.strength, undefined);
});

test("fallback is a plain surface with no vendor optical props", () => {
  const resolved = resolveAppearance([{ source: "preview", value: OCEAN_GLASS_REFERENCE_V2 }], { accessibility: { reducedTransparency: true }, capability: { supportsOpticalRendering: true } }).configuration;
  const mapped = mapAppearanceToLiquidGlass(resolved);
  assert.equal(mapped.fallback, true);
  assert.equal(mapped.optics, undefined);
  assert.equal(mapped.radiusPx, 26);
  assert.match(mapped.style.background, /100%/);
});
