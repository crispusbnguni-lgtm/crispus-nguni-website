import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  APPEARANCE_PRESETS,
  PERFORMANCE_PROFILES,
  appearanceStorageKey,
  readLocalAppearance,
  resolveAppearanceEffects,
  writeLocalAppearance,
} from "../src/lib/product/appearance.ts";
import {
  PORTFOLIO_TEMPLATES,
  PORTFOLIO_SECTION_LABELS,
  canSaveThroughLegacyPortfolioEndpoint,
  projectPublicPortfolio,
  resolvePortfolioTemplate,
} from "../src/lib/product/portfolio-templates.ts";
import {
  CANDIDATE_MODEL_ADMISSIONS,
  CANDIDATE_PLANS,
  COMMERCIAL_ACTIVATION_STATE,
  NOTIFICATION_DELIVERY_STATES,
  isVerifiedDelivered,
  resolveTemporalPeriod,
} from "../src/lib/product/context-and-contracts.ts";
import { DASHBOARD_NAVIGATION, isDashboardNavigationItemActive } from "../src/lib/product/navigation-registry.ts";

test("dashboard navigation registry preserves destinations and marks one active route", () => {
  assert.deepEqual(DASHBOARD_NAVIGATION.map(({ href }) => href), ["/dashboard", "/dashboard/workspace", "/dashboard/portfolio", "/dashboard/leads", "/dashboard/consultations"]);
  const pathname = "/dashboard/workspace/calendar";
  assert.deepEqual(DASHBOARD_NAVIGATION.filter(({ href }) => isDashboardNavigationItemActive(href, pathname)).map(({ href }) => href), ["/dashboard/workspace"]);
  assert.equal(isDashboardNavigationItemActive("/dashboard", "/dashboard/workspace"), false);
  assert.equal(isDashboardNavigationItemActive("/dashboard/leads", null), false);
});

test("appearance catalog preserves four legacy identifiers and exact Ocean Glass settings", () => {
  assert.deepEqual(APPEARANCE_PRESETS.slice(0, 4).map(({ id }) => id), ["crispus", "crystal", "emerald", "light"]);
  assert.equal(APPEARANCE_PRESETS.length, 10);
  const ocean = APPEARANCE_PRESETS.find(({ id }) => id === "ocean-glass");
  assert.deepEqual(ocean.colors, { primary: "#102b43", secondary: "#31566e", accent: "#85cde6", background: "#071b2b", foreground: "#f4fbff" });
  assert.equal(ocean.glassOpacity, 0.45);
  assert.equal(ocean.radius, 26);
});

test("performance profiles apply accessibility overrides", () => {
  assert.deepEqual(Object.keys(PERFORMANCE_PROFILES), ["ultra", "balanced", "efficient", "essential"]);
  assert.equal(resolveAppearanceEffects("ultra", { reducedMotion: true }).decorativeMotion, false);
  assert.equal(resolveAppearanceEffects("ultra", { reducedMotion: true }).transitionMs, 0);
  assert.equal(resolveAppearanceEffects("ultra", { reducedTransparency: true }).blurPx, 0);
  assert.equal(resolveAppearanceEffects("balanced").blurPx, 18);
});

test("local appearance records are versioned and isolated by account scope", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const record = writeLocalAppearance(storage, "account-a", { presetId: "ocean-glass", colorMode: "dark", performanceProfile: "efficient" }, new Date("2026-12-04T08:00:00.000Z"));
  assert.equal(record.version, 1);
  assert.equal(readLocalAppearance(storage, "account-a").presetId, "ocean-glass");
  assert.equal(readLocalAppearance(storage, "account-b"), null);
  assert.notEqual(appearanceStorageKey("account-a"), appearanceStorageKey("account-b"));
  values.set(appearanceStorageKey("account-a"), JSON.stringify({ ...record, presetId: "unknown" }));
  assert.equal(readLocalAppearance(storage, "account-a"), null);
  assert.throws(() => appearanceStorageKey(" "));
});

