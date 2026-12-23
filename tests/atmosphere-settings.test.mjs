import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ATMOSPHERE, sanitizeAtmosphere } from "../src/lib/product/atmosphere.ts";
import { sanitizeAccountAppearance, writeAccountAppearance, readAccountAppearance } from "../src/lib/product/account-appearance.ts";

test("atmosphere accepts supported scenes and bounds intensity", () => {
  assert.deepEqual(sanitizeAtmosphere({ scene: "ocean", intensity: 9 }), { scene: "ocean", intensity: 1 });
  assert.deepEqual(sanitizeAtmosphere({ scene: "none", intensity: -1 }), { scene: "none", intensity: 0 });
  assert.deepEqual(sanitizeAtmosphere({ scene: "unknown", intensity: NaN }), DEFAULT_ATMOSPHERE);
  assert.deepEqual(sanitizeAtmosphere(null), DEFAULT_ATMOSPHERE);
});

test("dashboard atmosphere survives account-local save and reload", () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const defaults = sanitizeAccountAppearance(null);
  const initial = { ...defaults, dashboard: { ...defaults.dashboard, mode: "override", atmosphere: { scene: "studio", intensity: 0.3 } } };
  writeAccountAppearance(storage, "account-a", initial);
  assert.deepEqual(readAccountAppearance(storage, "account-a").dashboard.atmosphere, { scene: "studio", intensity: 0.3 });
  assert.equal(readAccountAppearance(storage, "account-b").dashboard.mode, "inherit");
});

test("disabled and zero-intensity atmospheres leave no vignette", () => {
  const css = readFileSync(new URL("../src/components/appearance/DashboardAtmosphere.module.css", import.meta.url), "utf8");
  assert.match(css, /\[data-scene="none"\] \.vignette\s*\{\s*display:\s*none/);
  assert.match(css, /\.vignette\s*\{\s*opacity:\s*var\(--atmosphere-intensity/);
  assert.match(css, /\.lights\s*\{[^}]*opacity:\s*var\(--atmosphere-intensity/);
});

test("scene preview shares the dashboard atmosphere styles and accessibility settings", () => {
  const panel = readFileSync(new URL("../src/components/appearance/PersonalAppearanceProvider.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/components/appearance/DashboardAtmosphere.module.css", import.meta.url), "utf8");
  assert.ok(panel.includes("atmosphereStyles.preview"));
  assert.ok(panel.includes("data-scene={appearance?.reduceTransparency || appearance?.highContrast"));
  assert.ok(panel.includes("atmosphereStyles.lights"));
  assert.ok(css.includes(".preview .atmosphere { position: absolute"));
});
