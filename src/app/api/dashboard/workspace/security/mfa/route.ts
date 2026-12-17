import "server-only";

import { NextResponse } from "next/server";
import {
  beginTotpEnrollment,
  confirmTotpEnrollment,
  disableTotp,
  getMfaSettingsStatus,
  MfaInvalidFactorError,
  MfaRateLimitError,
  MfaRecentAuthenticationRequiredError,
  MfaServiceUnavailableError,
  rotateRecoveryCodes,
} from "@/lib/mfa-security";
import { reportAuthOperationFailure } from "@/lib/auth-diagnostics";
import { requireApiUser, requireSameOriginApiRequest } from "@/lib/authorization";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
};

function json(body: unknown, status = 200, headers: HeadersInit = {}) {
  return NextResponse.json(body, {
    status,
    headers: { ...responseHeaders, ...headers },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > 2048)) return null;
  if (!request.body) return null;

  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2048) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
      Object.getPrototypeOf(parsed) === Object.prototype
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function hasOnlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(input).every((key) => allowed.includes(key));
}

function requireCode(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

function failureResponse(error: unknown) {
  if (error instanceof MfaRecentAuthenticationRequiredError) {
    return json(
      {
        success: false,
        code: "RECENT_AUTH_REQUIRED",
        message: "Please sign in again, then return to security settings.",
      },
      403,
    );
  }
  if (error instanceof MfaRateLimitError) {
    return json(
      { success: false, message: "Too many attempts. Please try again later." },
      429,
      { "Retry-After": String(error.retryAfter) },
    );
  }
  if (error instanceof MfaInvalidFactorError) {
    return json(
      { success: false, message: "The current authenticator or recovery code was not accepted." },
      400,
    );
  }
  reportAuthOperationFailure("MFA_SETTINGS_MUTATION", error);
  return json(
    { success: false, message: "Secure MFA settings are temporarily unavailable." },
    error instanceof MfaServiceUnavailableError ? 503 : 500,
  );
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  try {
    const status = await getMfaSettingsStatus(auth.user.id);
    return json({ success: true, status });
  } catch (error) {
    reportAuthOperationFailure("MFA_SETTINGS_READ", error);
    return json(
      { success: false, message: "MFA settings are temporarily unavailable." },
      503,
    );
  }
}

export async function POST(request: Request) {
  const originError = requireSameOriginApiRequest(request);
  if (originError) return originError;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const input = await readJson(request);
  if (!input || typeof input.action !== "string") {
    return json({ success: false, message: "MFA request is invalid." }, 400);
  }

  try {
    if (input.action === "start") {
      if (
        !hasOnlyKeys(input, ["action", "currentFactorProof"]) ||
        (input.currentFactorProof !== undefined && !requireCode(input.currentFactorProof))
      ) {
        return json({ success: false, message: "MFA request is invalid." }, 400);
      }
      const enrollment = await beginTotpEnrollment(
        request,
        input.currentFactorProof,
      );
      return json({ success: true, enrollment });
    }

    if (input.action === "confirm") {
      if (!hasOnlyKeys(input, ["action", "code"]) || !requireCode(input.code)) {
        return json({ success: false, message: "MFA request is invalid." }, 400);
      }
      const result = await confirmTotpEnrollment(request, input.code);
      if (!result.enabled) {
        return json(
          {
            success: false,
            code: result.reason === "EXPIRED" ? "SETUP_EXPIRED" : "INVALID_CODE",
            message: result.reason === "EXPIRED"
              ? "Setup expired. Start again to continue."
              : "That authenticator code was not accepted. Try the current code.",
          },
          result.reason === "EXPIRED" ? 410 : 400,
        );
      }
      return json({
        success: true,
        enabled: true,
        replaced: result.replaced === true,
        ...(result.recoveryCodes ? { recoveryCodes: result.recoveryCodes } : {}),
      });
    }

    if (input.action === "rotate-recovery-codes") {
      if (!hasOnlyKeys(input, ["action", "code"]) || !requireCode(input.code)) {
        return json({ success: false, message: "MFA request is invalid." }, 400);
      }
      const result = await rotateRecoveryCodes(request, input.code);
      return json({ success: true, recoveryCodes: result.codes });
    }

    return json({ success: false, message: "MFA action is invalid." }, 400);
  } catch (error) {
    return failureResponse(error);
  }
}

export async function DELETE(request: Request) {
  const originError = requireSameOriginApiRequest(request);
  if (originError) return originError;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const input = await readJson(request);
  if (!input || !hasOnlyKeys(input, ["code"]) || !requireCode(input.code)) {
    return json({ success: false, message: "MFA request is invalid." }, 400);
  }

  try {
    await disableTotp(request, input.code);
    return json({ success: true, disabled: true });
  } catch (error) {
    return failureResponse(error);
  }
}
