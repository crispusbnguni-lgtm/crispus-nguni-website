import test from "node:test";
import assert from "node:assert/strict";
import { notificationCategoryLabel, notificationMessagePreview } from "../src/lib/product/notification-presentation.ts";

test("notification category labels safely normalize unknown contract values", () => {
  assert.equal(notificationCategoryLabel("new_lead-alert"), "New Lead Alert");
  assert.equal(notificationCategoryLabel("<script>"), "Script");
  assert.equal(notificationCategoryLabel("   "), "Notification");
  assert.ok(notificationCategoryLabel("x".repeat(100)).length <= 64);
});

test("sensitive notification message can be hidden and revealed on request", () => {
  assert.equal(notificationMessagePreview("Private consultation details", true), "Message preview hidden");
  assert.equal(notificationMessagePreview("Private consultation details", false), "Private consultation details");
});
