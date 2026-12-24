import test from "node:test";
import assert from "node:assert/strict";
import { applyPublishedSnapshot, snapshotSection, publishedInsight } from "../src/lib/portfolio-published-snapshot.ts";
test("published projections replace draft data and strip private fields", () => {
  const result = applyPublishedSnapshot({ name: "Owner", publishedSnapshot: { education: [{ id: "e", institution: "Live", startDate: "2024-01-01T00:00:00", privateNote: "secret" }] }, education: [{ institution: "Draft" }] });
  assert.equal(result.education[0].institution, "Live");
  assert.equal(result.education[0].startDate.toISOString(), "2024-01-01T00:00:00.000Z");
  assert.equal(result.education[0].privateNote, undefined);
  assert.equal(result.publishedSnapshot, undefined);
});
test("missing snapshots fail closed and insight bodies stay out of cards", () => {
  assert.deepEqual(snapshotSection(null, "skills"), []);
  const snapshot = { insights: [{ slug: "post", title: "Title", content: "Body", published: true }] };
  assert.equal(snapshotSection(snapshot, "insights")[0].content, undefined);
  assert.equal(publishedInsight(snapshot, "post").content, "Body");
  assert.equal(publishedInsight(snapshot, "other"), null);
});
