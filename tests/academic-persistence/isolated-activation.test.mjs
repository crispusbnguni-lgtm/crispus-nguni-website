import test from "node:test";
import assert from "node:assert/strict";
import { checkIsolatedPersistenceTarget } from "../../src/lib/academic-persistence/isolated-activation.ts";

const base = {
  CRISPUS_PERSISTENCE_MODE: "isolated",
  CRISPUS_ISOLATED_TARGET_MARKER: "CRISPUS_R07A_DISPOSABLE_ONLY",
  CRISPUS_ISOLATED_DATABASE_URL: "postgresql://test:synthetic@127.0.0.1:55432/crispus_r07a_case?application_name=crispus-r07a-isolated",
  NODE_ENV: "test",
};

test("isolated target guard accepts only marked loopback candidate targets without disclosing the URL", () => {
  const checked = checkIsolatedPersistenceTarget(base);
  assert.deepEqual(checked, { ok: true, host: "127.0.0.1", port: 55432, databaseName: "crispus_r07a_case" });
  assert.equal(JSON.stringify(checked).includes("synthetic"), false);
});

test("isolated target guard fails closed for missing mode, production, remote host and production URL reuse", () => {
  assert.deepEqual(checkIsolatedPersistenceTarget({}), { ok: false, code: "MODE_DISABLED" });
  assert.deepEqual(checkIsolatedPersistenceTarget({ ...base, NODE_ENV: "production" }), { ok: false, code: "PRODUCTION_DISABLED" });
  assert.deepEqual(checkIsolatedPersistenceTarget({ ...base, CRISPUS_ISOLATED_DATABASE_URL: base.CRISPUS_ISOLATED_DATABASE_URL.replace("127.0.0.1", "db.example.com") }), { ok: false, code: "NON_LOOPBACK_HOST" });
  assert.deepEqual(checkIsolatedPersistenceTarget({ ...base, DATABASE_URL: base.CRISPUS_ISOLATED_DATABASE_URL }), { ok: false, code: "PRODUCTION_URL_REUSE" });
});
