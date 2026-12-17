import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/academic-planner-load-plan") {
      return {
        url: new URL("../src/lib/academic-planner-load-plan.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { academicPlannerRequestPaths } = await import("../src/lib/academic-planner-load-plan.ts");

test("academic planner loads only data required by the active section", () => {
  assert.deepEqual(academicPlannerRequestPaths("courses"), ["years", "terms", "courses"]);
  assert.deepEqual(academicPlannerRequestPaths("assignments"), ["years", "terms", "courses", "assignments", "tasks", "projects"]);
  assert.deepEqual(academicPlannerRequestPaths("exams"), ["years", "terms", "courses", "exams", "tasks", "projects"]);
  assert.deepEqual(academicPlannerRequestPaths("study"), ["years", "terms", "courses", "study", "tasks", "projects"]);
  assert.deepEqual(academicPlannerRequestPaths("timetable"), ["overview", "courses", "timetable", "calendar"]);
  assert.deepEqual(academicPlannerRequestPaths("overview"), ["overview", "preferences", "years", "terms", "courses", "assignments", "exams", "study", "timetable", "calendar"]);
});
