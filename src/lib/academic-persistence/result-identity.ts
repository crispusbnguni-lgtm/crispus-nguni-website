export type AcademicResultIdentity = {
  workspaceId: string;
  academicYearId: string;
  academicTermId: string | null;
  courseId: string;
  assessmentKey: string;
  attemptKey: string;
};

const ID_LIMITS: Record<keyof AcademicResultIdentity, number> = {
  workspaceId: 180, academicYearId: 180, academicTermId: 180,
  courseId: 180, assessmentKey: 160, attemptKey: 160,
};
const validId = (value: unknown, max: number) => typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);

export function validateResultIdentity(input: unknown): string[] {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.getPrototypeOf(input) !== Object.prototype) return ["IDENTITY_OBJECT_REQUIRED"];
  const value = input as Record<string, unknown>;
  const allowed = Object.keys(ID_LIMITS);
  const errors: string[] = [];
  if (Object.keys(value).some((key) => !allowed.includes(key))) errors.push("IDENTITY_UNSUPPORTED_FIELD");
  for (const key of allowed) {
    const entry = value[key];
    if (key === "academicTermId" && entry === null) continue;
    if (!validId(entry, ID_LIMITS[key as keyof AcademicResultIdentity])) errors.push(`IDENTITY_INVALID_${key.replace(/[A-Z]/g, (m) => `_${m}`).toUpperCase()}`);
  }
  return errors;
}

export function canonicalResultIdentityKey(identity: AcademicResultIdentity): string {
  const errors = validateResultIdentity(identity);
  if (errors.length) throw new TypeError(errors.join(","));
  return JSON.stringify([identity.workspaceId, identity.academicYearId, identity.academicTermId, identity.courseId, identity.assessmentKey, identity.attemptKey]);
}

export function sameResultIdentity(left: AcademicResultIdentity, right: AcademicResultIdentity): boolean {
  return canonicalResultIdentityKey(left) === canonicalResultIdentityKey(right);
}
