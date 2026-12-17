import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const layout = await readFile(new URL("../src/app/dashboard/workspace/layout.tsx", import.meta.url), "utf8");

test("workspace layout keeps authenticated dashboard appearance scope without the persistent control panel", () => {
  assert.match(layout, /import \{ PersonalAppearanceProvider \} from "@\/components\/appearance\/PersonalAppearanceProvider"/);
  assert.match(layout, /import \{ requireUser \} from "@\/lib\/authorization"/);
  assert.match(layout, /const user = await requireUser\(\)/);
  assert.match(layout, /<PersonalAppearanceProvider accountId=\{user\.id\} scope="dashboard">/);
  assert.match(layout, /\{children\}/);
  assert.doesNotMatch(layout, /PersonalAppearanceControlPanel|Dashboard appearance|Inherited defaults|local preview/);
});
