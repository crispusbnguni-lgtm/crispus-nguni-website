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
