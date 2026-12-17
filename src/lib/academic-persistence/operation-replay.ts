export type OperationResourceReference = {
  resourceKind: string;
  resourceId: string;
  revision: number;
};

const RESOURCE_KINDS = new Set([
  "AcademicResultRecord",
  "AcademicGoalRevision",
  "AppearancePreferenceRevision",
  "PortfolioAppearancePublication",
]);

/**
 * Validate the bounded, immutable references stored as an operation's original
 * outcome. Multi-resource outcomes support atomic operations such as primary-goal
 * transfer without storing a duplicate of private domain payloads.
 */
export function validateOperationOutcomeReferences(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2) {
    return ["OPERATION_OUTCOME_REFERENCE_COUNT_INVALID"];
  }

  const errors: string[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of value.entries()) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.getPrototypeOf(entry) !== Object.prototype) {
      errors.push(`OPERATION_OUTCOME_REFERENCE_${index}_INVALID`);
      continue;
    }
    const reference = entry as Record<string, unknown>;
    if (Object.keys(reference).some((key) => !["resourceKind", "resourceId", "revision"].includes(key))) {
      errors.push(`OPERATION_OUTCOME_REFERENCE_${index}_UNSUPPORTED_FIELD`);
    }
    if (typeof reference.resourceKind !== "string" || !RESOURCE_KINDS.has(reference.resourceKind)) {
      errors.push(`OPERATION_OUTCOME_REFERENCE_${index}_KIND_INVALID`);
    }
    if (typeof reference.resourceId !== "string" || reference.resourceId.length < 1 || reference.resourceId.length > 180 || reference.resourceId.trim() !== reference.resourceId) {
      errors.push(`OPERATION_OUTCOME_REFERENCE_${index}_ID_INVALID`);
    }
    if (!Number.isSafeInteger(reference.revision) || (reference.revision as number) < 1) {
      errors.push(`OPERATION_OUTCOME_REFERENCE_${index}_REVISION_INVALID`);
    }
    if (typeof reference.resourceKind === "string" && typeof reference.resourceId === "string") {
      const identity = `${reference.resourceKind}\u0000${reference.resourceId}`;
      if (seen.has(identity)) errors.push("OPERATION_OUTCOME_REFERENCE_DUPLICATE");
      seen.add(identity);
    }
  }
  return [...new Set(errors)];
}

export function freezeOperationOutcomeReferences(value: unknown): readonly OperationResourceReference[] {
  const errors = validateOperationOutcomeReferences(value);
  if (errors.length) throw new TypeError(errors.join(","));
  return Object.freeze((value as OperationResourceReference[]).map((reference) => Object.freeze({ ...reference })));
}
