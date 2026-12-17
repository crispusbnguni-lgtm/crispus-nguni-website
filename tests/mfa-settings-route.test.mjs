import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const data = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
globalThis.__mfaSettingsRoute = {
  user: { id: "server-user", role: "SUPER_ADMIN" },
  status: { enabled: false, setupPending: false, setupExpiresAt: null, recoveryCodesRemaining: 0 },
  calls: [],
  failures: [],
  authCalls: 0,
  failNext: null,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: data(""), shortCircuit: true };
    if (specifier === "next/server") return {
      url: data(`export class NextResponse extends Response {
        static json(body, init = {}) {
          const headers = new Headers(init.headers);
          headers.set("content-type", "application/json");
          return new Response(JSON.stringify(body), { ...init, headers });
        }
      }`), shortCircuit: true,
    };
    if (specifier === "@/lib/authorization") return {
      url: data(`export async function requireApiUser() {
        globalThis.__mfaSettingsRoute.authCalls++;
        return globalThis.__mfaSettingsRoute.user
          ? { user: globalThis.__mfaSettingsRoute.user, response: null }
          : { user: null, response: Response.json({ success: false, message: "Authentication required." }, { status: 401 }) };
      }
      export function requireSameOriginApiRequest(request) {
        const origin = request.headers.get("origin");
        try { return origin && new URL(origin).origin === new URL(request.url).origin ? null : Response.json({ success: false }, { status: 403 }); }
        catch { return Response.json({ success: false }, { status: 403 }); }
      }`), shortCircuit: true,
    };
    if (specifier === "@/lib/auth-diagnostics") return {
      url: data(`export function reportAuthOperationFailure(operation, error) {
        globalThis.__mfaSettingsRoute.failures.push({ operation, name: error?.name ?? "UnknownError" });
      }`), shortCircuit: true,
    };
    if (specifier === "@/lib/mfa-security") return {
      url: data(`
        export class MfaInvalidFactorError extends Error {}
        export class MfaRateLimitError extends Error { constructor(retryAfter) { super(); this.retryAfter = retryAfter; } }
        export class MfaRecentAuthenticationRequiredError extends Error {}
        export class MfaServiceUnavailableError extends Error {}
        function fail(action) {
          const failure = globalThis.__mfaSettingsRoute.failNext;
          if (failure?.action !== action) return;
          globalThis.__mfaSettingsRoute.failNext = null;
          const ErrorType = { recent: MfaRecentAuthenticationRequiredError, invalid: MfaInvalidFactorError, limited: MfaRateLimitError, unavailable: MfaServiceUnavailableError }[failure.kind];
          throw failure.kind === "limited" ? new ErrorType(47) : new ErrorType("PRIVATE-MFA-SECRET");
        }
        export async function getMfaSettingsStatus(...args) { globalThis.__mfaSettingsRoute.calls.push(["status", ...args]); return globalThis.__mfaSettingsRoute.status; }
        export async function beginTotpEnrollment(...args) { globalThis.__mfaSettingsRoute.calls.push(["start", ...args]); fail("start"); return { qrCodeDataUrl: "data:image/png;base64,QR", manualSetupKey: "TEST-SECRET", expiresAt: new Date(Date.now()+600000) }; }
        export async function confirmTotpEnrollment(...args) { globalThis.__mfaSettingsRoute.calls.push(["confirm", ...args]); fail("confirm"); return { enabled: true, recoveryCodes: ["RECOVERY-SECRET"] }; }
        export async function rotateRecoveryCodes(...args) { globalThis.__mfaSettingsRoute.calls.push(["rotate", ...args]); fail("rotate"); return { codes: ["ROTATED-SECRET"] }; }
        export async function disableTotp(...args) { globalThis.__mfaSettingsRoute.calls.push(["disable", ...args]); fail("disable"); return { disabled: true }; }
      `), shortCircuit: true,
    };
    return nextResolve(specifier, context);
  },
});

