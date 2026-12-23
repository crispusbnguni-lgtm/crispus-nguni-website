import test from "node:test";
import assert from "node:assert/strict";
import { parseGreetingPreferences } from "../src/lib/greeting-preference-contract.ts";

test("greeting preference contract preserves personal messages and occasions", () => {
  const result = parseGreetingPreferences({ automatic: true, useName: false, locale: "sw", timezone: "Africa/Nairobi",
    messages: { morning: "Habari" }, occasionMessages: { birthday: "Heri!" }, enabledEvents: ["a", "a"],
    enabledKinds: ["tasks", "unknown"], configuredOccasions: [{ id: "one", kind: "birthday", date: "2027-01-01", message: "Heri", enabled: true }] });
  assert.equal(result.locale, "sw");
  assert.equal(result.messages.morning, "Habari");
  assert.equal(result.occasionMessages.birthday, "Heri!");
  assert.deepEqual(result.enabledEvents, ["a"]);
  assert.deepEqual(result.enabledKinds, ["tasks"]);
  assert.equal(result.configuredOccasions.length, 1);
});
test("greeting preference contract rejects invalid payloads and timezone", () => {
  assert.equal(parseGreetingPreferences(null), null);
  assert.equal(parseGreetingPreferences({ automatic: true }), null);
  assert.equal(parseGreetingPreferences({ automatic: true, useName: true, enabledEvents: [], timezone: "Invalid/Zone" }), null);
});
