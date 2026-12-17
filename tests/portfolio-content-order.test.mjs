import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

const asDataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
globalThis.__portfolioOrderTest = {
  lockKeys: [],
  transactionOptions: [],
  committed: 0,
  rolledBack: 0,
  persistedRecords: [],
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: asDataModule("export {};"), shortCircuit: true };
    }
    if (specifier === "@prisma/client") {
      return {
        url: asDataModule(`export const Prisma = { TransactionIsolationLevel: { ReadCommitted: "ReadCommitted" } };`),
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/prisma") {
      return {
        url: asDataModule([
          "const queues = new Map();",
          "async function acquire(key) {",
          "  const previous = queues.get(key) ?? Promise.resolve();",
          "  let release;",
          "  const gate = new Promise((resolve) => { release = resolve; });",
          "  const tail = previous.then(() => gate);",
          "  queues.set(key, tail);",
          "  await previous;",
          "  return () => { release(); if (queues.get(key) === tail) queues.delete(key); };",
          "}",
          "export const prisma = {",
          "  async $transaction(operation, options) {",
          "    const state = globalThis.__portfolioOrderTest;",
          "    state.transactionOptions.push(options);",
          "    let unlock = null;",
          "    const pendingRecords = [];",
          "    const tx = { async $executeRaw(strings, ...values) {",
          "      const sql = strings.join(\"?\");",
          "      if (!sql.includes(\"pg_advisory_xact_lock\")) throw new Error(\"Unexpected raw SQL\");",
          "      const key = String(values[0]);",
          "      state.lockKeys.push(key);",
          "      unlock = await acquire(key);",
          "      return 1;",
          "    }, __record(record) { pendingRecords.push(record); } };",
          "    try { const result = await operation(tx); state.persistedRecords.push(...pendingRecords); state.committed += 1; return result; }",
          "    catch (error) { state.rolledBack += 1; throw error; }",
          "    finally { unlock?.(); }",
          "  },",
          "};",
        ].join("\n")),
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { withPortfolioContentOrder } = await import("../src/lib/portfolio-content-order.ts");

test.beforeEach(() => {
  globalThis.__portfolioOrderTest = {
    lockKeys: [],
    transactionOptions: [],
    committed: 0,
    rolledBack: 0,
    persistedRecords: [],
  };
});

test("concurrent order allocations serialize per portfolio and content model", async () => {
  const assigned = [];
  await Promise.all(Array.from({ length: 30 }, () =>
    withPortfolioContentOrder("portfolio-a", "project", async () => {
      const next = assigned.length;
      await new Promise((resolve) => setImmediate(resolve));
      assigned.push(next);
      return next;
    }),
  ));
  assert.deepEqual([...assigned].sort((a, b) => a - b), Array.from({ length: 30 }, (_, i) => i));
  assert.equal(new Set(globalThis.__portfolioOrderTest.lockKeys).size, 1);
  assert.equal(globalThis.__portfolioOrderTest.committed, 30);
});

test("different portfolios and content models use independent lock scopes", async () => {
  await Promise.all([
    withPortfolioContentOrder("portfolio-a", "project", async () => "a-project"),
    withPortfolioContentOrder("portfolio-b", "project", async () => "b-project"),
    withPortfolioContentOrder("portfolio-a", "service", async () => "a-service"),
  ]);
  assert.equal(new Set(globalThis.__portfolioOrderTest.lockKeys).size, 3);
});

test("the lock runs inside a bounded read-committed transaction and releases on failure", async () => {
  await assert.rejects(
    withPortfolioContentOrder("portfolio-a", "skill", async (tx) => {
      tx.__record({ value: "must roll back" });
      throw new Error("synthetic transaction failure");
    }),
    /synthetic transaction failure/,
  );
  const options = globalThis.__portfolioOrderTest.transactionOptions[0];
  assert.deepEqual(options, {
    isolationLevel: "ReadCommitted",
    maxWait: 5_000,
    timeout: 10_000,
  });
  assert.equal(globalThis.__portfolioOrderTest.committed, 0);
  assert.equal(globalThis.__portfolioOrderTest.rolledBack, 1);
  assert.deepEqual(globalThis.__portfolioOrderTest.persistedRecords, []);
  const success = await withPortfolioContentOrder("portfolio-a", "skill", async () => "released");
  assert.equal(success, "released");
});

test("intentional identical content submissions are not deduplicated", async () => {
  const entries = [];
  await Promise.all([1, 2].map(() =>
    withPortfolioContentOrder("portfolio-a", "insight", async (tx) => {
      const sortOrder = entries.length;
      const entry = { title: "Repeated title", sortOrder };
      tx.__record(entry);
      entries.push(entry);
    }),
  ));
  assert.deepEqual(entries, [
    { title: "Repeated title", sortOrder: 0 },
    { title: "Repeated title", sortOrder: 1 },
  ]);
  assert.equal(globalThis.__portfolioOrderTest.persistedRecords.length, 2);
});

test("all order creators and mutable sort-order routes share the portfolio lock", () => {
  const cases = [
    ["education", "education"],
    ["experience", "experience"],
    ["insights", "insight"],
    ["projects", "project"],
    ["services", "service"],
    ["skills", "skill"],
    ["testimonials", "testimonial"],
  ];
  for (const [route, scope] of cases) {
    const source = readFileSync(`src/app/api/${route}/route.ts`, "utf8");
    assert.match(source, new RegExp(`withPortfolioContentOrder\\([\\s\\S]{0,180}?"${scope}"`), `${route} create must use its order scope`);
  }
  for (const route of ["education", "experience", "projects", "services", "skills", "testimonials"]) {
    const source = readFileSync(`src/app/api/${route}/route.ts`, "utf8");
    assert.match(source, /withPortfolioContentOrder/, `${route} reorder/order mutation must use the shared lock`);
  }
  const insights = readFileSync("src/app/api/insights/route.ts", "utf8");
  assert.match(insights, /withPortfolioContentOrder/);
});
