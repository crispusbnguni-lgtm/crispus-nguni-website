export type PolicyEventKind = "APPROVED" | "SUPERSEDED" | "REVOKED";
export type PolicyApplicabilityInput = {
  policyId: string; status: "DRAFT" | "SOURCE_REVIEWED" | "APPROVED";
  sourceReference: string; sourceSha256: string; effectiveFrom: string; effectiveTo: string | null;
  institutionAssociationId: string; programmeAssociationId: string | null;
  requestedAt: string; institutionId: string; programmeId: string | null;
  events: readonly { kind: PolicyEventKind; effectiveAt: string }[];
  historicalUseAuthorized?: boolean;
};
export type PolicyDecision = { officialAllowed: boolean; code: "APPLICABLE" | "POLICY_NOT_APPROVED" | "POLICY_REVOKED" | "POLICY_SUPERSEDED" | "POLICY_SOURCE_UNVERIFIED" | "POLICY_SCOPE_MISMATCH" | "POLICY_NOT_EFFECTIVE" | "POLICY_HISTORICAL_USE_NOT_AUTHORIZED" };
const dateOnly = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function validatePolicyEventAppend(existing: readonly { kind: PolicyEventKind; effectiveAt: string }[], next: { kind: PolicyEventKind; effectiveAt: string }): string[] {
  if (!dateOnly(next.effectiveAt) || existing.some((event) => !dateOnly(event.effectiveAt))) return ["POLICY_EVENT_DATE_INVALID"];
  if (!existing.length) return next.kind === "APPROVED" ? [] : ["POLICY_FIRST_EVENT_MUST_APPROVE"];
  const ordered = [...existing].sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));
  const current = ordered.at(-1)!;
  if (current.kind !== "APPROVED") return ["POLICY_TERMINAL_EVENT"];
  if (next.kind === "APPROVED") return ["POLICY_DUPLICATE_APPROVAL"];
  if (next.effectiveAt < current.effectiveAt) return ["POLICY_EVENT_TIME_REGRESSION"];
  return [];
}

export function evaluatePolicyApplicability(input: PolicyApplicabilityInput): PolicyDecision {
  if (input.status !== "APPROVED" || !input.events.length) return { officialAllowed: false, code: "POLICY_NOT_APPROVED" };
  if (!input.sourceReference.trim() || !/^[a-f0-9]{64}$/i.test(input.sourceSha256)) return { officialAllowed: false, code: "POLICY_SOURCE_UNVERIFIED" };
  if (input.institutionAssociationId !== input.institutionId || (input.programmeAssociationId !== null && input.programmeAssociationId !== input.programmeId)) return { officialAllowed: false, code: "POLICY_SCOPE_MISMATCH" };
  if (!dateOnly(input.requestedAt) || !dateOnly(input.effectiveFrom) || (input.effectiveTo !== null && !dateOnly(input.effectiveTo))) return { officialAllowed: false, code: "POLICY_NOT_EFFECTIVE" };
  if (input.events.some((event) => !dateOnly(event.effectiveAt))) return { officialAllowed: false, code: "POLICY_NOT_EFFECTIVE" };
  const ordered = [...input.events].sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt));
  const stateAtRequest = ordered.filter((event) => event.effectiveAt <= input.requestedAt).at(-1);
  const latestState = ordered.at(-1);
  if (!stateAtRequest || stateAtRequest.kind !== "APPROVED") return { officialAllowed: false, code: stateAtRequest?.kind === "REVOKED" ? "POLICY_REVOKED" : stateAtRequest?.kind === "SUPERSEDED" ? "POLICY_SUPERSEDED" : "POLICY_NOT_EFFECTIVE" };
  if (latestState?.kind !== "APPROVED" && input.historicalUseAuthorized !== true) return { officialAllowed: false, code: latestState?.kind === "REVOKED" ? "POLICY_REVOKED" : "POLICY_SUPERSEDED" };
  if (input.requestedAt < input.effectiveFrom || (input.effectiveTo && input.requestedAt > input.effectiveTo)) return { officialAllowed: false, code: "POLICY_NOT_EFFECTIVE" };
  return { officialAllowed: true, code: "APPLICABLE" };
}

export function personalGoalCanBeEvaluatedWithoutPolicy(metric: string, policyId: string | null): boolean {
  return ["PERCENTAGE_MEAN", "GPA", "CGPA", "CLASSIFICATION", "CUSTOM"].includes(metric) && policyId === null;
}
