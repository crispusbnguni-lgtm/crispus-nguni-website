import { parseExactDecimal } from "./decimal-input.ts";

export type ValidatedResultSubmission = {
  assessmentTitle: string;
  category: "CAT" | "EXAM" | "ASSIGNMENT" | "PRACTICAL" | "ORAL" | "SUPPLEMENTARY" | "OTHER";
  maximumMarks: string | null;
  obtainedMarks: string | null;
  weightPercent: string | null;
  creditsSnapshot: string | null;
  availability: "NOT_CONFIGURED" | "NOT_YET_DUE" | "PENDING" | "MISSING" | "AVAILABLE";
  outcome: "UNKNOWN" | "PASSED" | "FAILED" | "INCOMPLETE" | "OTHER_SOURCED";
  dispute: "NONE" | "OPEN" | "RESOLVED";
  attemptType: "ORDINARY" | "REPEAT" | "SUPPLEMENTARY" | "SPECIAL" | "MAKEUP" | "OTHER";
  correctionReasonCode: string | null;
  institutionAssociationId: string | null;
  programmeAssociationId: string | null;
  sourceReference: string | null;
  evidenceReference: string | null;
  origin: "USER_ENTERED";
  verification: "SELF_ENTERED_UNVERIFIED";
};
export type ResultSubmissionValidation = { ok: true; value: ValidatedResultSubmission } | { ok: false; errors: string[] };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const categories = ["CAT", "EXAM", "ASSIGNMENT", "PRACTICAL", "ORAL", "SUPPLEMENTARY", "OTHER"] as const;
const availabilities = ["NOT_CONFIGURED", "NOT_YET_DUE", "PENDING", "MISSING", "AVAILABLE"] as const;
const outcomes = ["UNKNOWN", "PASSED", "FAILED", "INCOMPLETE", "OTHER_SOURCED"] as const;
const disputes = ["NONE", "OPEN", "RESOLVED"] as const;
const attempts = ["ORDINARY", "REPEAT", "SUPPLEMENTARY", "SPECIAL", "MAKEUP", "OTHER"] as const;
const enumHas = (value: unknown, values: readonly string[]) => typeof value === "string" && values.includes(value);
const nullableBoundedText = (value: unknown, max: number) => value === null || (typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value));

export function validateResultSubmission(input: unknown): ResultSubmissionValidation {
  if (!isRecord(input)) return { ok: false, errors: ["RESULT_OBJECT_REQUIRED"] };
  const allowed = ["assessmentTitle", "category", "maximumMarks", "obtainedMarks", "weightPercent", "creditsSnapshot", "availability", "outcome", "dispute", "attemptType", "correctionReasonCode", "institutionAssociationId", "programmeAssociationId", "sourceReference", "evidenceReference"];
  const errors: string[] = [];
  if (Object.keys(input).some((key) => !allowed.includes(key))) errors.push("RESULT_UNSUPPORTED_FIELD");
  if (typeof input.assessmentTitle !== "string" || !input.assessmentTitle.trim() || input.assessmentTitle.trim() !== input.assessmentTitle || input.assessmentTitle.length > 160) errors.push("RESULT_TITLE_INVALID");
  if (!enumHas(input.category, categories)) errors.push("RESULT_CATEGORY_INVALID");
  if (!enumHas(input.availability, availabilities)) errors.push("RESULT_AVAILABILITY_INVALID");
  if (!enumHas(input.outcome, outcomes)) errors.push("RESULT_OUTCOME_INVALID");
  if (!enumHas(input.dispute, disputes)) errors.push("RESULT_DISPUTE_INVALID");
  if (!enumHas(input.attemptType, attempts)) errors.push("RESULT_ATTEMPT_INVALID");
  for (const key of ["maximumMarks", "obtainedMarks", "weightPercent", "creditsSnapshot"] as const) {
    const raw = input[key];
    if (raw !== null && raw !== undefined && typeof raw !== "string") errors.push(`RESULT_${key.toUpperCase()}_STRING_REQUIRED`);
  }
  const maximum = input.maximumMarks == null ? null : parseExactDecimal(input.maximumMarks, { precision: 12, scale: 4, minimum: "0.0001" });
  const obtained = input.obtainedMarks == null ? null : parseExactDecimal(input.obtainedMarks, { precision: 12, scale: 4, minimum: "0" });
  const weight = input.weightPercent == null ? null : parseExactDecimal(input.weightPercent, { precision: 7, scale: 4, minimum: "0", maximum: "100" });
  const credits = input.creditsSnapshot == null ? null : parseExactDecimal(input.creditsSnapshot, { precision: 8, scale: 3, minimum: "0" });
  if (maximum && !maximum.ok) errors.push("RESULT_MAXIMUM_MARKS_INVALID");
  if (obtained && !obtained.ok) errors.push("RESULT_OBTAINED_MARKS_INVALID");
  if (weight && !weight.ok) errors.push("RESULT_WEIGHT_INVALID");
  if (credits && !credits.ok) errors.push("RESULT_CREDITS_INVALID");
  if (input.availability === "AVAILABLE") {
    if (!maximum?.ok || !obtained?.ok) errors.push("RESULT_AVAILABLE_MARKS_REQUIRED");
    else if (obtained.value.unscaled > maximum.value.unscaled * 10n ** BigInt(maximum.value.scale - obtained.value.scale)) errors.push("RESULT_OBTAINED_EXCEEDS_MAXIMUM");
  } else if (input.obtainedMarks != null) errors.push("RESULT_NONAVAILABLE_MARK_MUST_BE_NULL");
  if (input.dispute !== "NONE" && input.availability !== "AVAILABLE") errors.push("RESULT_DISPUTE_REQUIRES_MARK");
  for (const key of ["correctionReasonCode", "institutionAssociationId", "programmeAssociationId"] as const) if (input[key] !== null && input[key] !== undefined && !nullableBoundedText(input[key], 180)) errors.push(`RESULT_${key.toUpperCase()}_INVALID`);
  for (const key of ["sourceReference", "evidenceReference"] as const) if (input[key] !== null && input[key] !== undefined && !nullableBoundedText(input[key], 1024)) errors.push(`RESULT_${key.toUpperCase()}_INVALID`);
  if (input.programmeAssociationId != null && input.institutionAssociationId == null) errors.push("RESULT_PROGRAMME_REQUIRES_INSTITUTION");
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, value: {
    assessmentTitle: input.assessmentTitle as string,
    category: input.category as ValidatedResultSubmission["category"],
    maximumMarks: maximum?.ok ? maximum.value.canonical : null,
    obtainedMarks: obtained?.ok ? obtained.value.canonical : null,
    weightPercent: weight?.ok ? weight.value.canonical : null,
    creditsSnapshot: credits?.ok ? credits.value.canonical : null,
    availability: input.availability as ValidatedResultSubmission["availability"],
    outcome: input.outcome as ValidatedResultSubmission["outcome"],
    dispute: input.dispute as ValidatedResultSubmission["dispute"],
    attemptType: input.attemptType as ValidatedResultSubmission["attemptType"],
    correctionReasonCode: (input.correctionReasonCode as string | null | undefined) ?? null,
    institutionAssociationId: (input.institutionAssociationId as string | null | undefined) ?? null,
    programmeAssociationId: (input.programmeAssociationId as string | null | undefined) ?? null,
    sourceReference: (input.sourceReference as string | null | undefined) ?? null,
    evidenceReference: (input.evidenceReference as string | null | undefined) ?? null,
    origin: "USER_ENTERED",
    verification: "SELF_ENTERED_UNVERIFIED",
  } };
}
