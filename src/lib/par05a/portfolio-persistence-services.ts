import { PORTFOLIO_TEMPLATES } from "../product/portfolio-templates.ts";
import { APPEARANCE_PRESETS, PERFORMANCE_PROFILES, type AppearancePresetId, type PerformanceProfile } from "../product/appearance.ts";
import type { PortfolioSectionId } from "../product/portfolio-templates.ts";

export const PORTFOLIO_CONTENT_SECTIONS = ["identity", "story", "education", "career", "skills", "projects", "achievements", "publications", "community", "media", "services", "recommendations", "timeline", "contact", "custom", "insights", "testimonials"] as const;
const SECTION_SET: ReadonlySet<string> = new Set(PORTFOLIO_CONTENT_SECTIONS);
const TEMPLATE_IDS: ReadonlySet<string> = new Set(PORTFOLIO_TEMPLATES.map((item) => item.id));
const MAX_PORTFOLIO_JSON_BYTES = 1_000_000;

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type PortfolioContentDocument = { version: 1; templateId: string; sectionOrder: PortfolioSectionId[]; sectionVisibility: Partial<Record<PortfolioSectionId, boolean>>; content: Record<string, JsonValue>; presentation: Record<string, JsonValue> };
export type PortfolioDraft = { id: string; ownerAccountId: string; version: number; document: PortfolioContentDocument; updatedAt: Date };
export type PortfolioSnapshot = { ownerAccountId: string; version: number; slug: string; visibility: "PUBLIC" | "PRIVATE" | "UNLISTED"; document: PortfolioContentDocument; publishedAt: Date | null };
export type PortfolioRevision = { id: string; ownerAccountId: string; version: number; createdAt: Date; document: PortfolioContentDocument; slug: string; visibility: "PUBLIC" | "PRIVATE" | "UNLISTED" };
export interface PortfolioPersistenceTransaction {
  draft(ownerAccountId: string): Promise<PortfolioDraft | null>;
  createDraft(draft: PortfolioDraft): Promise<void>;
  updateDraft(ownerAccountId: string, expectedVersion: number, next: PortfolioDraft): Promise<boolean>;
  snapshot(ownerAccountId: string): Promise<PortfolioSnapshot | null>;
  publishedByIdempotencyKey(ownerAccountId: string, idempotencyKey: string): Promise<PortfolioSnapshot | null>;
  createRevision(revision: PortfolioRevision): Promise<void>;
  publish(ownerAccountId: string, expectedSnapshotVersion: number, snapshot: PortfolioSnapshot, idempotencyKey: string): Promise<boolean>;
  revisions(ownerAccountId: string, limit: number): Promise<PortfolioRevision[]>;
}
export interface PortfolioPersistence { transaction<T>(ownerAccountId: string, work: (tx: PortfolioPersistenceTransaction) => Promise<T>): Promise<T> }
export interface MediaReferenceVerifier { ownsPortfolioMedia(ownerAccountId: string, reference: string): Promise<boolean> }
export type PortfolioServiceResult<T> = { ok: true; value: T } | { ok: false; code: "INVALID" | "NOT_FOUND" | "VERSION_CONFLICT" | "MEDIA_NOT_OWNED" | "UNKNOWN_TEMPLATE" | "NOT_PUBLISHABLE" | "PERSISTENCE_CONFLICT" };

function safeJson(value: unknown, depth = 0): value is JsonValue {
  if (depth > 16) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 50_000;
  if (Array.isArray(value)) return value.length <= 2000 && value.every((item) => safeJson(item, depth + 1));
  if (typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length <= 500 && Object.entries(record).every(([key, item]) => key !== "__proto__" && key !== "prototype" && key !== "constructor" && key.length <= 120 && safeJson(item, depth + 1));
}

export function validatePortfolioDocument(value: unknown): value is PortfolioContentDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const doc = value as Partial<PortfolioContentDocument>;
  if (doc.version !== 1 || typeof doc.templateId !== "string" || !TEMPLATE_IDS.has(doc.templateId) || !Array.isArray(doc.sectionOrder) || !doc.sectionVisibility || !doc.content || !doc.presentation) return false;
  if (!doc.sectionOrder.every((section) => SECTION_SET.has(section)) || new Set(doc.sectionOrder).size !== doc.sectionOrder.length) return false;
  if (!Object.entries(doc.sectionVisibility).every(([section, visible]) => SECTION_SET.has(section) && typeof visible === "boolean")) return false;
  if (!safeJson(doc.content) || !safeJson(doc.presentation)) return false;
  return Buffer.byteLength(JSON.stringify(doc), "utf8") <= MAX_PORTFOLIO_JSON_BYTES;
}

