import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadPrismaModule(connectionString) {
  const sourcePath = path.resolve("src/lib/prisma.ts");
  const source = fs.readFileSync(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const captured = { adapterOptions: null, clientOptions: null };
  const moduleObject = { exports: {} };
  const processForModule = {
    env: { DATABASE_URL: connectionString, NODE_ENV: "production" },
    cwd: () => "/app",
  };
  const requireForModule = (specifier) => {
    if (specifier === "node:fs") {
      return { readFileSync: () => "test-ca-certificate" };
    }
    if (specifier === "node:path") {
      return { resolve: (...parts) => parts.join("/") };
    }
    if (specifier === "@prisma/client") {
      return {
        PrismaClient: class {
          constructor(options) {
            captured.clientOptions = options;
          }
        },
      };
    }
    if (specifier === "@prisma/adapter-pg") {
      return {
        PrismaPg: class {
          constructor(options) {
            captured.adapterOptions = options;
          }
        },
      };
    }
    throw new Error(`Unexpected import in Prisma module test: ${specifier}`);
  };

  new Function("require", "module", "exports", "process", compiled)(
    requireForModule,
    moduleObject,
    moduleObject.exports,
    processForModule,
  );
  return captured;
}

test("PrismaPg receives the approved Vercel pool and strict TLS options", () => {
  const loaded = loadPrismaModule(
    "postgresql://synthetic:synthetic@localhost:5432/test?sslmode=require&sslrootcert=%2Fignored%2Fca.crt&application_name=crispus-test",
  );

  assert.deepEqual(loaded.adapterOptions, {
    connectionString:
      "postgresql://synthetic:synthetic@localhost:5432/test?application_name=crispus-test",
    ssl: {
      ca: "test-ca-certificate",
      rejectUnauthorized: true,
    },
    max: 2,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
  });
  assert.ok(loaded.clientOptions.adapter);
});
