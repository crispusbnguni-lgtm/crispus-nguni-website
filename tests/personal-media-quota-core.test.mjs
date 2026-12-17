import assert from "node:assert/strict";
import test from "node:test";

const { PERSONAL_MEDIA_QUOTA_BYTES, evaluatePersonalMediaCapacity } = await import("../src/lib/personal-media-quota-core.ts");

const usage = (committedBytes = 0n, reservedBytes = 0n, untrackedBytes = 0n) => ({ committedBytes, reservedBytes, untrackedBytes });

test("personal media quota uses the exact approved byte limit", () => {
  assert.equal(PERSONAL_MEDIA_QUOTA_BYTES, 52_428_800n);
  assert.equal(evaluatePersonalMediaCapacity(usage(), PERSONAL_MEDIA_QUOTA_BYTES).allowed, true);
  assert.equal(evaluatePersonalMediaCapacity(usage(), PERSONAL_MEDIA_QUOTA_BYTES + 1n).reason, "PEAK_CAPACITY_EXCEEDED");
});

test("reservations and untracked allocations count against physical peak", () => {
  const result = evaluatePersonalMediaCapacity(usage(20_000_000n, 10_000_000n, 22_428_799n), 1n);
  assert.equal(result.allowed, true);
  assert.equal(result.remainingBytes, 1n);
  assert.equal(evaluatePersonalMediaCapacity(usage(20_000_000n, 10_000_000n, 22_428_800n), 1n).allowed, false);
});

test("replacement does not credit the existing object before the new object fits", () => {
  const atLimit = usage(PERSONAL_MEDIA_QUOTA_BYTES);
  assert.equal(evaluatePersonalMediaCapacity(atLimit, 1n).reason, "PEAK_CAPACITY_EXCEEDED");
  assert.equal(evaluatePersonalMediaCapacity(usage(PERSONAL_MEDIA_QUOTA_BYTES - 5n), 5n).allowed, true);
  assert.equal(evaluatePersonalMediaCapacity(usage(PERSONAL_MEDIA_QUOTA_BYTES - 5n), 6n).allowed, false);
});

test("existing above-quota usage is preserved and receives no new capacity", () => {
  const result = evaluatePersonalMediaCapacity(usage(PERSONAL_MEDIA_QUOTA_BYTES + 1n), 1n);
  assert.equal(result.reason, "ALREADY_OVER_QUOTA");
  assert.equal(result.allowed, false);
  assert.equal(result.remainingBytes, 0n);
});

test("negative, zero and non-BigInt accounting is rejected", () => {
  assert.equal(evaluatePersonalMediaCapacity(usage(-1n), 1n).reason, "INVALID_ACCOUNTING");
  assert.equal(evaluatePersonalMediaCapacity(usage(), 0n).reason, "INVALID_ACCOUNTING");
  assert.equal(evaluatePersonalMediaCapacity({ committedBytes: 1, reservedBytes: 0n, untrackedBytes: 0n }, 1n).reason, "INVALID_ACCOUNTING");
});
