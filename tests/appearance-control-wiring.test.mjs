import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const provider = await readFile(new URL("../src/components/appearance/PersonalAppearanceProvider.tsx", import.meta.url), "utf8");
const accountAppearance = await readFile(new URL("../src/lib/product/account-appearance.ts", import.meta.url), "utf8");

test("palette mode and v2 glass configuration remain independent", () => {
  assert.match(provider, /appearanceV2, presetId: preset\.id, scope/);
  assert.match(provider, /data-appearance-color-mode=\{colorMode\}/);
  assert.match(provider, /colorScheme: colorMode/);
  assert.match(provider, /presetId: nextMode === "light" \? "pearl-light" : "midnight-obsidian"/);
});

test("density control writes unified spacing and the preview consumes resolved spacing", () => {
  assert.match(provider, /geometry", "spacingPx"/);
  assert.match(provider, /data-appearance-density=\{density\}/);
  assert.match(provider, /padding: `\$\{appearance!\.resolvedAppearance\.geometry\.spacingPx\}px`/);
});

test("selected performance profile constrains resolved v2 effects and browser refraction is disclosed", () => {
  assert.match(provider, /performanceProfile: profile/);
  assert.match(provider, /Safari and Firefox retain frost, tint and edge lighting, but do not bend the live page/);
});

test("unavailable account-local storage is surfaced instead of silently treated as an empty preference", () => {
  assert.match(provider, /readAccountAppearanceResult\(window\.localStorage, accountId\)/);
  assert.match(provider, /result\.storageAvailable \? "" : "Browser storage is unavailable/);
  assert.match(accountAppearance, /storageAvailable: false/);
});
