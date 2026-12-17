import { fingerprintOperationPayload } from "./idempotency.ts";

export type HmacFingerprintKey = { version: number; secret: Uint8Array; validUntil: string | null };
export type OperationFingerprint = { keyVersion: number; digest: string };
export type FingerprintCheck = "MATCH" | "MISMATCH" | "KEY_VERSION_UNAVAILABLE" | "KEY_EXPIRED";

function usableKey(key: HmacFingerprintKey, nowIso: string): boolean {
  if (!Number.isSafeInteger(key.version) || key.version < 1 || key.secret.byteLength < 32) return false;
  if (key.validUntil === null) return true;
  const expiry = Date.parse(key.validUntil);
  const now = Date.parse(nowIso);
  return Number.isFinite(expiry) && Number.isFinite(now) && now < expiry;
}

/** New writes use exactly the active key version; old versions are replay-only. */
export function fingerprintWithActiveKey(payload: unknown, activeVersion: number, keys: readonly HmacFingerprintKey[], nowIso: string): OperationFingerprint {
  const key = keys.find((candidate) => candidate.version === activeVersion);
  if (!key || !usableKey(key, nowIso)) throw new TypeError("IDEMPOTENCY_ACTIVE_KEY_UNAVAILABLE");
  return { keyVersion: activeVersion, digest: fingerprintOperationPayload(payload, key.secret) };
}

/** Historical HMAC keys must remain available only for the operation replay window. */
export function verifyStoredFingerprint(payload: unknown, stored: OperationFingerprint, keys: readonly HmacFingerprintKey[], nowIso: string): FingerprintCheck {
  const key = keys.find((candidate) => candidate.version === stored.keyVersion);
  if (!key) return "KEY_VERSION_UNAVAILABLE";
  if (!usableKey(key, nowIso)) return "KEY_EXPIRED";
  return fingerprintOperationPayload(payload, key.secret) === stored.digest ? "MATCH" : "MISMATCH";
}
