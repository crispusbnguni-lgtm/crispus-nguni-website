import test from "node:test";
import assert from "node:assert/strict";
import { portfolioForEditor, profileWriteMode, readSectionVisibility } from "../src/lib/portfolio-profile-draft.ts";
import { isPortfolioEntryKind } from "../src/lib/portfolio-entry-contract.ts";
import { defaultStudioPreferences, parseStudioPreferences } from "../src/lib/portfolio-studio-preferences.ts";
import { assessPortfolio } from "../src/lib/portfolio-assessment.ts";

test("published profile saves require an explicit publication action", () => {
  assert.equal(profileWriteMode(true, undefined), "draft");
  assert.equal(profileWriteMode(true, true), "publish");
  assert.equal(profileWriteMode(true, false), "unpublish");
  assert.equal(profileWriteMode(false, undefined), "save");
});

test("draft overlay cannot replace ownership or publication state", () => {
  const result = portfolioForEditor({ id: "owner", published: true, name: "Live", profileDraft: {
    name: "Draft", id: "other", published: false, userId: "other", showEducation: false,
  } });
  assert.equal(result.name, "Draft");
  assert.equal(result.id, "owner");
  assert.equal(result.published, true);
  assert.equal(result.hasProfileDraft, true);
  assert.equal("profileDraft" in result, false);
});

test("visibility and content kinds reject invalid values", () => {
  assert.deepEqual(readSectionVisibility({ showEducation: false }), { showEducation: false });
  assert.equal(readSectionVisibility({ showEducation: "false" }), null);
  assert.equal(isPortfolioEntryKind("CERTIFICATION"), true);
  assert.equal(isPortfolioEntryKind("UNRECOGNIZED"), false);
});

test("studio preferences default to private and validate all fields", () => {
  const defaults = defaultStudioPreferences();
  assert.equal(Object.values(defaults.cardSelection).some(Boolean), false);
  assert.deepEqual(parseStudioPreferences(defaults), defaults);
  assert.equal(parseStudioPreferences({ ...defaults, cvStyle: "unknown" }), null);
  assert.equal(parseStudioPreferences({ ...defaults, cvSelection: { phone: true } }), null);
});

test("assessment reports present fields without inventing content", () => {
  const result = assessPortfolio({ name: "A", title: "B", bio: null, profileImage: null, education: 1, experience: 0, skills: 0, projects: 0 });
  assert.equal(result.completed, 2);
  assert.equal(result.total, 7);
});
