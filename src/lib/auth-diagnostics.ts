import "server-only";

import { randomUUID } from "node:crypto";

export const AUTH_DIAGNOSTIC_OPERATIONS = [
  "LOGIN_ACCOUNT_LOOKUP",
  "LOGIN_PASSWORD_VERIFY",
  "LOGIN_MFA_COMPLETION",
  "MFA_CHALLENGE_VERIFY",
  "MFA_SESSION_CREATE",
  "MFA_ENROLLMENT_SETUP",
  "MFA_ENROLLMENT_CONFIRM",
  "MFA_SETTINGS_READ",
  "MFA_SETTINGS_MUTATION",
  "AUTH_SESSION_LOOKUP",
  "LOGOUT",
  "PASSKEY_LIST",
  "PASSKEY_RENAME",
  "PASSKEY_REVOKE",
  "PASSKEY_LOGIN_OPTIONS",
  "PASSKEY_REGISTER_OPTIONS",
  "PASSKEY_REGISTER_VERIFY",
  "PASSKEY_LOGIN_VERIFY",
] as const;

export type AuthDiagnosticOperation = (typeof AUTH_DIAGNOSTIC_OPERATIONS)[number];

const operations = new Set<string>(AUTH_DIAGNOSTIC_OPERATIONS);
const prismaCodes = new Set(["P1000", "P1001", "P1002", "P1008", "P1017", "P2021", "P2022", "P2024", "P2034"]);
const missingColumnNames = [
  "accountStatus",
  "accountStatusReason",
  "accountSuspendedUntil",
  "verificationStatus",
  "pendingSecretCiphertext",
  "enrollmentExpiresAt",
  "lastAcceptedStep",
  "generationId",
  "revokedAt",
  "eventId",
  "mfaVerifiedAt",
  "secondFactorMethod",
  "primaryAuthMethod",
] as const;

function safeErrorClass(error: unknown): string {
  try {
    if (!(error instanceof Error)) return "UnknownError";
    return [
      "Error",
      "TypeError",
      "RangeError",
      "PrismaClientKnownRequestError",
      "PrismaClientInitializationError",
      "RedisError",
    ].includes(error.name) ? error.name : "UnknownError";
  } catch {
    return "UnknownError";
  }
}

function prismaCode(error: unknown): string | null {
  try {
    if (!error || typeof error !== "object") return null;
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" && prismaCodes.has(code) ? code : null;
  } catch {
    return null;
  }
}

function prismaFailureClassification(code: string | null): { category: string; retryable: boolean } | null {
  switch (code) {
    case "P1001": return { category: "DATABASE_UNREACHABLE", retryable: true };
    case "P1002":
    case "P1008": return { category: "DATABASE_TIMEOUT", retryable: true };
    case "P1017": return { category: "DATABASE_CONNECTION_CLOSED", retryable: true };
    case "P2021":
    case "P2022": return { category: "DATABASE_SCHEMA_MISMATCH", retryable: false };
    case "P2024": return { category: "DATABASE_POOL_ACQUISITION_TIMEOUT", retryable: true };
    case "P2034": return { category: "DATABASE_TRANSACTION_CONFLICT", retryable: true };
    default: return null;
  }
}

function missingColumn(error: unknown, code: string | null): string | null {
  if (code !== "P2022" || !error || typeof error !== "object") return null;
  try {
    const meta = (error as { meta?: unknown }).meta;
    if (!meta || typeof meta !== "object") return null;
    const column = (meta as { column?: unknown }).column;
    if (typeof column !== "string") return null;
    return missingColumnNames.find((name) =>
      column === name || column.endsWith(`.${name}`) || column.endsWith(`\"${name}\"`),
    ) ?? null;
  } catch {
    return null;
  }
}

/** Emits redacted server diagnostics; raw exception messages and stacks are never logged. */
export function reportAuthOperationFailure(
  operation: AuthDiagnosticOperation,
  error: unknown,
  durationMs?: number,
): void {
  try {
    if (!operations.has(operation)) return;
    const code = prismaCode(error);
    const column = missingColumn(error, code);
    const classification = prismaFailureClassification(code);
    const safeDuration = typeof durationMs === "number" && Number.isFinite(durationMs)
      ? Math.max(0, Math.min(600_000, Math.round(durationMs)))
      : null;
    console.error(JSON.stringify({
      level: "error",
      event: "AUTHENTICATION_OPERATION_FAILED",
      operation,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      errorClass: safeErrorClass(error),
      ...(safeDuration !== null ? { durationMs: safeDuration } : {}),
      ...(classification ? { failureCategory: classification.category, retryable: classification.retryable } : {}),
      ...(code ? { prismaCode: code } : {}),
      ...(column ? { missingSchemaColumn: column } : {}),
    }));
  } catch {
    // Diagnostics must never change authentication behavior.
  }
}
