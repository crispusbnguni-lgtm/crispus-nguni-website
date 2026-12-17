import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const databaseUrl = process.env.CRISPUS_ISOLATED_TEST_DATABASE_URL;

test(
  "PrismaPg advisory locks serialize matching keys and release at transaction end",
  { skip: !databaseUrl },
  async () => {
    const [{ PrismaClient }, { PrismaPg }] = await Promise.all([
      import("@prisma/client"),
      import("@prisma/adapter-pg"),
    ]);
    const client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl, max: 4 }),
    });

    const delay = (milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds));
    const withTimeout = (promise, milliseconds = 2_000) =>
      Promise.race([
        promise,
        delay(milliseconds).then(() => {
          throw new Error(`Operation did not finish within ${milliseconds}ms`);
        }),
      ]);
    const acquire = (tx, key) =>
      tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const acquirePair = (tx, key) =>
      tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('crispus-dbv07'), hashtext(${key}))`;
    const gate = () => {
      let release;
      return {
        promise: new Promise((resolve) => {
          release = resolve;
        }),
        release: () => release(),
      };
    };
    const keys = Array.from({ length: 5 }, () => randomUUID());

    try {
      // Same key: the second transaction must wait for the first one to end.
      const firstHasLock = gate();
      const releaseFirst = gate();
      let secondHasLock = false;
      const first = client.$transaction(async (tx) => {
        await acquire(tx, keys[0]);
        firstHasLock.release();
        await releaseFirst.promise;
      });
      await withTimeout(firstHasLock.promise);
      const second = client.$transaction(async (tx) => {
        await acquire(tx, keys[0]);
        secondHasLock = true;
      });
      await delay(150);
      assert.equal(secondHasLock, false, "same-key transaction should block");
      releaseFirst.release();
      await withTimeout(Promise.all([first, second]));
      assert.equal(secondHasLock, true);

      // The CRM uses the two-integer advisory-lock overload.
      await withTimeout(
        client.$transaction((tx) => acquirePair(tx, keys[4])),
      );

      // Different keys: an unrelated operation must not wait on the first lock.
      const holdDifferent = gate();
      const releaseDifferent = gate();
      const holding = client.$transaction(async (tx) => {
        await acquire(tx, keys[1]);
        holdDifferent.release();
        await releaseDifferent.promise;
      });
      await withTimeout(holdDifferent.promise);
      await withTimeout(
        client.$transaction((tx) => acquire(tx, keys[2])),
      );
      releaseDifferent.release();
      await withTimeout(holding);

      // Commit releases the lock for a subsequent transaction.
      await withTimeout(
        client.$transaction((tx) => acquire(tx, keys[3])),
      );
      await withTimeout(
        client.$transaction((tx) => acquire(tx, keys[3])),
      );

      // Rollback after lock acquisition must also release it.
      await assert.rejects(
        client.$transaction(async (tx) => {
          await acquire(tx, keys[3]);
          throw new Error("synthetic rollback");
        }),
        /synthetic rollback/,
      );
      await withTimeout(
        client.$transaction((tx) => acquire(tx, keys[3])),
      );
    } finally {
      await client.$disconnect();
    }
  },
);