async function validateMediaReferences(ownerAccountId: string, document: PortfolioContentDocument, verifier: MediaReferenceVerifier): Promise<boolean> {
  const seen = new Set<string>();
  const visit = async (value: JsonValue, key = ""): Promise<boolean> => {
    if (typeof value === "string") {
      if (/^(?:storage|media):\/\//i.test(value) || /(?:image|media|cover|thumbnail|avatar|photo|background)/i.test(key)) {
        if (seen.has(value)) return true;
        seen.add(value);
        return verifier.ownsPortfolioMedia(ownerAccountId, value);
      }
      return true;
    }
    if (Array.isArray(value)) { for (const item of value) if (!(await visit(item, key))) return false; return true; }
    if (value && typeof value === "object") { for (const [childKey, item] of Object.entries(value)) if (!(await visit(item, childKey))) return false; }
    return true;
  };
  return visit({ content: document.content, presentation: document.presentation });
}

export async function savePortfolioDraft(input: { persistence: PortfolioPersistence; media: MediaReferenceVerifier; ownerAccountId: string; expectedVersion: number | null; draftId: string; document: PortfolioContentDocument; now?: Date }): Promise<PortfolioServiceResult<PortfolioDraft>> {
  if (!input.ownerAccountId.trim() || !input.draftId.trim() || (input.expectedVersion !== null && (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1)) || !validatePortfolioDocument(input.document)) return { ok: false, code: "INVALID" };
  if (!(await validateMediaReferences(input.ownerAccountId, input.document, input.media))) return { ok: false, code: "MEDIA_NOT_OWNED" };
  return input.persistence.transaction(input.ownerAccountId, async (tx) => {
    const current = await tx.draft(input.ownerAccountId);
    const next: PortfolioDraft = { id: current?.id ?? input.draftId, ownerAccountId: input.ownerAccountId, version: (current?.version ?? 0) + 1, document: structuredClone(input.document), updatedAt: input.now ?? new Date() };
    if (!current) {
      if (input.expectedVersion !== null) return { ok: false, code: "VERSION_CONFLICT" };
      await tx.createDraft(next);
      return { ok: true, value: next };
    }
    if (input.expectedVersion !== current.version) return { ok: false, code: "VERSION_CONFLICT" };
    if (!(await tx.updateDraft(input.ownerAccountId, current.version, next))) return { ok: false, code: "PERSISTENCE_CONFLICT" };
    return { ok: true, value: next };
  });
}

export async function getPortfolioDraft(persistence: PortfolioPersistence, ownerAccountId: string): Promise<PortfolioDraft | null> {
  if (!ownerAccountId.trim()) return null;
  return persistence.transaction(ownerAccountId, (tx) => tx.draft(ownerAccountId));
}

export async function previewPortfolioDraft(persistence: PortfolioPersistence, media: MediaReferenceVerifier, ownerAccountId: string): Promise<PortfolioServiceResult<PortfolioContentDocument>> {
  const draft = await getPortfolioDraft(persistence, ownerAccountId);
  if (!draft) return { ok: false, code: "NOT_FOUND" };
  if (!validatePortfolioDocument(draft.document)) return { ok: false, code: "INVALID" };
  if (!(await validateMediaReferences(ownerAccountId, draft.document, media))) return { ok: false, code: "MEDIA_NOT_OWNED" };
  return { ok: true, value: structuredClone(draft.document) };
}

