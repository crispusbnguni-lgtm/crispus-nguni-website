import assert from "node:assert/strict";
import test from "node:test";
import {
  BoundedRequestBodyError,
  readBoundedRequestJson,
  readBoundedRequestText,
} from "../src/lib/bounded-request-body.ts";

function streamedRequest(chunks, headers = {}) {
  return new Request("https://crispus.example/api/workspace", {
    method: "POST",
    headers,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }),
    duplex: "half",
  });
}

test("bounded request reader accepts valid content at the byte limit", async () => {
  const value = `{"text":"${"x".repeat(14)}"}`;
  assert.equal(new TextEncoder().encode(value).byteLength, 25);
  assert.equal(await readBoundedRequestText(streamedRequest([value]), 25), value);
});

test("bounded request reader rejects declared size before reading", async () => {
  const request = new Request("https://crispus.example/api/workspace", {
    method: "POST",
    headers: { "content-length": "26" },
  });
  await assert.rejects(readBoundedRequestText(request, 25), (error) =>
    error instanceof BoundedRequestBodyError && error.reason === "too-large",
  );
});

test("bounded request reader counts streamed bytes with absent or understated length", async () => {
  for (const headers of [{}, { "content-length": "2" }]) {
    await assert.rejects(
      readBoundedRequestText(streamedRequest(["1234", "5678"], headers), 7),
      (error) => error instanceof BoundedRequestBodyError && error.reason === "too-large",
    );
  }
});

test("JSON reader rejects malformed bytes and JSON but preserves parsed JSON values", async () => {
  assert.deepEqual(await readBoundedRequestJson(streamedRequest(['{"ok":true}']), 100), { ok: true });
  await assert.rejects(
    readBoundedRequestText(new Request("https://crispus.example/api/workspace", {
      method: "POST",
      body: new Uint8Array([0xff]),
      duplex: "half",
    }), 10),
    (error) => error instanceof BoundedRequestBodyError && error.reason === "invalid",
  );
  await assert.rejects(
    readBoundedRequestJson(streamedRequest(["{bad"]), 100),
    (error) => error instanceof BoundedRequestBodyError && error.reason === "invalid",
  );
});

test("workspace and finance JSON routes use streamed bounds", async () => {
  const { readFileSync } = await import("node:fs");
  const paths = [
    "src/app/api/portfolio/route.ts",
    "src/lib/personal-workspace-api.ts",
    "src/app/api/dashboard/workspace/finance/route.ts",
    "src/app/api/dashboard/workspace/finance/[resource]/[id]/route.ts",
    "src/app/api/dashboard/workspace/finance/actions/route.ts",
    "src/app/api/dashboard/workspace/finance/transactions/[id]/attachments/route.ts",
  ];
  for (const path of paths) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /readBoundedRequest(?:Text|Json)\(/, `${path} uses streamed bounds`);
    assert.doesNotMatch(source, /request\.(?:json|text)\(\)/, `${path} has no unbounded request read`);
  }
});