test("fourteen distinct portfolio layouts resolve safely and retain separate section semantics", () => {
  assert.equal(PORTFOLIO_TEMPLATES.length, 14);
  assert.equal(new Set(PORTFOLIO_TEMPLATES.map(({ id }) => id)).size, 14);
  assert.equal(new Set(PORTFOLIO_TEMPLATES.map(({ layout }) => layout)).size, 14);
  assert.equal(resolvePortfolioTemplate("professional").isFallback, false);
  const unknown = resolvePortfolioTemplate("future-template");
  assert.equal(unknown.template.id, "professional");
  assert.equal(unknown.requestedId, "future-template");
  assert.equal(unknown.isFallback, true);
  assert.equal(canSaveThroughLegacyPortfolioEndpoint(false), true);
  assert.equal(canSaveThroughLegacyPortfolioEndpoint(true), false);
  assert.equal(PORTFOLIO_SECTION_LABELS.insights, "Insights");
  assert.equal(PORTFOLIO_SECTION_LABELS.testimonials, "Testimonials");
  assert.equal(PORTFOLIO_SECTION_LABELS.publications, "Publications");
  assert.equal(PORTFOLIO_SECTION_LABELS.recommendations, "Recommendations");
});

test("gallery previews every registered template through the shared public document", () => {
  const gallery = readFileSync(new URL("../src/components/portfolio/templates/TemplateGallery.tsx", import.meta.url), "utf8");
  const document = readFileSync(new URL("../src/components/portfolio/templates/ProductPortfolioDocument.tsx", import.meta.url), "utf8");
  assert.match(gallery, /PORTFOLIO_TEMPLATES\.map/);
  assert.match(gallery, /templateId=\{preview\.id\}/);
  assert.match(gallery, /previewMode/);
  assert.match(document, /resolvePortfolioTemplate\(templateId\)/);
  assert.match(document, /PORTFOLIO_TEMPLATE_SECTION_ORDER/);
  assert.match(document, /projectPortfolioForTemplate\(input\)/);
  assert.equal(PORTFOLIO_TEMPLATES.length, 14);
});

test("public projection emits an explicit allowlist and omits private source fields", () => {
  const result = projectPublicPortfolio({ name: "A", title: "B", phone: "public phone", privateNotes: "secret", vault: { token: "never" }, skills: [{ name: "Design", private: true }], projects: [{ title: "One", private: true }] });
  assert.deepEqual(Object.keys(result).sort(), ["bio", "location", "name", "phone", "profileImage", "projects", "skills", "title", "website", "linkedin"].sort());
  assert.equal("privateNotes" in result, false);
  assert.equal("vault" in result, false);
  assert.equal("private" in result.skills[0], false);
});

test("temporal defaults cover exact approved boundaries", () => {
  assert.equal(resolveTemporalPeriod(4), "early-morning");
  assert.equal(resolveTemporalPeriod(5), "early-morning");
  assert.equal(resolveTemporalPeriod(6), "morning");
  assert.equal(resolveTemporalPeriod(11), "morning");
  assert.equal(resolveTemporalPeriod(12), "afternoon");
  assert.equal(resolveTemporalPeriod(16), "afternoon");
  assert.equal(resolveTemporalPeriod(17), "evening");
  assert.equal(resolveTemporalPeriod(20), "evening");
  assert.equal(resolveTemporalPeriod(21), "night");
  assert.equal(resolveTemporalPeriod(3), "night");
  assert.throws(() => resolveTemporalPeriod(24), RangeError);
});

test("candidate models, candidate prices and delivery contracts stay inactive", () => {
  assert.equal(CANDIDATE_MODEL_ADMISSIONS.length, 5);
  assert.ok(CANDIDATE_MODEL_ADMISSIONS.every((model) => model.status === "candidate" && !model.executable));
  assert.deepEqual(CANDIDATE_PLANS.map(({ candidatePriceKes }) => candidatePriceKes), [0, 299, 699, 1499]);
  assert.equal(COMMERCIAL_ACTIVATION_STATE, "inactive");
  assert.deepEqual(NOTIFICATION_DELIVERY_STATES, ["queued", "attempted", "provider-accepted", "delivered", "failed", "retrying", "cancelled", "unknown"]);
  assert.equal(isVerifiedDelivered({ state: "delivered" }), false);
  assert.equal(isVerifiedDelivered({ state: "delivered", providerReference: "receipt", observedAt: "2026-12-04T08:00:00Z" }), true);
});
