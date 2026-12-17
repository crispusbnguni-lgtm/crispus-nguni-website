import test from "node:test";
import assert from "node:assert/strict";
import { PORTFOLIO_TEMPLATES, PORTFOLIO_TEMPLATE_SECTION_ORDER } from "../src/lib/product/portfolio-templates.ts";
import { projectPortfolioForTemplate } from "../src/lib/product/portfolio-template-projection.ts";
import { resolvePublicPortfolioTemplate } from "../src/lib/portfolio-public.ts";

test("every selectable template has an explicit section order", () => {
  const selectable = PORTFOLIO_TEMPLATES.filter(({ id }) => id !== "professional");
  assert.deepEqual(Object.keys(PORTFOLIO_TEMPLATE_SECTION_ORDER).sort(), selectable.map(({ id }) => id).sort());
  assert.ok(selectable.every(({ id }) => PORTFOLIO_TEMPLATE_SECTION_ORDER[id].includes("identity")));
});

test("public portfolio dispatch accepts each registered, allowlisted composition", () => {
  for (const { id } of PORTFOLIO_TEMPLATES) assert.equal(resolvePublicPortfolioTemplate(id), id);
  assert.equal(resolvePublicPortfolioTemplate("unknown-template"), null);
  assert.equal(resolvePublicPortfolioTemplate(null), null);
});

test("media galleries and chronological timelines use only existing public-safe portfolio sections", () => {
  assert.ok(PORTFOLIO_TEMPLATE_SECTION_ORDER["cinematic-showcase"].includes("media"));
  assert.ok(PORTFOLIO_TEMPLATE_SECTION_ORDER["creative-studio"].includes("media"));
  assert.ok(PORTFOLIO_TEMPLATE_SECTION_ORDER["editorial-biography"].includes("timeline"));
  assert.ok(PORTFOLIO_TEMPLATE_SECTION_ORDER["legacy-timeline"].includes("timeline"));
  assert.ok(PORTFOLIO_TEMPLATE_SECTION_ORDER["legacy-timeline"].includes("testimonials"));
  assert.ok(PORTFOLIO_TEMPLATE_SECTION_ORDER["editorial-biography"].includes("insights"));
});

test("public template projection drops private and unrecognized fields", () => {
  const source = {
    slug: "sample", name: "Sample", title: "Designer", bio: null, profileImage: null,
    location: null, phone: null, website: null, linkedin: null, instagram: null,
    facebook: null, youtube: null, tiktok: null, whatsapp: null,
    services: [{ id: "s1", title: "Service", description: null, icon: null, price: null, link: null, privateNote: "x" }],
    experiences: [], education: [], skills: [{ id: "k1", name: "Design", category: null, level: null, description: null, sortOrder: 0, privateNote: "x" }],
    projects: [], testimonials: [], insights: [],
    showHero: true, showAbout: true, showServices: true, showExperience: true,
    showEducation: true, showSkills: true, showProjects: true, showTestimonials: true,
    showInsights: true, showContact: true, privateAccountId: "secret",
  };
  const projected = projectPortfolioForTemplate(source);
  assert.equal("privateAccountId" in projected, false);
  assert.equal("privateNote" in projected.services[0], false);
  assert.equal("privateNote" in projected.skills[0], false);
});

test("all fourteen template orders retain the shared supported public content contract", () => {
  const shared = ["identity", "story", "education", "career", "skills", "projects", "services", "testimonials", "insights", "media", "timeline", "contact"];
  assert.equal(PORTFOLIO_TEMPLATES.length, 14);
  for (const { id } of PORTFOLIO_TEMPLATES) {
    const order = id === "professional" ? PORTFOLIO_TEMPLATES[0].sections : PORTFOLIO_TEMPLATE_SECTION_ORDER[id];
    assert.deepEqual([...order].sort(), [...shared].sort(), `${id} must preserve the shared data contract`);
  }
  assert.equal(new Set(PORTFOLIO_TEMPLATES.map(({ layout }) => layout)).size, 14);
});
