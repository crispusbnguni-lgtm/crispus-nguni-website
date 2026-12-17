import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const recoveryRoute = await readFile(new URL("../src/app/dashboard/workspace/academics/recovery/page.tsx", import.meta.url), "utf8");
const recovery = await readFile(new URL("../src/components/workspace/AcademicRecoveryCentre.tsx", import.meta.url), "utf8");
const targetsRoute = await readFile(new URL("../src/app/dashboard/workspace/academics/targets/page.tsx", import.meta.url), "utf8");
const layout = await readFile(new URL("../src/app/dashboard/workspace/academics/layout.tsx", import.meta.url), "utf8");
const tracker = await readFile(new URL("../src/components/workspace/AcademicGradesTracker.tsx", import.meta.url), "utf8");

test("Recovery Centre is a real academic route sharing the workspace session provider", () => {
  assert.match(recoveryRoute, /AcademicRecoveryCentre/);
  assert.match(targetsRoute, /AcademicTargets/);
  assert.match(layout, /AcademicSessionProvider/);
  assert.match(tracker, /useAcademicSession/);
});

test("Recovery Centre uses the approved projection engine and never mutates session result rows", () => {
  assert.match(recovery, /simulateRecovery\(/);
  assert.match(recovery, /treatment: "REPLACE_FOR_PROJECTION"/);
  assert.match(recovery, /Persisted: no/);
  assert.match(recovery, /Missing is not treated as a zero mark/);
  assert.match(recovery, /Supplementary \(policy required\)/);
  assert.doesNotMatch(recovery, /localStorage\.(?:setItem|removeItem)/);
  assert.doesNotMatch(recovery, /setAssessments\(/);
});
