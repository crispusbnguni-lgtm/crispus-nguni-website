import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const tracker = await readFile(new URL("../src/components/workspace/AcademicGradesTracker.tsx", import.meta.url), "utf8");
const navigation = await readFile(new URL("../src/components/workspace/AcademicSectionNav.tsx", import.meta.url), "utf8");
const goalManagement = await readFile(new URL("../src/components/workspace/AcademicGoalManagement.tsx", import.meta.url), "utf8");
const sessionProvider = await readFile(new URL("../src/components/workspace/AcademicSessionProvider.tsx", import.meta.url), "utf8");
const targetsPage = await readFile(new URL("../src/app/dashboard/workspace/academics/targets/page.tsx", import.meta.url), "utf8");

test("Academic Targets have a dedicated route and retain the in-page destination", () => {
  assert.match(navigation, /label: "Academic Targets"[\s\S]*href: "\/dashboard\/workspace\/academics\/targets"/);
  assert.match(targetsPage, /AcademicTargets/);
  assert.match(tracker, /window\.location\.hash === "#targets"/);
  assert.match(tracker, /id=\{showTargets \? "targets" : undefined\}/);
  assert.match(goalManagement, /Personal goal revision added to this page session only; it is not saved/);
  assert.match(goalManagement, /Archive/);
  assert.match(goalManagement, /Goal history/);
  assert.match(goalManagement, /Second Class Upper/);
  assert.match(goalManagement, /validateTrackerGoal/);
  assert.match(sessionProvider, /assessments: TrackerAssessment\[\]/);
  assert.match(sessionProvider, /goals: TrackerGoal\[\]/);
  assert.match(sessionProvider, /loadWorkspace/);
  assert.doesNotMatch(tracker, /localStorage\.(?:setItem|removeItem)/);
  assert.doesNotMatch(goalManagement, /localStorage\.(?:setItem|removeItem)/);
});
