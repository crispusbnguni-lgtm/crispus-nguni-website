import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/display-studio-preferences") {
      return {
        url: new URL("../src/lib/display-studio-preferences.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { createDisplayStudioDefaultsLoader } = await import(
  "../src/lib/product/display-studio-defaults-client.ts"
);

const response = (preferences, configured = true) => ({
  ok: true,
  async json() { return { preferences, configured }; },
});

test("concurrent consumers and immediate remounts share the bounded global request", async () => {
  let calls = 0;
  let release;
  const loader = createDisplayStudioDefaultsLoader(() => {
    calls += 1;
    return new Promise((resolve) => { release = resolve; });
  });

  const first = loader.load();
  const second = loader.load();
  assert.equal(calls, 1);
  release(response({ readingWidth: "wide", privateToken: "ignored" }));
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, b);
  assert.equal(a.preferences.readingWidth, "wide");
  assert.equal("privateToken" in a.preferences, false);
  assert.equal((await loader.load()).configured, true);
  assert.equal(calls, 1);
});

test("a defaults-updated event can force one shared refresh", async () => {
  let calls = 0;
  let release;
  const loader = createDisplayStudioDefaultsLoader(() => {
    calls += 1;
    return new Promise((resolve) => { release = resolve; });
  });

  const initial = loader.load();
  release(response({ glassLevel: 0.4 }));
  await initial;
  const refreshA = loader.refresh();
  const refreshB = loader.refresh();
  assert.equal(calls, 2);
  release(response({ glassLevel: 0.8 }));
  const [a, b] = await Promise.all([refreshA, refreshB]);
  assert.deepEqual(a, b);
  assert.equal(a.preferences.glassLevel, 0.8);
});

test("failed loads are not cached and can be retried", async () => {
  let calls = 0;
  const loader = createDisplayStudioDefaultsLoader(async () => {
    calls += 1;
    if (calls === 1) return { ok: false, async json() { return {}; } };
    return response({ reduceMotion: true });
  });

  await assert.rejects(loader.load(), /unavailable/);
  const result = await loader.load();
  assert.equal(result.preferences.reduceMotion, true);
  assert.equal(calls, 2);
});
