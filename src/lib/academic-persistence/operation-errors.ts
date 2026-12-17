export type PersistenceErrorCode = "PERSISTENCE_UNAVAILABLE" | "VALIDATION_FAILED" | "REVISION_CONFLICT" | "IDEMPOTENCY_KEY_REUSED" | "IDEMPOTENCY_EXPIRED" | "POLICY_UNAVAILABLE" | "NOT_FOUND" | "FORBIDDEN";
export type PersistenceFailure = { ok: false; code: PersistenceErrorCode; retryable: boolean };
export type PersistenceResult<T> = { ok: true; value: T } | PersistenceFailure;
const safe: Record<PersistenceErrorCode, { status: number; message: string; retryable: boolean }> = {
  PERSISTENCE_UNAVAILABLE: { status: 503, message: "Saving is not available yet.", retryable: true },
  VALIDATION_FAILED: { status: 400, message: "The submitted information is invalid.", retryable: false },
  REVISION_CONFLICT: { status: 409, message: "This record changed elsewhere. Reload and review the latest version.", retryable: false },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: "This request key was already used for different content.", retryable: false },
  IDEMPOTENCY_EXPIRED: { status: 409, message: "The original request is outside its replay period.", retryable: false },
  POLICY_UNAVAILABLE: { status: 409, message: "An applicable verified academic policy is unavailable.", retryable: false },
  NOT_FOUND: { status: 404, message: "The requested record was not found.", retryable: false },
  FORBIDDEN: { status: 403, message: "This operation is not permitted.", retryable: false },
};
export function persistenceErrorResponse(code: PersistenceErrorCode) { return { status: safe[code].status, body: { success: false as const, code, message: safe[code].message, retryable: safe[code].retryable } }; }
export function persistenceUnavailable<T = never>(): PersistenceResult<T> { return { ok: false, code: "PERSISTENCE_UNAVAILABLE", retryable: true }; }
