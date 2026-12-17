import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const editor = await readFile(new URL("../src/app/dashboard/portfolio/PortfolioEditor.tsx", import.meta.url), "utf8");

test("portfolio content managers mount only after their section is opened", () => {
  assert.match(editor, /function DeferredPortfolioSection[\s\S]*\{hasOpened && <div className="pt-4">\{children\}<\/div>\}/);
  for (const manager of ["ServicesManager", "ExperienceManager", "SkillsManager", "ProjectsManager", "TestimonialsManager", "InsightsManager", "PostsManager", "ConsultationTypesManager", "AvailabilityManager"]) {
    assert.match(editor, new RegExp(`<DeferredPortfolioSection[\\s\\S]{0,300}<${manager}\\b`), `${manager} should be deferred inside its disclosure section`);
  }
  assert.match(editor, /description="Roles and career history" defaultOpen/);
});
