import test from "node:test";
import assert from "node:assert/strict";
import { fingerprintWithActiveKey, verifyStoredFingerprint } from "../../src/lib/academic-persistence/idempotency-keyring.ts";

const now = "2026-12-11T00:00:00.000Z";
const oldKey = { version: 1, secret: new Uint8Array(32).fill(1), validUntil: "2026-12-30T00:00:00.000Z" };
const newKey = { version: 2, secret: new Uint8Array(32).fill(2), validUntil: null };

test("active key signs new operations while a retained prior key verifies in-flight replay", () => {
  const payload = { result: "synthetic", revision: 1 };
  const stored = fingerprintWithActiveKey(payload, 1, [oldKey, newKey], now);
  assert.equal(stored.keyVersion, 1);
  assert.equal(verifyStoredFingerprint(payload, stored, [oldKey, newKey], now), "MATCH");
  const rotated = fingerprintWithActiveKey(payload, 2, [oldKey, newKey], now);
  assert.equal(rotated.keyVersion, 2);
  assert.notEqual(rotated.digest, stored.digest);
});

test("missing, expired and mismatched key versions fail closed", () => {
  const fingerprint = fingerprintWithActiveKey({ x: 1 }, 2, [oldKey, newKey], now);
  assert.equal(verifyStoredFingerprint({ x: 2 }, fingerprint, [oldKey, newKey], now), "MISMATCH");
  assert.equal(verifyStoredFingerprint({ x: 1 }, fingerprint, [oldKey], now), "KEY_VERSION_UNAVAILABLE");
  const expired = { ...oldKey, validUntil: "2026-12-10T00:00:00.000Z" };
  assert.equal(verifyStoredFingerprint({ x: 1 }, { keyVersion: 1, digest: "unused" }, [expired], now), "KEY_EXPIRED");
  assert.throws(() => fingerprintWithActiveKey({ x: 1 }, 1, [expired], now), /ACTIVE_KEY_UNAVAILABLE/);
});
