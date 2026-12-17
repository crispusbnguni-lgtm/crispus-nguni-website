export type CanonicalGoalScope = "COURSE" | "TERM" | "SEMESTER" | "ACADEMIC_YEAR" | "CUMULATIVE" | "CUSTOM";

export type GoalScopeReference = {
  scope: CanonicalGoalScope;
  academicYearId?: string | null;
  academicTermId?: string | null;
  courseId?: string | null;
  customScopeKey?: string | null;
};

const validReference = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 180 && value.trim() === value;

/**
 * Normalize typed goal scopes against the existing academic period identity.
 * TERM and SEMESTER intentionally resolve to the same `term:<id>` key so aliases
 * cannot bypass active-primary uniqueness. No universal calendar is implied.
 */
export function canonicalGoalScopeKey(input: GoalScopeReference): string | null {
  switch (input.scope) {
    case "COURSE":
      return validReference(input.courseId) ? `course:${input.courseId}` : null;
    case "TERM":
    case "SEMESTER":
      return validReference(input.academicTermId) ? `term:${input.academicTermId}` : null;
    case "ACADEMIC_YEAR":
      return validReference(input.academicYearId) ? `year:${input.academicYearId}` : null;
    case "CUMULATIVE":
      return "cumulative";
    case "CUSTOM":
      return validReference(input.customScopeKey) ? `custom:${input.customScopeKey}` : null;
    default:
      return null;
  }
}

export function sameCanonicalGoalScope(left: GoalScopeReference, right: GoalScopeReference): boolean {
  const leftKey = canonicalGoalScopeKey(left);
  return leftKey !== null && leftKey === canonicalGoalScopeKey(right);
}
