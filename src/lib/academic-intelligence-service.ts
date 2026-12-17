import "server-only";
import { prisma } from "@/lib/prisma";
import { computeAcademicIntelligence } from "@/lib/academic-intelligence-core";
import type { AcademicIntelligenceRequestV1 } from "@/lib/academic-intelligence-core";
import { validateAcademicLedgerContext } from "@/lib/academic-intelligence-contracts";

export { computeAcademicIntelligence } from "@/lib/academic-intelligence-core";
export type { AcademicIntelligenceRequestV1, AcademicTargetEvaluationV1 } from "@/lib/academic-intelligence-core";

/** Called only with a user id already derived from the authenticated workspace route. No supplied workspace id is trusted or accepted. */
export async function computeAcademicIntelligenceForOwner(ownerUserId: string, input: AcademicIntelligenceRequestV1) {
  if (!input || !Array.isArray(input.results) || !Array.isArray(input.assessments) || !Array.isArray(input.goals) || (input.recoveryScenarios !== undefined && !Array.isArray(input.recoveryScenarios))) return { ok: false as const, status: 400, code: "INVALID_INPUT" };
  const workspace = await prisma.personalWorkspace.findUnique({ where: { userId: ownerUserId }, select: { id: true } });
  if (!workspace) return { ok: false as const, status: 404, code: "WORKSPACE_NOT_FOUND" };
  const profile = await prisma.academicProfile.findUnique({ where: { workspaceId: workspace.id }, select: { id: true, institution: true, program: true, department: true } });
  const courseIds = Array.from(new Set([
    ...input.results.map((result) => result.courseId),
    ...input.assessments.map((assessment) => assessment.courseId),
    ...(input.recoveryScenarios ?? []).map((scenario) => scenario.courseId),
    ...(input.ledgerRecords ?? []).map((record) => record.courseId),
  ]));
  if (courseIds.length) {
    const courses = await prisma.academicCourse.findMany({ where: { workspaceId: workspace.id, id: { in: courseIds }, archivedAt: null }, select: { id: true } });
    const found = new Set(courses.map((course) => course.id));
    if (courseIds.some((courseId) => !found.has(courseId))) return { ok: false as const, status: 404, code: "COURSE_NOT_FOUND" };
  }
  if ((input.ledgerRecords?.length ?? 0) > 0 && !profile) return { ok: false as const, status: 400, code: "ACADEMIC_CONTEXT_MISMATCH" };
  if (validateAcademicLedgerContext(input.ledgerRecords ?? [], workspace.id, profile?.id ?? null).length) return { ok: false as const, status: 400, code: "ACADEMIC_CONTEXT_MISMATCH" };
  const periodIds = Array.from(new Set([
    ...input.results.map((result) => result.periodId),
    ...(input.ledgerRecords ?? []).map((record) => record.academicPeriodId),
  ]));
  const [years, terms] = periodIds.length ? await Promise.all([
    prisma.academicYear.findMany({ where: { workspaceId: workspace.id, id: { in: periodIds } }, select: { id: true, name: true, startsOn: true, endsOn: true } }),
    prisma.academicTerm.findMany({ where: { workspaceId: workspace.id, id: { in: periodIds } }, select: { id: true, name: true, startsOn: true, endsOn: true } }),
  ]) : [[], []];
  const foundPeriods = new Set([...years.map((period) => period.id), ...terms.map((period) => period.id)]);
  if (periodIds.some((periodId) => !foundPeriods.has(periodId))) return { ok: false as const, status: 404, code: "ACADEMIC_PERIOD_NOT_FOUND" };
  // There is no trusted policy registry yet. Never treat policy claims supplied through this request as verified.
  const calculated = computeAcademicIntelligence({ ...input, policy: undefined });
  if (!calculated.ok) return calculated;
  const courses = courseIds.length ? await prisma.academicCourse.findMany({ where: { workspaceId: workspace.id, id: { in: courseIds } }, select: { id: true, academicYearId: true, name: true, code: true, credits: true, terms: { select: { termId: true } } } }) : [];
  return {
    ...calculated,
    context: {
      profile: profile ? { ...profile, origin: "USER_ENTERED" as const, institutionVerified: false as const } : null,
      courses: courses.map((course) => ({ ...course, credits: course.credits === null ? null : Number(course.credits) })),
      periods: [...years, ...terms],
      policyVerified: Boolean(input.policy?.verified),
    },
  };
}
