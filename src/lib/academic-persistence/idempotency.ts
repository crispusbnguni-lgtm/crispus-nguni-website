import { createHmac } from "node:crypto";

export type OperationType = "ACADEMIC_RESULT_WRITE" | "ACADEMIC_GOAL_WRITE" | "APPEARANCE_PREFERENCE_WRITE" | "PORTFOLIO_APPEARANCE_PUBLISH";
export type OperationIdentity = { workspaceId: string; actorUserId: string; operationType: OperationType; idempotencyKey: string };
const bounded = (value: unknown, max: number) => typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;

export function validateOperationIdentity(input: OperationIdentity): string[] {
  const errors: string[] = [];
  if (!bounded(input.workspaceId, 180)) errors.push("OPERATION_WORKSPACE_INVALID");
  if (!bounded(input.actorUserId, 180)) errors.push("OPERATION_ACTOR_INVALID");
  if (!bounded(input.idempotencyKey, 128) || !/^[A-Za-z0-9._:-]+$/.test(input.idempotencyKey)) errors.push("OPERATION_KEY_INVALID");
  if (!["ACADEMIC_RESULT_WRITE", "ACADEMIC_GOAL_WRITE", "APPEARANCE_PREFERENCE_WRITE", "PORTFOLIO_APPEARANCE_PUBLISH"].includes(input.operationType)) errors.push("OPERATION_TYPE_INVALID");
  return errors;
}

function canonical(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("PAYLOAD_NUMBERS_MUST_BE_SAFE_INTEGERS; decimal values must be strings");
    return String(value);
  }
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) throw new TypeError("PAYLOAD_SPARSE_ARRAY");
    return `[${value.map(canonical).join(",")}]`;
  }
  if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    if (keys.some((key) => record[key] === undefined)) throw new TypeError("PAYLOAD_UNDEFINED_VALUE");
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
  }
  throw new TypeError("PAYLOAD_VALUE_UNSUPPORTED");
}

export function canonicalizeOperationPayload(payload: unknown): string { return canonical(payload); }

export function fingerprintOperationPayload(payload: unknown, secret: Uint8Array): string {
  if (secret.byteLength < 32) throw new TypeError("FINGERPRINT_KEY_TOO_SHORT");
  return createHmac("sha256", secret).update(canonicalizeOperationPayload(payload), "utf8").digest("hex");
}

export function sameOperationIdentity(a: OperationIdentity, b: OperationIdentity): boolean {
  return a.workspaceId === b.workspaceId && a.actorUserId === b.actorUserId && a.operationType === b.operationType && a.idempotencyKey === b.idempotencyKey;
}

export type StoredOperation = { fingerprint: string; status: "STARTED" | "SUCCEEDED" | "FAILED"; expiresAt: string; response: { resourceKind: string; resourceId: string; revision: number } | null; failureCode: string | null };
export type ReplayDecision = { kind: "EXECUTE" } | { kind: "WAIT" } | { kind: "REPLAY_SUCCESS"; response: NonNullable<StoredOperation["response"]> } | { kind: "REPLAY_FAILURE"; code: string } | { kind: "KEY_REUSED" } | { kind: "EXPIRED" };

/** Replay points at the immutable resource revision created by the original operation, never its mutable head. */
export function decideIdempotencyReplay(stored: StoredOperation | null, fingerprint: string, nowIso: string): ReplayDecision {
  if (!stored) return { kind: "EXECUTE" };
  if (stored.fingerprint !== fingerprint) return { kind: "KEY_REUSED" };
  const now = Date.parse(nowIso);
  const expiry = Date.parse(stored.expiresAt);
  if (!Number.isFinite(now) || !Number.isFinite(expiry)) return { kind: "EXPIRED" };
  if (now >= expiry) return { kind: "EXPIRED" };
  if (stored.status === "STARTED") return { kind: "WAIT" };
  if (stored.status === "SUCCEEDED" && stored.response) return { kind: "REPLAY_SUCCESS", response: stored.response };
  if (stored.status === "FAILED" && stored.failureCode) return { kind: "REPLAY_FAILURE", code: stored.failureCode };
  return { kind: "WAIT" };
}
