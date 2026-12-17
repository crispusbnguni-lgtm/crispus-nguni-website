import assert from "node:assert/strict";
import test from "node:test";
import { readBoundedMultipart } from "../src/lib/bounded-multipart.ts";

const boundary = "crispus-boundary";
const multipart = (value = "ok") => Buffer.from(
  `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="sample.png"\r\nContent-Type: image/png\r\n\r\n${value}\r\n--${boundary}--\r\n`,
);
const request = (body, headers = {}) => new Request("https://app.test/upload", {
  method: "POST",
  body,
  duplex: "half",
  headers: { "content-type": `multipart/form-data; boundary=${boundary}`, ...headers },
});

test("accepts multipart bytes exactly at the configured request boundary", async () => {
  const body = multipart();
  const result = await readBoundedMultipart(request(body), body.byteLength);
  assert.equal(result.ok, true);
  assert.equal(result.formData.get("file").name, "sample.png");
});

test("enforces actual streamed bytes when Content-Length is missing", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(40));
      controller.enqueue(new Uint8Array(40));
      controller.close();
    },
  });
  const result = await readBoundedMultipart(request(body), 64);
  assert.deepEqual(result, { ok: false, reason: "too_large" });
});

test("enforces actual bytes when Content-Length understates the stream", async () => {
  const body = new ReadableStream({ start(controller) { controller.enqueue(multipart("x".repeat(256))); controller.close(); } });
  const mismatchedRequest = { headers: new Headers({ "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": "1" }), body };
  const result = await readBoundedMultipart(mismatchedRequest, 128);
  assert.deepEqual(result, { ok: false, reason: "too_large" });
});

test("rejects declared oversized, malformed multipart and interrupted streams", async () => {
  assert.deepEqual(await readBoundedMultipart(request(Buffer.alloc(1), { "content-length": "129" }), 128), { ok: false, reason: "too_large" });
  assert.deepEqual(await readBoundedMultipart(request(Buffer.from("bad")), 128), { ok: false, reason: "invalid" });
  const interrupted = new ReadableStream({ start(controller) { controller.error(new Error("connection interrupted")); } });
  assert.deepEqual(await readBoundedMultipart(request(interrupted), 128), { ok: false, reason: "invalid" });
});
