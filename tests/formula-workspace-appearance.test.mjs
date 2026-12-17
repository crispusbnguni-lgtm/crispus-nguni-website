import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../src/components/workspace/FormulaWorkspace.tsx", import.meta.url), "utf8");

test("calculator surfaces inherit the active shared Display Studio radius", () => {
  const surfaces = source.match(/<LiquidLensSurface\b[^>]*>/g) ?? [];
  assert.equal(surfaces.length, 3, "input, formula and session-history surfaces remain present");
  assert.ok(surfaces.every((surface) => !/\bradius\s*=/.test(surface)), "no fixed radius overrides the shared appearance scope");
});
