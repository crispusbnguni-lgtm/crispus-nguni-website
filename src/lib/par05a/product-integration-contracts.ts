/** Inactive integration payload contracts; none of these types triggers a provider or product action. */

export type MediaQuotaView = {
  committedBytes: number; reservedBytes: number; orphanBytes: number; remainingBytes: number;
  quotaBytes: 52_428_800; overQuota: boolean; replacementHeadroomAvailable: boolean;
  cleanupPending: boolean; outcomeUnknown: boolean; serverVersion: number;
};
export function validateMediaQuotaView(value: unknown): value is MediaQuotaView {
  if (!value || typeof value !== "object") return false;
  const x = value as Record<string, unknown>;
  return ["committedBytes", "reservedBytes", "orphanBytes", "remainingBytes", "serverVersion"].every((k) => Number.isSafeInteger(x[k]) && Number(x[k]) >= 0) &&
    x.quotaBytes === 52_428_800 && ["overQuota", "replacementHeadroomAvailable", "cleanupPending", "outcomeUnknown"].every((k) => typeof x[k] === "boolean") &&
    Number(x.committedBytes) + Number(x.reservedBytes) + Number(x.orphanBytes) + Number(x.remainingBytes) <= 52_428_800;
}

export type DataClassification = "D0" | "D1" | "D2" | "D3" | "D4" | "D5";
export type ActionAuthority = "A0" | "A1" | "A2" | "A3" | "A4" | "A5";
export type RecommendationState = "PROPOSED" | "APPROVED" | "REJECTED" | "EXPIRED" | "ACTION_PREPARED";
export type RecommendationRecord = {
  id: string; modelId: string; modelVersion: string; provenance: string[]; classification: DataClassification;
  actionAuthority: ActionAuthority; state: RecommendationState; userApprovedAt: string | null; expiresAt: string;
};
export function approveRecommendation(input: RecommendationRecord, explicitUserAction: boolean, now = new Date()): RecommendationRecord | null {
  if (!explicitUserAction || input.state !== "PROPOSED" || !input.id.trim() || !input.modelId.trim() || !input.modelVersion.trim() || input.provenance.length === 0 || !Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= now.getTime()) return null;
  return { ...input, state: "APPROVED", userApprovedAt: now.toISOString() };
}
export async function prepareApprovedRecommendationAction<T>(input: { recommendation: RecommendationRecord; now?: Date; revalidateOnServer: () => Promise<{ allowed: boolean; payload: T | null }> }): Promise<{ prepared: false; code: "NOT_APPROVED" | "EXPIRED" | "REVALIDATION_DENIED" } | { prepared: true; recommendationId: string; payload: T }> {
  const now = input.now ?? new Date();
  if (input.recommendation.state !== "APPROVED" || !input.recommendation.userApprovedAt) return { prepared: false, code: "NOT_APPROVED" };
  if (Date.parse(input.recommendation.expiresAt) <= now.getTime()) return { prepared: false, code: "EXPIRED" };
  const checked = await input.revalidateOnServer();
  if (!checked.allowed || checked.payload === null) return { prepared: false, code: "REVALIDATION_DENIED" };
  return { prepared: true, recommendationId: input.recommendation.id, payload: checked.payload };
}

