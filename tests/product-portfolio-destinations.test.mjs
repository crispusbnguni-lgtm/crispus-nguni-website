import test from "node:test";
import assert from "node:assert/strict";
import { getPortfolioDestinations } from "../src/lib/product/portfolio-destinations.ts";
import { PORTFOLIO_TEMPLATES } from "../src/lib/product/portfolio-templates.ts";

const allSections = ["identity", "story", "education", "career", "skills", "projects", "services", "insights", "testimonials", "timeline", "media", "contact"];

test("all fourteen portfolio identities expose focused, template-ordered destinations", () => {
  const orders = new Set();
  for (const template of PORTFOLIO_TEMPLATES) {
    const destinations = getPortfolioDestinations(template.id, allSections);
    assert.equal(destinations[0].id, "home");
    assert.equal(new Set(destinations.map(({ id }) => id)).size, destinations.length);
    orders.add(destinations.map(({ id }) => id).join(","));
  }
  assert.equal(PORTFOLIO_TEMPLATES.length, 14);
  assert.ok(orders.size >= 8, "template content navigation should reflect distinct content priorities");
});

test("empty content destinations are hidden while populated Home remains available", () => {
  const destinations = getPortfolioDestinations("professional", ["identity", "projects"]);
  assert.deepEqual(destinations.map(({ id }) => id), ["home", "work"]);
  assert.deepEqual(destinations[1].sections, ["projects"]);
});

test("career, education, and chronology remain independent destinations", () => {
  const destinations = getPortfolioDestinations("professional", ["career", "education", "timeline"]);
  assert.deepEqual(destinations.map(({ id }) => id), ["career", "education", "timeline"]);
  assert.deepEqual(destinations.map(({ sections }) => sections), [["career"], ["education"], ["timeline"]]);
});

test("Home is hidden when the hero destination has no visible content", () => {
  const destinations = getPortfolioDestinations("professional", ["projects"]);
  assert.deepEqual(destinations.map(({ id }) => id), ["work"]);
});
