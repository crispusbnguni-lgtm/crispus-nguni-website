/**
 * Pure accounting policy for the approved personal-media physical peak cap.
 * This module is intentionally not wired to upload routes: physical Storage
 * usage and durable, atomic reservations are not yet available in production.
 */
export const PERSONAL_MEDIA_QUOTA_BYTES = 52_428_800n;

export type PersonalMediaUsage = {
  committedBytes: bigint;
  reservedBytes: bigint;
  untrackedBytes: bigint;
};

export type PersonalMediaCapacity = {
  allowed: boolean;
  reason: "ALLOWED" | "INVALID_ACCOUNTING" | "ALREADY_OVER_QUOTA" | "PEAK_CAPACITY_EXCEEDED";
  committedBytes: bigint;
  reservedBytes: bigint;
  untrackedBytes: bigint;
  requestedBytes: bigint;
  physicalPeakBytes: bigint;
  remainingBytes: bigint;
};

/**
 * Evaluates additional physical allocation without crediting an object that
 * must remain present until replacement succeeds.
 */
export function evaluatePersonalMediaCapacity(
  usage: PersonalMediaUsage,
  requestedBytes: bigint,
  quotaBytes = PERSONAL_MEDIA_QUOTA_BYTES,
): PersonalMediaCapacity {
  const values = [usage.committedBytes, usage.reservedBytes, usage.untrackedBytes, requestedBytes, quotaBytes];
  const valid = values.every((value) => typeof value === "bigint" && value >= 0n) && requestedBytes > 0n;
  const baseBytes = valid ? usage.committedBytes + usage.reservedBytes + usage.untrackedBytes : 0n;
  const physicalPeakBytes = valid ? baseBytes + requestedBytes : 0n;
  const remainingBytes = valid ? quotaBytes > baseBytes ? quotaBytes - baseBytes : 0n : 0n;
  const reason = !valid
    ? "INVALID_ACCOUNTING"
    : baseBytes > quotaBytes
      ? "ALREADY_OVER_QUOTA"
      : physicalPeakBytes > quotaBytes
        ? "PEAK_CAPACITY_EXCEEDED"
        : "ALLOWED";

  return {
    allowed: reason === "ALLOWED",
    reason,
    committedBytes: usage.committedBytes,
    reservedBytes: usage.reservedBytes,
    untrackedBytes: usage.untrackedBytes,
    requestedBytes,
    physicalPeakBytes,
    remainingBytes,
  };
}
