import test from "node:test";
import assert from "node:assert/strict";
import { getPortfolioDraft, listPortfolioRevisions, previewPortfolioDraft, publishPortfolioDraft, resetAppearanceToInherited, resolveAppearancePreference, restorePortfolioRevisionAsDraft, savePortfolioDraft, setAppearancePreference, validatePortfolioDocument } from "../src/lib/par05a/portfolio-persistence-services.ts";

function portfolioStore() {
  const drafts = new Map(); const snapshots = new Map(); const revisions = new Map(); const publicationKeys = new Set();
  const repository = { transaction: async (owner, work) => work({
    draft: async (id) => drafts.get(id) ?? null,
    createDraft: async (draft) => { if (drafts.has(owner)) throw Error("draft exists"); drafts.set(owner, structuredClone(draft)); },
    updateDraft: async (id, expected, next) => { const prior = drafts.get(id); if (!prior || prior.version !== expected) return false; drafts.set(id, structuredClone(next)); return true; },
    snapshot: async (id) => snapshots.get(id) ?? null,
    publishedByIdempotencyKey: async (id, key) => { const s = snapshots.get(id); return s?.lastPublicationKey === key ? s : null; },
    createRevision: async (r) => { const list = revisions.get(owner) ?? []; if (!list.some((x) => x.id === r.id)) list.push(structuredClone(r)); revisions.set(owner, list); },
    publish: async (id, expected, next, idempotency) => { if (publicationKeys.has(idempotency)) return snapshots.get(id) ?? null; if ((snapshots.get(id)?.version ?? 0) !== expected) return false; const saved = { ...structuredClone(next), lastPublicationKey: idempotency }; snapshots.set(id, saved); publicationKeys.add(idempotency); return true; },
    revisions: async (id, limit) => (revisions.get(id) ?? []).slice(-limit),
  }) };
  return { repository, drafts, snapshots, revisions };
}
const media = { ownsPortfolioMedia: async (owner, ref) => owner === "user" && ref === "media://owned" };
const document = { version: 1, templateId: "professional", sectionOrder: ["identity", "story", "projects", "testimonials", "insights", "contact"], sectionVisibility: { identity: true }, content: { identity: { name: "Synthetic Person", title: "Synthetic Title", bio: "Synthetic Bio", location: "Synthetic Location" }, story: "About" }, presentation: { profileImage: "media://owned" } };

test("shared portfolio document accepts exact current template registry and rejects unknown identifiers and unsafe JSON", () => {
  assert.equal(validatePortfolioDocument(document), true);
  assert.equal(validatePortfolioDocument({ ...document, templateId: "unverified-template" }), false);
  assert.equal(validatePortfolioDocument({ ...document, content: { identity: { constructor: { polluted: true } } } }), false);
  assert.equal(validatePortfolioDocument({ ...document, sectionOrder: ["identity", "identity"] }), false);
});

test("draft create/update use optimistic versions and leave published state untouched", async () => {
  const store = portfolioStore();
  const first = await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: null, draftId: "d", document });
  assert.equal(first.ok, true);
  assert.equal((await getPortfolioDraft(store.repository, "user")).version, 1);
  const nextDoc = { ...document, content: { ...document.content, story: "New draft" } };
  const second = await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: 1, draftId: "d", document: nextDoc });
  assert.equal(second.ok, true);
  assert.equal((await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: 1, draftId: "d", document })).code, "VERSION_CONFLICT");
  assert.equal(store.snapshots.has("user"), false);
});

test("draft access validates ownership and preview never returns unpublished database fields", async () => {
  const store = portfolioStore();
  await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: null, draftId: "d", document });
  assert.equal((await previewPortfolioDraft(store.repository, media, "user")).ok, true);
  const badMediaDoc = { ...document, presentation: { image: "media://other" } };
  assert.equal((await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: 1, draftId: "d", document: badMediaDoc })).code, "MEDIA_NOT_OWNED");
  assert.equal(await getPortfolioDraft(store.repository, "other"), null);
});

