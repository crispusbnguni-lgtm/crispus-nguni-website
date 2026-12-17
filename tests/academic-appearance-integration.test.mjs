import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../src/components/appearance/AcademicAppearanceProvider.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../src/components/appearance/AcademicAppearanceProvider.module.css", import.meta.url), "utf8");
const trackerPage = await readFile(new URL("../src/app/dashboard/workspace/academics/grades/page.tsx", import.meta.url), "utf8");
const tracker = await readFile(new URL("../src/components/workspace/AcademicGradesTracker.tsx", import.meta.url), "utf8");

test("academic provider reuses the dashboard appearance context without a parallel store", () => {
  assert.match(component, /PersonalAppearanceProvider accountId=\{accountId\} scope="dashboard"/);
  assert.doesNotMatch(component, /localStorage|fetch\(|\/api\//);
});

test("summary surfaces consume the resolved shared appearance and configured spacing", () => {
  assert.match(component, /appearance=\{appearance\.resolvedAppearance\}/);
  assert.match(component, /resolvedAppearance\.geometry\.spacingPx/);
  assert.match(component, /CrispusGlassSurface/);
});

test("dense academic surfaces use an opaque theme token and keep content readable", () => {
  assert.match(component, /data-appearance-contrast="opaque"/);
  assert.match(styles, /background:\s*var\(--academic-solid-bg,\s*var\(--surface-solid/);
  assert.match(styles, /color:\s*var\(--academic-solid-ink,\s*var\(--text/);
  assert.match(styles, /academic-content-spacing/);
});

test("authenticated Grades route derives appearance scope from requireUser", () => {
  assert.match(trackerPage, /requireUser\(\)/);
  assert.match(trackerPage, /AcademicAppearanceProvider accountId=\{user\.id\}/);
  assert.doesNotMatch(trackerPage, /accountId=\{[^}]*searchParams/);
});

test("tracker metrics use shared glass and dense panels use the opaque surface", () => {
  assert.match(tracker, /function Metric[\s\S]*?<AcademicAppearanceSurface/);
  assert.match(tracker, /<AcademicAppearanceSolidSurface/);
  assert.doesNotMatch(tracker, /LiquidLensSurface/);
});
