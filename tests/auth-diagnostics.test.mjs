import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const data = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: data(""), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { reportAuthOperationFailure } = await import("../src/lib/auth-diagnostics.ts");

test("diagnostics identify only an allowlisted missing schema column and omit raw details", () => {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try {
    const error = new Error("postgres://private:password@example.test failed; user@example.test");
    error.name = "PrismaClientKnownRequestError";
    error.code = "P2022";
    error.meta = { column: "User.accountStatus" };
    reportAuthOperationFailure("LOGIN_MFA_COMPLETION", error);
  } finally {
    console.error = original;
  }

  assert.equal(lines.length, 1);
  const diagnostic = JSON.parse(lines[0]);
  assert.equal(diagnostic.event, "AUTHENTICATION_OPERATION_FAILED");
  assert.equal(diagnostic.operation, "LOGIN_MFA_COMPLETION");
  assert.equal(diagnostic.prismaCode, "P2022");
  assert.equal(diagnostic.missingSchemaColumn, "accountStatus");
  assert.equal("message" in diagnostic, false);
  assert.equal("stack" in diagnostic, false);
  assert.doesNotMatch(lines[0], /password|private|example\.test|postgres:\/\//i);
});

test("unknown columns, unapproved error codes and operation names are not emitted", () => {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try {
    const error = new Error("sensitive database details");
    error.code = "P9999";
    error.meta = { column: "User.secretToken" };
    reportAuthOperationFailure("LOGIN_ACCOUNT_LOOKUP", error);
    reportAuthOperationFailure("UNTRUSTED_OPERATION", error);
  } finally {
    console.error = original;
  }

  assert.equal(lines.length, 1);
  const diagnostic = JSON.parse(lines[0]);
  assert.equal(diagnostic.prismaCode, undefined);
  assert.equal(diagnostic.missingSchemaColumn, undefined);
  assert.doesNotMatch(lines[0], /sensitive|secretToken|P9999/);
});

test("session and passkey diagnostics redact synthetic secret-bearing exceptions", () => {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try {
    const error = new Error("token=synthetic-secret; postgres://private:password@db.example.test");
    reportAuthOperationFailure("AUTH_SESSION_LOOKUP", error);
    reportAuthOperationFailure("PASSKEY_LOGIN_VERIFY", error);
  } finally {
    console.error = original;
  }

  assert.equal(lines.length, 2);
  for (const line of lines) {
    const diagnostic = JSON.parse(line);
    assert.equal(diagnostic.event, "AUTHENTICATION_OPERATION_FAILED");
    assert.equal("message" in diagnostic, false);
    assert.equal("stack" in diagnostic, false);
    assert.doesNotMatch(line, /synthetic-secret|postgres:\/\/|password|db\.example\.test/i);
  }
});

test("known transient database failures include a safe category, retryability and bounded duration", () => {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try {
    const error = new Error("pool acquisition timed out for private connection");
    error.name = "PrismaClientKnownRequestError";
    error.code = "P2024";
    reportAuthOperationFailure("AUTH_SESSION_LOOKUP", error, 19_432.7);
  } finally {
    console.error = original;
  }

  const diagnostic = JSON.parse(lines[0]);
  assert.equal(diagnostic.prismaCode, "P2024");
  assert.equal(diagnostic.failureCategory, "DATABASE_POOL_ACQUISITION_TIMEOUT");
  assert.equal(diagnostic.retryable, true);
  assert.equal(diagnostic.durationMs, 19_433);
  assert.doesNotMatch(lines[0], /private connection|timed out/i);
});
