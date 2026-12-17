import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MAX_PORTFOLIO_CONTENT_REQUEST_BYTES,
  readPortfolioContentBody,
} from "../src/lib/portfolio-content-request.ts";

function streamedRequest(stream, headers = {}) {
  return new Request("https://crispus.example/api/projects", {
    method: "POST",
    headers,
    body: stream,
    duplex: "half",
  });
}

test("portfolio content reader accepts valid bounded UTF-8 JSON objects", async () => {
  const request = new Request("https://crispus.example/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Mombasa 🌊" }),
  });
  const result = await readPortfolioContentBody(request);
  assert.equal(result.success, true);
  if (result.success) assert.deepEqual(result.value, { title: "Mombasa 🌊" });
});

test("declared and streamed byte limits reject oversized bodies", async () => {
  const declared = new Request("https://crispus.example/api/projects", {
    method: "POST",
    headers: { "content-length": String(MAX_PORTFOLIO_CONTENT_REQUEST_BYTES + 1) },
  });
  const declaredResult = await readPortfolioContentBody(declared);
  assert.equal(declaredResult.success, false);
  if (!declaredResult.success) assert.equal(declaredResult.response.status, 413);

  const streamed = streamedRequest(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`{"value":"${"x".repeat(MAX_PORTFOLIO_CONTENT_REQUEST_BYTES)}"}`));
      controller.close();
    },
  }));
  const streamedResult = await readPortfolioContentBody(streamed);
  assert.equal(streamedResult.success, false);
  if (!streamedResult.success) assert.equal(streamedResult.response.status, 413);
});

test("invalid encodings, JSON, and non-object bodies fail closed", async () => {
  const invalidUtf8 = await readPortfolioContentBody(streamedRequest(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([0xff])); controller.close(); },
  })));
  assert.equal(invalidUtf8.success, false);

  const invalidJson = new Request("https://crispus.example/api/projects", {
    method: "POST",
    body: "{bad",
  });
  const invalidJsonResult = await readPortfolioContentBody(invalidJson);
  assert.equal(invalidJsonResult.success, false);

  for (const value of ["null", "[]", "\"text\""]) {
    const result = await readPortfolioContentBody(new Request("https://crispus.example/api/projects", {
      method: "POST",
      body: value,
    }));
    assert.equal(result.success, false, `${value} must not be accepted as an object`);
  }
});

test("malformed declared length and absent bodies have bounded client errors", async () => {
  const malformedLength = streamedRequest(new ReadableStream({ start(controller) { controller.close(); } }), { "content-length": "NaN" });
  const malformedResult = await readPortfolioContentBody(malformedLength);
  assert.equal(malformedResult.success, false);
  if (!malformedResult.success) assert.equal(malformedResult.response.status, 400);

  const absent = new Request("https://crispus.example/api/projects", { method: "POST" });
  const absentResult = await readPortfolioContentBody(absent);
  assert.equal(absentResult.success, false);
  if (!absentResult.success) assert.equal(absentResult.response.status, 400);
});

test("all portfolio content body parsers use the bounded reader", () => {
  const routes = ["education", "experience", "insights", "posts", "projects", "services", "skills", "testimonials"];
  for (const route of routes) {
    const source = readFileSync(`src/app/api/${route}/route.ts`, "utf8");
    assert.match(source, /import \{ readPortfolioContentBody \} from "@\/lib\/portfolio-content-request";/, route);
    assert.doesNotMatch(source, /request\.json\(\)/, `${route} must not use the unbounded parser`);
    const reads = source.match(/readPortfolioContentBody\(request\)/g) ?? [];
    assert.ok(reads.length > 0, `${route} parses mutation bodies through the bound`);
  }
});
