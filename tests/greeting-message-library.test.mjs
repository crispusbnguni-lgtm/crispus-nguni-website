import test from "node:test";
import assert from "node:assert/strict";
import { greetingMessageKinds, greetingTemplates, formatGreetingTemplate, readGreetingMessageOverrides } from "../src/lib/greeting-message-library.ts";
import { resolveContextualGreeting, greetingPreferenceStorageKey } from "../src/lib/contextual-personalization.ts";

test("each occasion has distinct English and Kiswahili options", () => {
  for (const kind of greetingMessageKinds) for (const locale of ["en", "sw"]) {
    const messages = greetingTemplates(locale, kind);
    assert.equal(messages.length, 2);
    assert.notEqual(messages[0], messages[1]);
    assert.ok(messages.every(message => message.length <= 120));
  }
});
test("stored overrides are bounded and restricted to known occasions", () => {
  assert.deepEqual(readGreetingMessageOverrides(null), {});
  assert.deepEqual(readGreetingMessageOverrides({ birthday: "a".repeat(200), unknown: "x", rest: 9 }), { birthday: "a".repeat(120) });
  assert.equal(formatGreetingTemplate("Well done, {title}", "<Math>"), "Well done, <Math>");
  assert.equal(formatGreetingTemplate("{title} {unknown}"), "… {unknown}");
});
test("event overrides require enabled verified occasions and preserve personal messages", () => {
  const now = new Date("2026-12-23T10:00:00Z");
  const event = { id: "e", kind: "achievement", title: "Calculus", message: "Recorded", startsAt: "2026-12-23T09:00:00Z", endsAt: "2026-12-23T11:00:00Z", enabled: true, verified: true, personal: false };
  const preferences = { automatic: true, useName: false, enabledEvents: ["e"], occasionMessages: { achievement: "Well done on {title}" } };
  assert.equal(resolveContextualGreeting({ now, preferences, occasions: [event] }).message, "Well done on Calculus");
  assert.equal(resolveContextualGreeting({ now, preferences, occasions: [{ ...event, personal: true }] }).message, "Recorded");
  assert.equal(resolveContextualGreeting({ now, preferences: { ...preferences, automatic: false }, occasions: [event] }).event, undefined);
  assert.equal(resolveContextualGreeting({ now, preferences: { ...preferences, enabledEvents: [] }, occasions: [event] }).event, undefined);
  assert.notEqual(greetingPreferenceStorageKey("a"), greetingPreferenceStorageKey("b"));
});
