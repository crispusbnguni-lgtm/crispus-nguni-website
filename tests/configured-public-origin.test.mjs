import assert from "node:assert/strict";
import test from "node:test";
import { resolveConfiguredPublicSiteBaseUrl } from "../src/lib/portfolio-public.ts";

test("configured public origin accepts clean HTTPS origins and localhost development only", () => {
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["https://portfolio.example"]), "https://portfolio.example");
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["http://localhost:3000/"]), "http://localhost:3000");
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["http://portfolio.example"]), null);
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["https://portfolio.example/path"]), null);
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["https://user:secret@portfolio.example"]), null);
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["not a url"]), null);
  assert.equal(resolveConfiguredPublicSiteBaseUrl([]), null);
});