const route = await import("../src/app/api/dashboard/workspace/security/mfa/route.ts");
const request = (method, body, origin = "https://example.test") => new Request("https://example.test/api/dashboard/workspace/security/mfa", {
  method,
  headers: { ...(origin ? { origin } : {}), ...(body ? { "content-type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const json = async (response) => response.json();

function reset() {
  globalThis.__mfaSettingsRoute.user = { id: "server-user", role: "SUPER_ADMIN" };
  globalThis.__mfaSettingsRoute.calls.length = 0;
  globalThis.__mfaSettingsRoute.failures.length = 0;
  globalThis.__mfaSettingsRoute.authCalls = 0;
  globalThis.__mfaSettingsRoute.failNext = null;
}

test("GET exposes only the authenticated account MFA status without cache", async () => {
  reset();
  const response = await route.GET();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await json(response), { success: true, status: globalThis.__mfaSettingsRoute.status });
  assert.equal(globalThis.__mfaSettingsRoute.calls[0][1], "server-user");
});

test("unauthenticated status requests stop before the MFA service", async () => {
  reset();
  globalThis.__mfaSettingsRoute.user = null;
  const response = await route.GET();
  assert.equal(response.status, 401);
  assert.equal(globalThis.__mfaSettingsRoute.calls.length, 0);
});

test("cross-origin mutations are rejected before authentication or service calls", async () => {
  reset();
  const response = await route.POST(request("POST", { action: "start" }, "https://attacker.test"));
  assert.equal(response.status, 403);
  assert.equal(globalThis.__mfaSettingsRoute.authCalls, 0);
  assert.equal(globalThis.__mfaSettingsRoute.calls.length, 0);
});

test("request body cannot select another account or submit authority", async () => {
  reset();
  const response = await route.POST(request("POST", { action: "start", userId: "victim", role: "SUPER_ADMIN" }));
  assert.equal(response.status, 400);
  assert.equal(globalThis.__mfaSettingsRoute.calls.length, 0);
});

test("start and confirmation use server-scoped service calls and no-store responses", async () => {
  reset();
  const started = await route.POST(request("POST", { action: "start" }));
  assert.equal(started.status, 200);
  assert.match(started.headers.get("cache-control"), /no-store/);
  assert.equal((await json(started)).enrollment.manualSetupKey, "TEST-SECRET");
  assert.equal(globalThis.__mfaSettingsRoute.calls[0][0], "start");
  assert.equal(globalThis.__mfaSettingsRoute.calls[0].length, 3);
  assert.equal(globalThis.__mfaSettingsRoute.calls[0][2], undefined);

  const confirmed = await route.POST(request("POST", { action: "confirm", code: "123456" }));
  assert.equal(confirmed.status, 200);
  assert.deepEqual((await json(confirmed)).recoveryCodes, ["RECOVERY-SECRET"]);
  assert.equal(globalThis.__mfaSettingsRoute.calls[1][0], "confirm");
});

test("recovery rotation and removal require factor proof and deny extra body fields", async () => {
  reset();
  const invalid = await route.POST(request("POST", { action: "rotate-recovery-codes", code: "123456", userId: "other" }));
  assert.equal(invalid.status, 400);
  assert.equal(globalThis.__mfaSettingsRoute.calls.length, 0);

  const rotated = await route.POST(request("POST", { action: "rotate-recovery-codes", code: "123456" }));
  assert.equal(rotated.status, 200);
  assert.deepEqual((await json(rotated)).recoveryCodes, ["ROTATED-SECRET"]);

  const badDelete = await route.DELETE(request("DELETE", { userId: "other", code: "123456" }));
  assert.equal(badDelete.status, 400);
  assert.equal(globalThis.__mfaSettingsRoute.calls.length, 1);
  const deleted = await route.DELETE(request("DELETE", { code: "123456" }));
  assert.equal(deleted.status, 200);
  assert.equal(globalThis.__mfaSettingsRoute.calls[1][0], "disable");
});

test("recent-auth, invalid-factor, rate-limit and service failures are safely mapped", async () => {
  reset();
  const cases = [
    ["recent", "start", 403, null],
    ["invalid", "start", 400, null],
    ["limited", "start", 429, "47"],
    ["unavailable", "start", 503, null],
  ];
  for (const [kind, action, expectedStatus, retryAfter] of cases) {
    globalThis.__mfaSettingsRoute.failNext = { kind, action };
    const response = await route.POST(request("POST", { action }));
    assert.equal(response.status, expectedStatus);
    if (retryAfter) assert.equal(response.headers.get("retry-after"), retryAfter);
    const body = await json(response);
    assert.equal(JSON.stringify(body).includes("PRIVATE-MFA-SECRET"), false);
  }
  assert.ok(globalThis.__mfaSettingsRoute.failures.every((entry) => !Object.hasOwn(entry, "message")));
});
