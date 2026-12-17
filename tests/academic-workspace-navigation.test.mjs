import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("academic navigation exposes all intelligence, management and planning routes in groups", async () => {
  const source = await read("../src/components/workspace/AcademicSectionNav.tsx");
  for (const route of [
    "/dashboard/workspace/academics",
    "/dashboard/workspace/academics/grades",
    "/dashboard/workspace/academics/targets",
    "/dashboard/workspace/academics/recovery",
    "/dashboard/workspace/academics/courses",
    "/dashboard/workspace/academics/assignments",
    "/dashboard/workspace/academics/exams",
    "/dashboard/workspace/academics/timetable",
    "/dashboard/workspace/academics/study",
  ]) assert.ok(source.includes(route), `Missing academic destination: ${route}`);

  for (const group of ["Academic Intelligence", "Academic Management", "Planning & productivity"])
    assert.ok(source.includes(group), `Missing navigation group: ${group}`);
  assert.match(source, /<details className="group lg:hidden">/);
  assert.match(source, /hidden w-full gap-2 lg:grid/);
  assert.doesNotMatch(source, /radius=\{|overflow-x-auto/);
});

test("planner uses shared grouped navigation instead of a duplicate horizontal strip", async () => {
  const source = await read("../src/components/workspace/AcademicPlanner.tsx");
  assert.match(source, /<AcademicSectionNav\s+active=\{section\}\s*\/>/);
  assert.doesNotMatch(source, /const academicLinks\s*=/);
  assert.doesNotMatch(source, /aria-label="Academic sections"/);
});

test("workspace navigation wraps links and does not require horizontal scrolling", async () => {
  const source = await read("../src/components/workspace/WorkspaceSectionNav.tsx");
  assert.match(source, /hidden flex-wrap items-center gap-1\.5 xl:flex/);
  assert.doesNotMatch(source, /overflow-x-auto/);
  assert.match(source, /aria-label="Personal workspace"/);
  assert.match(source, /<details className="group xl:hidden">/);
  assert.match(source, /grid grid-cols-2 gap-1\.5 border-t/);
  assert.doesNotMatch(source, /radius=\{/);
});

test("academic request errors retain HTTP status and endpoint context without server internals", async () => {
  const planner = await read("../src/components/workspace/AcademicPlanner.tsx");
  const provider = await read("../src/components/workspace/AcademicSessionProvider.tsx");
  assert.match(planner, /HTTP \$\{response\.status\} · \$\{route\}/);
  assert.match(provider, /HTTP \$\{response\.status\} · \$\{path\}/);
  assert.match(provider, /Could not reach \$\{path\}/);
  assert.doesNotMatch(planner + provider, /console\.(?:error|warn)\(.*json/i);
});
