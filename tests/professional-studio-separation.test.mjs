import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("owner configuration tools render only in the authenticated Professional Studio", async () => {
  const [professional, renderer, document, studio] = await Promise.all([
    read("../src/components/portfolio/templates/ProfessionalTemplate.tsx"),
    read("../src/components/portfolio/templates/ProductPortfolioRenderer.tsx"),
    read("../src/components/portfolio/templates/ProductPortfolioDocument.tsx"),
    read("../src/app/dashboard/portfolio/professional-tools/page.tsx"),
  ]);
  assert.doesNotMatch(professional, /ProfessionalTools/);
  assert.doesNotMatch(renderer, /ProfessionalTools/);
  assert.doesNotMatch(document, /ProfessionalTools/);
  assert.match(professional, /PublicPortfolioActions/);
  assert.match(renderer, /ProductPortfolioDocument/);
  assert.match(document, /PublicPortfolioActions/);
  assert.match(document, /!previewMode\s*&&\s*<PublicPortfolioActions/);
  assert.match(studio, /requireUser\(\)/);
  assert.match(studio, /where:\s*\{\s*userId:\s*user\.id\s*\}/);
});
