import {
  calculateAcademicAverage,
  calculateAcademicTarget,
  calculateAssessmentAggregate,
  type AcademicResultInputV1,
  type AssessmentInputV1,
} from "@/lib/academic-computation";

export type TrackerAvailability = AssessmentInputV1["availability"];
export type TrackerCategory = AssessmentInputV1["category"];
export type TrackerAttempt = "ORDINARY" | "REPEAT" | "SUPPLEMENTARY" | "SPECIAL" | "MAKEUP" | "OTHER";

export type TrackerAssessment = {
  assessmentId: string;
  courseId: string;
  termId: string | null;
  title: string;
  category: TrackerCategory;
  maximumMarks: number | null;
  weightPercent: number | null;
  availability: TrackerAvailability;
  obtainedMarks: number | null;
  outcome: "UNKNOWN" | "PASS" | "FAIL";
  attemptType: TrackerAttempt;
  attemptId: string;
  correctsResultId: string | null;
  hypothetical?: boolean;
};

export type TrackerCourse = {
  id: string;
  name: string;
  code: string | null;
  academicYearId: string;
  credits: number | null;
  terms: Array<{ term: { id: string; name: string } }>;
};

export type TrackerGoal = {
  goalId: string;
  scope: "COURSE" | "TERM" | "SEMESTER" | "ACADEMIC_YEAR" | "CUMULATIVE" | "CUSTOM";
  scopeId: string;
  metric: "PERCENTAGE_MEAN" | "GPA" | "CGPA" | "CLASSIFICATION" | "CUSTOM";
  targetValue: number | string;
  effectiveFrom: string;
  effectiveTo: string | null;
  primary: boolean;
  policyId: string | null;
  policyVersion: string | null;
  revision: number;
  status: "DRAFT" | "ACTIVE" | "ACHIEVED" | "NOT_ACHIEVED" | "PAUSED" | "ARCHIVED";
};

const id = (value: string) => value.trim().length > 0 && value.length <= 128;

export function validateTrackerAssessment(value: TrackerAssessment): string[] {
  const errors: string[] = [];
  if (!id(value.assessmentId) || !id(value.courseId) || !id(value.attemptId)) errors.push("Assessment, course, and attempt are required.");
  if (!value.title.trim() || value.title.length > 120) errors.push("Assessment title must be between 1 and 120 characters.");
  if (value.availability !== "UNCONFIGURED" && value.maximumMarks === null) errors.push("Set the assessment maximum before recording its state.");
  if (value.maximumMarks !== null && (!Number.isFinite(value.maximumMarks) || value.maximumMarks <= 0 || value.maximumMarks > 1_000_000)) errors.push("Maximum marks must be greater than zero.");
  if (value.weightPercent !== null && (!Number.isFinite(value.weightPercent) || value.weightPercent < 0 || value.weightPercent > 100)) errors.push("Weight must be between 0 and 100 percent.");
  if (value.availability === "UNCONFIGURED" && value.maximumMarks !== null) errors.push("An unconfigured assessment cannot have a marks scale.");
  if (value.availability === "AVAILABLE" || value.availability === "CORRECTED" || value.availability === "DISPUTED") {
    if (value.maximumMarks === null || value.obtainedMarks === null || !Number.isFinite(value.obtainedMarks) || value.obtainedMarks < 0 || value.obtainedMarks > value.maximumMarks) errors.push("Enter numeric marks from zero through the maximum.");
  } else if (value.obtainedMarks !== null) errors.push("Unavailable results cannot contain marks.");
  if (value.availability === "CORRECTED" && !value.correctsResultId) errors.push("A corrected result must identify the result it supersedes.");
  if (value.availability === "DISPUTED" && value.outcome === "FAIL") errors.push("An unresolved disputed result cannot be declared a confirmed failure.");
  return errors;
}

