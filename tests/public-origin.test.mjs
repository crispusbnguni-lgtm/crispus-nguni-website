import assert from "node:assert/strict";
import test from "node:test";
import { resolveConfiguredPublicSiteBaseUrl } from "../src/lib/portfolio-public.ts";

test("hosted sharing rejects loopback origins", () => {
  for (const origin of ["http://localhost:3000", "https://localhost", "http://127.0.0.1", "https://[::1]"]) {
    assert.equal(resolveConfiguredPublicSiteBaseUrl([origin], false), null);
  }
});

test("valid public origins take precedence after invalid settings", () => {
  assert.equal(resolveConfiguredPublicSiteBaseUrl(
    ["http://localhost:3000", "https://example.com"], false
  ), "https://example.com");
});

test("local development permits loopback and rejects paths and credentials", () => {
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["http://localhost:3000"], true), "http://localhost:3000");
  assert.equal(resolveConfiguredPublicSiteBaseUrl(["https://example.com/path", "https://user@example.com"], false), null);
});