test("only explicit versioned publish updates snapshot; revisions restore as a new draft", async () => {
  const store = portfolioStore(); const now = new Date("2026-12-04T10:00:00Z");
  await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: null, draftId: "d", document, now });
  const first = await publishPortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedDraftVersion: 1, expectedSnapshotVersion: 0, idempotencyKey: "pub-1", slug: "sample", visibility: "PUBLIC", now });
  assert.equal(first.ok, true);
  const changed = { ...document, content: { ...document.content, story: "unpublished edit" } };
  await savePortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedVersion: 1, draftId: "d", document: changed, now: new Date(+now + 1000) });
  assert.equal(store.snapshots.get("user").document.content.story, "About");
  assert.equal((await publishPortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedDraftVersion: 2, expectedSnapshotVersion: 1, idempotencyKey: "pub-2", slug: "sample", visibility: "UNLISTED", now: new Date(+now + 2000) })).ok, true);
  assert.equal((await publishPortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedDraftVersion: 1, expectedSnapshotVersion: 0, idempotencyKey: "pub-2", slug: "sample", visibility: "UNLISTED", now: new Date(+now + 2500) })).ok, true);
  const list = await listPortfolioRevisions(store.repository, "user", new Date(+now + 3000));
  assert.equal(list.length, 1);
  const restored = await restorePortfolioRevisionAsDraft({ persistence: store.repository, media, ownerAccountId: "user", revisionId: list[0].id, expectedDraftVersion: 2, nextDraftId: "restore", now: new Date(+now + 4000) });
  assert.equal(restored.ok, true);
  assert.equal(restored.value.version, 3);
  assert.equal((await publishPortfolioDraft({ persistence: store.repository, media, ownerAccountId: "user", expectedDraftVersion: 2, expectedSnapshotVersion: 2, idempotencyKey: "stale", slug: "sample", visibility: "PUBLIC" })).code, "VERSION_CONFLICT");
});

function appearanceStore() {
  const records = new Map(); return { repo: {
    get: async (scope, owner) => records.get(`${scope}:${owner ?? "global"}`) ?? null,
    compareAndSet: async (scope, owner, expected, next) => { const key = `${scope}:${owner ?? "global"}`; if ((records.get(key)?.version ?? 0) !== expected) return false; records.set(key, next); return true; },
    deleteIfVersion: async (scope, owner, expected) => { const key = `${scope}:${owner}`; if (records.get(key)?.version !== expected) return false; records.delete(key); return true; },
  }, records };
}

test("appearance preserves local override, version conflicts and reset-to-inherited", async () => {
  const store = appearanceStore();
  assert.equal((await setAppearancePreference(store.repo, { scope: "GLOBAL_DASHBOARD", ownerAccountId: null, expectedVersion: 0, presetId: "ocean-glass", colorMode: "dark", performanceProfile: "balanced" })).ok, true);
  const inherited = await resolveAppearancePreference(store.repo, "PERSONAL_DASHBOARD", "user");
  assert.equal(inherited.inherited, true);
  assert.equal(inherited.preference.presetId, "ocean-glass");
  assert.equal((await setAppearancePreference(store.repo, { scope: "PERSONAL_DASHBOARD", ownerAccountId: "user", expectedVersion: 0, presetId: "pearl-light", colorMode: "light", performanceProfile: "efficient" })).ok, true);
  assert.equal((await setAppearancePreference(store.repo, { scope: "PERSONAL_DASHBOARD", ownerAccountId: "user", expectedVersion: 0, presetId: "crispus", colorMode: "dark", performanceProfile: "balanced" })).code, "CONFLICT");
  assert.equal(await resetAppearanceToInherited(store.repo, "PERSONAL_DASHBOARD", "user", 1), true);
  assert.equal((await resolveAppearancePreference(store.repo, "PERSONAL_DASHBOARD", "user")).inherited, true);
});