export function validateTrackerGoal(goals: TrackerGoal[], next: TrackerGoal): string[] {
  const errors: string[] = [];
  if (!id(next.goalId) || !id(next.scopeId)) errors.push("Goal and scope are required.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.effectiveFrom) || (next.effectiveTo !== null && !/^\d{4}-\d{2}-\d{2}$/.test(next.effectiveTo))) errors.push("Choose valid target dates.");
  if (next.effectiveTo && next.effectiveTo < next.effectiveFrom) errors.push("The end date must be on or after the start date.");
  if (next.metric === "PERCENTAGE_MEAN" && (typeof next.targetValue !== "number" || !Number.isFinite(next.targetValue) || next.targetValue < 0 || next.targetValue > 100)) errors.push("Personal percentage targets must be between 0 and 100.");
  if (next.metric === "CLASSIFICATION" && (typeof next.targetValue !== "string" || !next.targetValue.trim() || next.policyId !== null)) errors.push("Enter a personal classification label; no official threshold is inferred.");
  if ((next.metric === "GPA" || next.metric === "CGPA") && (typeof next.targetValue !== "number" || !Number.isFinite(next.targetValue) || next.targetValue <= 0 || next.targetValue > 1000)) errors.push("Enter a positive GPA target. Its scale and calculation remain unavailable until a verified policy is connected.");
  if (next.primary && next.status === "ACTIVE" && goals.some((goal) => goal.goalId !== next.goalId && goal.scope === next.scope && goal.scopeId === next.scopeId && goal.primary && goal.status === "ACTIVE")) errors.push("Only one active primary goal is allowed for this scope.");
  return errors;
}

export function toEngineAssessment(value: TrackerAssessment): AssessmentInputV1 {
  return {
    assessmentId: value.assessmentId,
    courseId: value.courseId,
    category: value.category,
    maximumMarks: value.maximumMarks,
    weightPercent: value.weightPercent,
    availability: value.availability,
    obtainedMarks: value.availability === "DISPUTED" ? null : value.obtainedMarks,
    verification: value.availability === "DISPUTED" ? "DISPUTED" : "SELF_REPORTED",
    outcome: value.outcome,
    attemptId: value.attemptId,
    correctsResultId: value.correctsResultId,
    ...(value.hypothetical ? { hypothetical: true } : {}),
  };
}

export function sumAssessmentWeights(assessments: readonly TrackerAssessment[]) {
  return assessments.reduce((sum, row) => sum + (row.weightPercent ?? 0), 0);
}

export function getEffectiveTrackerAssessments(assessments: readonly TrackerAssessment[]) {
  const superseded = new Set(assessments.map((row) => row.correctsResultId).filter((value): value is string => Boolean(value)));
  return assessments.filter((row) => !superseded.has(row.assessmentId));
}

export function getCourseAggregate(courseId: string, assessments: readonly TrackerAssessment[], termId?: string) {
  const rows = getEffectiveTrackerAssessments(assessments.filter((row) => row.courseId === courseId && (!termId || row.termId === termId))).map(toEngineAssessment);
  if (!rows.length) return null;
  return calculateAssessmentAggregate({ contractVersion: 1, courseId, view: "CLEAN_COMPLETED", assessments: rows });
}

export function getPortfolioAverages(courses: readonly TrackerCourse[], assessments: readonly TrackerAssessment[], yearId?: string, termId?: string) {
  const scopedCourses = courses.filter((course) => (!yearId || course.academicYearId === yearId) && (!termId || course.terms.some((link) => link.term.id === termId)));
  const complete = scopedCourses.flatMap((course) => {
    const aggregate = getCourseAggregate(course.id, assessments, termId);
    if (!aggregate || aggregate.status !== "OK" || !aggregate.value) return [];
    const percentage = aggregate.value.rawPercentage;
    const result: AcademicResultInputV1 = {
      resultId: `course:${course.id}`,
      courseId: course.id,
      periodId: course.academicYearId,
      availability: "AVAILABLE",
      percentage,
      credits: course.credits,
      verification: "SELF_REPORTED",
      outcome: aggregate.value.confirmedFailureCount ? "FAIL" : "UNKNOWN",
      attemptId: `ordinary:${course.id}`,
    };
    return [result];
  });
  const makeAverage = (method: "EQUAL" | "CREDIT") => calculateAcademicAverage({
    contractVersion: 1,
    scope: termId ? "SEMESTER" : yearId ? "ACADEMIC_YEAR" : "CUMULATIVE",
    view: "CLEAN_COMPLETED",
    method,
    results: complete,
  });
  const official = calculateAcademicAverage({
    contractVersion: 1,
    scope: termId ? "SEMESTER" : yearId ? "ACADEMIC_YEAR" : "CUMULATIVE",
    view: "OFFICIAL",
    method: "EQUAL",
    results: complete,
  });
  return { courses: scopedCourses, completeCourseResults: complete, cleanEqual: makeAverage("EQUAL"), cleanCredit: makeAverage("CREDIT"), official };
}

export function calculatePersonalPercentageGoal(current: number, completedWeight: number, target: number) {
  if (![current, completedWeight, target].every(Number.isFinite) || current < 0 || current > 100 || completedWeight < 0 || completedWeight > 100 || target < 0 || target > 100) return null;
  const completedAverage = completedWeight > 0 ? current / completedWeight * 100 : 0;
  return calculateAcademicTarget({
    contractVersion: 1,
    completedValues: completedWeight > 0 ? [completedAverage] : [],
    completedWeights: completedWeight > 0 ? [completedWeight] : [],
    remainingCount: completedWeight < 100 ? 1 : 0,
    remainingWeight: 100 - completedWeight,
    targetPerformance: target,
    targetSource: { kind: "USER_PERCENT" },
  });
}