export type NotificationPreferences = { quietStart: string | null; quietEnd: string | null; timezone: string; hideSensitivePreviews: boolean; version: number };
export function validateNotificationPreferences(value: unknown): value is NotificationPreferences {
  if (!value || typeof value !== "object") return false;
  const x = value as Record<string, unknown>;
  const time = (v: unknown) => v === null || (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  return time(x.quietStart) && time(x.quietEnd) && typeof x.timezone === "string" && x.timezone.length > 0 && x.timezone.length <= 64 &&
    typeof x.hideSensitivePreviews === "boolean" && Number.isSafeInteger(x.version) && Number(x.version) >= 0;
}

export type FormulaRunContract = { formulaId: string; formulaVersion: number; inputs: Record<string, number | number[]>; output: number; outputUnit: string; definition: string; assumptions: string[]; provenance: string[]; createdAt: string };
export function validateFormulaRun(value: unknown): value is FormulaRunContract {
  if (!value || typeof value !== "object") return false;
  const x = value as Record<string, unknown>;
  return typeof x.formulaId === "string" && !!x.formulaId && Number.isSafeInteger(x.formulaVersion) && Number(x.formulaVersion) > 0 &&
    !!x.inputs && typeof x.inputs === "object" && Number.isFinite(x.output) && typeof x.outputUnit === "string" && !!x.outputUnit &&
    typeof x.definition === "string" && Array.isArray(x.assumptions) && Array.isArray(x.provenance) && x.provenance.every((p) => typeof p === "string" && p.length > 0) && Number.isFinite(Date.parse(String(x.createdAt)));
}

export type AcademicFlashcard = { id: string; front: string; back: string; deckId: string; ownerAccountId: string; updatedAt: string };
export type FlashcardReviewState = { cardId: string; ownerAccountId: string; dueAt: string; reviewedAt: string | null; selfRating: "AGAIN" | "HARD" | "GOOD" | "EASY" | null; intervalDays: number | null };
export function validateFlashcard(card: AcademicFlashcard): boolean {
  return Boolean(card.id.trim() && card.deckId.trim() && card.ownerAccountId.trim() && card.front.trim() && card.back.trim() && card.front.length <= 10_000 && card.back.length <= 20_000 && Number.isFinite(Date.parse(card.updatedAt)));
}

export type ProductContractFamily = "AUTH" | "ROLE" | "CMS" | "TASK" | "CALENDAR" | "FINANCE" | "NUTRITION" | "CRM" | "ACADEMIC" | "COMPUTATION" | "INTELLIGENCE" | "NOTIFICATION" | "MEDIA" | "PORTFOLIO" | "APPEARANCE" | "AUDIT" | "COMMERCIAL" | "PAYMENT" | "ANALYTICS" | "EXPORT";
export type ProductContractState = "EXISTING_VERIFIED" | "ADDITIVE_INACTIVE" | "RECONCILIATION_REQUIRED";
export type ProductIntegrationContract = { family: ProductContractFamily; version: 1; state: ProductContractState; request: string; response: string; activationGate: string };
export const PAR05A_PRODUCT_CONTRACTS: readonly ProductIntegrationContract[] = [
  { family: "AUTH", version: 1, state: "EXISTING_VERIFIED", request: "Server-resolved authenticated account", response: "Current User projection", activationGate: "Preserve existing authentication and MFA" },
  { family: "ROLE", version: 1, state: "RECONCILIATION_REQUIRED", request: "Trusted actor and exact permission/resource", response: "Allow or explicit denial", activationGate: "Owner-approved permission/resource allowlist and durable schema" },
  { family: "CMS", version: 1, state: "RECONCILIATION_REQUIRED", request: "Existing CMS request contract", response: "Existing CMS response contract", activationGate: "Full route contract review" },
  { family: "TASK", version: 1, state: "RECONCILIATION_REQUIRED", request: "Owner-scoped task mutation", response: "Versioned task state", activationGate: "Reconcile existing task APIs and product state" },
  { family: "CALENDAR", version: 1, state: "RECONCILIATION_REQUIRED", request: "Owner-scoped event mutation", response: "Versioned calendar state", activationGate: "Reconcile timezone and recurrence contracts" },
  { family: "FINANCE", version: 1, state: "RECONCILIATION_REQUIRED", request: "Owner-scoped finance input", response: "Private finance data", activationGate: "Sensitive-data access and purpose controls" },
  { family: "NUTRITION", version: 1, state: "RECONCILIATION_REQUIRED", request: "Owner-scoped nutrition input", response: "Private health-related data", activationGate: "Sensitive-data policy and ownership review" },
  { family: "CRM", version: 1, state: "RECONCILIATION_REQUIRED", request: "Existing lead/consultation request", response: "Existing lead/consultation response", activationGate: "Preserve scoped owner/creator behavior" },
  { family: "ACADEMIC", version: 1, state: "ADDITIVE_INACTIVE", request: "Owner-scoped flashcard/review/focus state", response: "Versioned study records", activationGate: "Schema and account ownership validation" },
  { family: "COMPUTATION", version: 1, state: "ADDITIVE_INACTIVE", request: "Formula ID/version, input snapshot", response: "Output, units, assumptions and provenance", activationGate: "Use admitted product formula registry; no duplicate calculation engine" },
  { family: "INTELLIGENCE", version: 1, state: "ADDITIVE_INACTIVE", request: "Classified context and recommendation identity", response: "Provenance and explicit approval state", activationGate: "No model execution; approval and server revalidation required" },
  { family: "NOTIFICATION", version: 1, state: "ADDITIVE_INACTIVE", request: "Preference and delivery intent", response: "Delivery lifecycle including UNKNOWN", activationGate: "External delivery remains disabled" },
  { family: "MEDIA", version: 1, state: "ADDITIVE_INACTIVE", request: "Server-attributed upload operation", response: "Committed/reserved/orphan bytes and outcome", activationGate: "Schema, inventory, atomic quota and Storage validation" },
  { family: "PORTFOLIO", version: 1, state: "ADDITIVE_INACTIVE", request: "Versioned shared content draft", response: "Draft or explicitly published snapshot", activationGate: "Durable schema, production renderer and integration approval" },
  { family: "APPEARANCE", version: 1, state: "ADDITIVE_INACTIVE", request: "Scope and expected preference version", response: "Versioned preference or conflict", activationGate: "Schema and preserve local fallback" },
  { family: "AUDIT", version: 1, state: "RECONCILIATION_REQUIRED", request: "Actor, target, purpose and outcome metadata", response: "Existing audit record reference", activationGate: "Reuse verified audit service with tamper-resistant persistence" },
  { family: "COMMERCIAL", version: 1, state: "ADDITIVE_INACTIVE", request: "Idempotent entitlement event", response: "Inactive entitlement state", activationGate: "No subscription activation" },
  { family: "PAYMENT", version: 1, state: "ADDITIVE_INACTIVE", request: "Provider reference and idempotency key", response: "Unverified payment reconciliation state", activationGate: "No checkout or M-PESA provider calls" },
  { family: "ANALYTICS", version: 1, state: "RECONCILIATION_REQUIRED", request: "Approved aggregate query", response: "Data-minimized aggregate", activationGate: "Privacy and authorization review" },
  { family: "EXPORT", version: 1, state: "RECONCILIATION_REQUIRED", request: "Owner-authorized export scope", response: "Private export artifact metadata", activationGate: "Full export route review and bounded output controls" },
];
