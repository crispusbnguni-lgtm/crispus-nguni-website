export type TemporalPeriod = "early-morning" | "morning" | "afternoon" | "evening" | "night";
export function resolveTemporalPeriod(hour: number): TemporalPeriod {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new RangeError("Hour must be an integer from 0 through 23.");
  if (hour < 4 || hour >= 21) return "night";
  if (hour < 6) return "early-morning";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

export const CANDIDATE_MODEL_ADMISSIONS = ["MiniLM-L6-v2", "E5-small-v2", "mDeBERTa-v3-base", "SmolLM2-360M", "Qwen2.5-0.5B"].map((id) => ({ id, status: "candidate" as const, executable: false, missingEvidence: ["version", "weights provenance", "license", "integrity", "runtime", "memory", "latency", "language evaluation", "privacy review", "security review", "benchmark", "rollback"] }));

export const CANDIDATE_PLANS = [
  { id: "free", label: "Free", candidatePriceKes: 0 },
  { id: "plus", label: "Plus", candidatePriceKes: 299 },
  { id: "professional", label: "Professional", candidatePriceKes: 699 },
  { id: "business", label: "Business", candidatePriceKes: 1499 },
] as const;
export const COMMERCIAL_ACTIVATION_STATE = "inactive" as const;

export const NOTIFICATION_DELIVERY_STATES = ["queued", "attempted", "provider-accepted", "delivered", "failed", "retrying", "cancelled", "unknown"] as const;
export type NotificationDeliveryState = (typeof NOTIFICATION_DELIVERY_STATES)[number];
export type NotificationDelivery = { state: NotificationDeliveryState; providerReference?: string; observedAt?: string };
export function isVerifiedDelivered(delivery: NotificationDelivery | null | undefined) {
  return delivery?.state === "delivered" && Boolean(delivery.providerReference && delivery.observedAt);
}

export const SCHEDULED_PUBLICATION_STATES = ["pending", "cancelled", "failed", "published"] as const;