export async function publishPortfolioDraft(input: { persistence: PortfolioPersistence; media: MediaReferenceVerifier; ownerAccountId: string; expectedDraftVersion: number; expectedSnapshotVersion: number; idempotencyKey: string; slug: string; visibility: PortfolioSnapshot["visibility"]; now?: Date }): Promise<PortfolioServiceResult<PortfolioSnapshot>> {
  if (!input.ownerAccountId.trim() || !input.idempotencyKey.trim() || !Number.isSafeInteger(input.expectedDraftVersion) || input.expectedDraftVersion < 1 || !Number.isSafeInteger(input.expectedSnapshotVersion) || input.expectedSnapshotVersion < 0 || !/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(input.slug)) return { ok: false, code: "INVALID" };
  return input.persistence.transaction(input.ownerAccountId, async (tx) => {
    const replay = await tx.publishedByIdempotencyKey(input.ownerAccountId, input.idempotencyKey);
    if (replay) return { ok: true, value: replay };
    const draft = await tx.draft(input.ownerAccountId);
    if (!draft) return { ok: false, code: "NOT_FOUND" };
    if (draft.version !== input.expectedDraftVersion) return { ok: false, code: "VERSION_CONFLICT" };
    if (!validatePortfolioDocument(draft.document)) return { ok: false, code: "INVALID" };
    if (!(await validateMediaReferences(input.ownerAccountId, draft.document, input.media))) return { ok: false, code: "MEDIA_NOT_OWNED" };
    const current = await tx.snapshot(input.ownerAccountId);
    if ((current?.version ?? 0) !== input.expectedSnapshotVersion) return { ok: false, code: "VERSION_CONFLICT" };
    const identity = draft.document.content.identity;
    if (!identity || typeof identity !== "object" || Array.isArray(identity) ||
      !["name", "title", "bio", "location"].every((key) => typeof identity[key] === "string" && identity[key].trim().length > 0)) return { ok: false, code: "NOT_PUBLISHABLE" };
    const at = input.now ?? new Date();
    const snapshot: PortfolioSnapshot = { ownerAccountId: input.ownerAccountId, version: (current?.version ?? 0) + 1, slug: current?.slug ?? input.slug, visibility: input.visibility, document: structuredClone(draft.document), publishedAt: at };
    if (!(await tx.publish(input.ownerAccountId, input.expectedSnapshotVersion, snapshot, input.idempotencyKey))) return { ok: false, code: "PERSISTENCE_CONFLICT" };
    if (current?.publishedAt) await tx.createRevision({ id: `${input.idempotencyKey}:revision`, ownerAccountId: input.ownerAccountId, version: current.version, createdAt: current.publishedAt, document: structuredClone(current.document), slug: current.slug, visibility: current.visibility });
    return { ok: true, value: snapshot };
  });
}

export async function listPortfolioRevisions(persistence: PortfolioPersistence, ownerAccountId: string, now = new Date()): Promise<PortfolioRevision[]> {
  const eligible = await persistence.transaction(ownerAccountId, (tx) => tx.revisions(ownerAccountId, 20));
  const boundary = now.getTime() - 90 * 24 * 60 * 60_000;
  return eligible.filter((revision) => revision.createdAt.getTime() >= boundary).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 20);
}

export async function restorePortfolioRevisionAsDraft(input: { persistence: PortfolioPersistence; media: MediaReferenceVerifier; ownerAccountId: string; revisionId: string; expectedDraftVersion: number | null; nextDraftId: string; now?: Date }): Promise<PortfolioServiceResult<PortfolioDraft>> {
  const revisions = await input.persistence.transaction(input.ownerAccountId, (tx) => tx.revisions(input.ownerAccountId, 20));
  const revision = revisions.find((item) => item.id === input.revisionId);
  if (!revision || revision.createdAt.getTime() < (input.now ?? new Date()).getTime() - 90 * 24 * 60 * 60_000) return { ok: false, code: "NOT_FOUND" };
  return savePortfolioDraft({ persistence: input.persistence, media: input.media, ownerAccountId: input.ownerAccountId, expectedVersion: input.expectedDraftVersion, draftId: input.nextDraftId, document: revision.document, now: input.now });
}

