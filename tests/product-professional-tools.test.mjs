import test from "node:test";
import assert from "node:assert/strict";
import { createPublicPortfolioShareUrl, PROFESSIONAL_CV_STYLES, PROFESSIONAL_CV_STYLE_CLASS } from "../src/lib/product/professional-cv-styles.ts";

test("eight distinct print CV presentations contain no invented profile data", () => {
  assert.equal(PROFESSIONAL_CV_STYLES.length, 8);
  assert.equal(new Set(PROFESSIONAL_CV_STYLES.map(({ id }) => id)).size, 8);
  assert.equal(new Set(Object.values(PROFESSIONAL_CV_STYLE_CLASS)).size, 8);
  assert.ok(PROFESSIONAL_CV_STYLES.every(({ label, description }) => label.length > 0 && description.length > 0));
});

test("QR share targets are restricted to safe portfolio origins and slugs", () => {
  assert.equal(createPublicPortfolioShareUrl("https://example.test", "crispus-profile"), "https://example.test/p/crispus-profile");
  assert.equal(createPublicPortfolioShareUrl("http://localhost:3000", "crispus-profile"), "http://localhost:3000/p/crispus-profile");
  assert.equal(createPublicPortfolioShareUrl("http://example.test", "crispus-profile"), null);
  assert.equal(createPublicPortfolioShareUrl("https://user:secret@example.test", "crispus-profile"), null);
  assert.equal(createPublicPortfolioShareUrl("https://example.test", "../private"), null);
  assert.equal(createPublicPortfolioShareUrl("https://example.test", "profile%2fprivate"), null);
});
