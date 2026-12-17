import assert from "node:assert/strict";
import test from "node:test";
import { hasPortfolioMediaStructure, portfolioMediaExtension } from "../src/lib/portfolio-media-validation.ts";

function png() {
  const bytes = new Uint8Array(45);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(8, 13, false);
  bytes.set(Buffer.from("IHDR"), 12);
  new DataView(bytes.buffer).setUint32(16, 1, false);
  new DataView(bytes.buffer).setUint32(20, 1, false);
  bytes.set(Buffer.from("IEND"), 37);
  return bytes;
}

function isoBmff(brand) {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 16, false); bytes.set(Buffer.from("ftyp"), 4); bytes.set(Buffer.from(brand), 8);
  view.setUint32(16, 8, false); bytes.set(Buffer.from("moov"), 20);
  view.setUint32(24, 8, false); bytes.set(Buffer.from("mdat"), 28);
  return bytes;
}

const file = (bytes, type, name = "upload.bin") => new File([Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes], name, { type });

test("accepts complete supported portfolio media container markers", async () => {
  const cases = [
    [file([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9], "image/jpeg"), true],
    [file(png(), "image/png"), true],
    [file([...Buffer.from("RIFF"), 16, 0, 0, 0, ...Buffer.from("WEBPVP8L"), 4, 0, 0, 0, 1, 2, 3, 4], "image/webp"), true],
    [file([...Buffer.from("GIF89a"), 1, 0, 1, 0, 0, 0, 0, 0x3b], "image/gif"), true],
    [file(Buffer.from("%PDF-1.7\n1 0 obj\nendobj\n%%EOF\n"), "application/pdf"), true],
    [file(isoBmff("mp42"), "video/mp4"), true],
    [file(isoBmff("qt  "), "video/quicktime"), true],
    [file([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x18, 0x53, 0x80, 0x67, 0x01, 0x00, 0x00, 0x00, 0, 0], "video/webm"), true],
  ];
  for (const [item, expected] of cases) assert.equal(await hasPortfolioMediaStructure(item), expected, item.type);
});

test("rejects spoofed MIME labels and truncated or mismatched container structures", async () => {
  assert.equal(await hasPortfolioMediaStructure(file("not an image", "image/png")), false);
  assert.equal(await hasPortfolioMediaStructure(file([0xff, 0xd8, 0xff], "image/jpeg")), false);
  assert.equal(await hasPortfolioMediaStructure(file(png().slice(0, 24), "image/png")), false);
  assert.equal(await hasPortfolioMediaStructure(file(isoBmff("mp42"), "video/quicktime")), false);
  assert.equal(await hasPortfolioMediaStructure(file("%PDF-1.7\ntruncated", "application/pdf")), false);
});

test("canonical storage extensions follow validated MIME types rather than client filename suffixes", () => {
  assert.equal(portfolioMediaExtension("image/jpeg"), "jpg");
  assert.equal(portfolioMediaExtension("video/quicktime"), "mov");
  assert.equal(portfolioMediaExtension("application/pdf"), "pdf");
  assert.equal(portfolioMediaExtension("image/svg+xml"), null);
});