export type AppearanceScope = "GLOBAL_WELCOME" | "GLOBAL_DASHBOARD" | "GLOBAL_PORTFOLIO" | "PERSONAL_DASHBOARD" | "PERSONAL_PORTFOLIO";
export type AppearancePreference = { scope: AppearanceScope; ownerAccountId: string | null; presetId: AppearancePresetId; colorMode: "light" | "dark" | "sepia"; performanceProfile: PerformanceProfile; version: number; updatedAt: Date };
export interface AppearancePreferenceRepository {
  get(scope: AppearanceScope, ownerAccountId: string | null): Promise<AppearancePreference | null>;
  compareAndSet(scope: AppearanceScope, ownerAccountId: string | null, expectedVersion: number, next: AppearancePreference): Promise<boolean>;
  deleteIfVersion(scope: AppearanceScope, ownerAccountId: string, expectedVersion: number): Promise<boolean>;
}
export type AppearanceSyncResult = { ok: true; preference: AppearancePreference; inherited: boolean } | { ok: false; code: "INVALID" | "CONFLICT" | "NOT_FOUND" };
export async function resolveAppearancePreference(repo: AppearancePreferenceRepository, scope: "PERSONAL_DASHBOARD" | "PERSONAL_PORTFOLIO", ownerAccountId: string): Promise<AppearanceSyncResult> {
  if (!ownerAccountId.trim()) return { ok: false, code: "INVALID" };
  const local = await repo.get(scope, ownerAccountId);
  if (local) return { ok: true, preference: local, inherited: false };
  const globalScope = scope === "PERSONAL_DASHBOARD" ? "GLOBAL_DASHBOARD" : "GLOBAL_PORTFOLIO";
  const global = await repo.get(globalScope, null);
  if (!global) return { ok: false, code: "NOT_FOUND" };
  return { ok: true, inherited: true, preference: { ...global, scope, ownerAccountId } };
}
export async function setAppearancePreference(repo: AppearancePreferenceRepository, input: { scope: AppearanceScope; ownerAccountId: string | null; expectedVersion: number; presetId: string; colorMode: string; performanceProfile: string; now?: Date }): Promise<AppearanceSyncResult> {
  if ((input.scope.startsWith("PERSONAL_") && !input.ownerAccountId?.trim()) || (input.scope.startsWith("GLOBAL_") && input.ownerAccountId !== null) || !APPEARANCE_PRESETS.some((preset) => preset.id === input.presetId) || !["light", "dark", "sepia"].includes(input.colorMode) || !Object.hasOwn(PERFORMANCE_PROFILES, input.performanceProfile) || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) return { ok: false, code: "INVALID" };
  const current = await repo.get(input.scope, input.ownerAccountId);
  if ((current?.version ?? 0) !== input.expectedVersion) return { ok: false, code: "CONFLICT" };
  const next: AppearancePreference = { scope: input.scope, ownerAccountId: input.ownerAccountId, presetId: input.presetId as AppearancePresetId, colorMode: input.colorMode as AppearancePreference["colorMode"], performanceProfile: input.performanceProfile as PerformanceProfile, version: input.expectedVersion + 1, updatedAt: input.now ?? new Date() };
  if (!(await repo.compareAndSet(input.scope, input.ownerAccountId, input.expectedVersion, next))) return { ok: false, code: "CONFLICT" };
  return { ok: true, preference: next, inherited: false };
}
export async function resetAppearanceToInherited(repo: AppearancePreferenceRepository, scope: "PERSONAL_DASHBOARD" | "PERSONAL_PORTFOLIO", ownerAccountId: string, expectedVersion: number): Promise<boolean> {
  const current = await repo.get(scope, ownerAccountId);
  if (!current || current.version !== expectedVersion) return false;
  return repo.deleteIfVersion(scope, ownerAccountId, expectedVersion);
}

export function publicPortfolioProjection<T extends Record<string, unknown>>(source: T, allowedFields: readonly (keyof T)[]): Partial<T> {
  const output: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (typeof field === "string" && !/(password|secret|token|credential|vault|private.?key|recovery|mfa|draft|revision)/i.test(field) && Object.hasOwn(source, field)) output[field] = source[field];
  }
  return output as Partial<T>;
}
