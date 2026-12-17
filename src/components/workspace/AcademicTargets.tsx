"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { ArrowRight, CircleHelp, Target } from "lucide-react";
import { calculatePersonalPercentageGoal, getCourseAggregate, getPortfolioAverages, sumAssessmentWeights } from "@/lib/academic-grades-tracker-core";
import { AcademicAppearanceSolidSurface, AcademicAppearanceSurface } from "@/components/appearance/AcademicAppearanceProvider";
import { AcademicSectionNav } from "@/components/workspace/AcademicSectionNav";
import { AcademicGoalManagement } from "@/components/workspace/AcademicGoalManagement";
import { useAcademicSession } from "@/components/workspace/AcademicSessionProvider";

const labelClass = "grid gap-1.5 text-xs font-medium text-white/65";
const field = "min-h-11 w-full rounded-xl border border-white/12 bg-[#11141d] px-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]";
const linkClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/12 px-4 text-sm font-medium text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]";
const actionClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#D9A441] px-4 text-sm font-semibold text-[#17130a] hover:bg-[#efc46f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2cf86]";

function fmt(value: number | undefined) {
  return value === undefined || !Number.isFinite(value) ? "Unavailable" : `${value.toFixed(1)}%`;
}

export function AcademicTargets() {
  const { years, terms, courses, yearId, setYearId, termId, setTermId, courseId, setCourseId, assessments, goals, loading, error, loadWorkspace } = useAcademicSession();
  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  const scopedTerms = useMemo(() => terms.filter((term) => term.academicYearId === yearId), [terms, yearId]);
  const scopedCourses = useMemo(() => courses.filter((course) => course.academicYearId === yearId && (!termId || course.terms.some(({ term }) => term.id === termId))), [courses, yearId, termId]);
  const averages = useMemo(() => getPortfolioAverages(courses, assessments, yearId || undefined, termId || undefined), [courses, assessments, yearId, termId]);
  const activeGoals = goals.filter((goal) => goal.status === "ACTIVE");
  const primaryGoal = activeGoals.find((goal) => goal.primary);
  const primaryCourseRows = primaryGoal?.scope === "COURSE" ? assessments.filter((row) => row.courseId === primaryGoal.scopeId) : [];
  const primaryCourseAggregate = primaryGoal?.scope === "COURSE" ? getCourseAggregate(primaryGoal.scopeId, assessments) : null;
  const primaryCourseCurrent = primaryCourseAggregate?.value?.rawPercentage ?? primaryCourseAggregate?.provisionalValue?.rawPercentage;
  const primaryCourseCompletedWeight = sumAssessmentWeights(primaryCourseRows.filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED"));
  const cleanCurrent = primaryGoal?.metric !== "PERCENTAGE_MEAN" ? undefined : primaryGoal.scope === "COURSE" ? primaryCourseCurrent
    : primaryGoal?.scope === "TERM" || primaryGoal?.scope === "SEMESTER" ? getPortfolioAverages(courses, assessments, scopedTerms.find((term) => term.id === primaryGoal.scopeId)?.academicYearId, primaryGoal.scopeId).cleanEqual.value?.average
      : primaryGoal?.scope === "ACADEMIC_YEAR" ? getPortfolioAverages(courses, assessments, primaryGoal.scopeId).cleanEqual.value?.average
        : primaryGoal?.scope === "CUMULATIVE" ? getPortfolioAverages(courses, assessments).cleanEqual.value?.average : undefined;
  const targetGap = primaryGoal?.metric === "PERCENTAGE_MEAN" && typeof primaryGoal.targetValue === "number" && cleanCurrent !== undefined ? primaryGoal.targetValue - cleanCurrent : undefined;
  const coursePlan = primaryGoal?.scope === "COURSE" && primaryGoal.metric === "PERCENTAGE_MEAN" && primaryCourseCurrent !== undefined
    ? calculatePersonalPercentageGoal(primaryCourseCurrent, primaryCourseCompletedWeight, Number(primaryGoal.targetValue)) : null;
  const recoveryCount = assessments.filter((row) => row.availability === "MISSING" || row.availability === "PENDING" || row.availability === "DISPUTED").length;
  const completeCount = assessments.filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED").length;

  return <div className="mx-auto w-full max-w-7xl px-4 pb-12 pt-5 sm:px-6 lg:px-8">
    <div className="mb-5"><AcademicSectionNav active="targets"/></div>
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-[#E7BF6D]">Academic workspace</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Academic Targets</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/55">Set personal goals and review progress from the available clean academic calculations.</p></div><Link href="/dashboard/workspace/academics/grades" className={linkClass}>Grades Tracker <ArrowRight size={15}/></Link></header>
    <div role="status" className="mb-5 rounded-2xl border border-amber-200/20 bg-amber-100/[.06] p-4 text-sm leading-6 text-amber-50/85"><strong className="font-semibold">Not saved yet.</strong> Personal goals and result rows remain in this academic page session. They are not written to browser storage or the database.</div>
    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-sm text-rose-100">{error}</p>}
    {loading ? <p role="status" className="rounded-2xl border border-white/10 p-8 text-center text-sm text-white/55">Loading your academic scope…</p> : !years.length || !courses.length ? <><AcademicAppearanceSolidSurface className="mb-5 rounded-2xl border border-dashed border-white/15 p-6"><h2 className="font-semibold">No academic scope yet</h2><p className="mt-2 text-sm leading-6 text-white/55">Add a year, term and course in Courses before setting scope-specific goals. A cumulative or named personal objective is still available.</p><Link href="/dashboard/workspace/academics/courses" className={`${linkClass} mt-4`}>Open Courses <ArrowRight size={15}/></Link></AcademicAppearanceSolidSurface><AcademicGoalManagement compact/></> : <>
      <section className="mb-5 grid gap-3 rounded-2xl border border-white/10 bg-white/[.025] p-4 sm:grid-cols-3" aria-label="Target calculation scope">
        <label className={labelClass}>Academic year<select className={field} value={yearId} onChange={(event) => { setYearId(event.target.value); setTermId(""); const next = courses.find((course) => course.academicYearId === event.target.value); setCourseId(next?.id ?? ""); }}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.isCurrent ? " · current" : ""}</option>)}</select></label>
        <label className={labelClass}>Term<select className={field} value={termId} onChange={(event) => { const nextTerm = event.target.value; setTermId(nextTerm); const nextCourse = courses.find((course) => course.academicYearId === yearId && (!nextTerm || course.terms.some(({ term }) => term.id === nextTerm))); setCourseId(nextCourse?.id ?? ""); }}><option value="">All terms</option>{scopedTerms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></label>
        <label className={labelClass}>Course / unit<select className={field} value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="">Select course</option>{scopedCourses.map((course) => <option key={course.id} value={course.id}>{course.code ? `${course.code} · ` : ""}{course.name}</option>)}</select></label>
      </section>
      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Personal target summary">
        <Summary title="Primary goal" value={primaryGoal ? `${primaryGoal.targetValue}${primaryGoal.metric === "PERCENTAGE_MEAN" ? "%" : ""}` : "Not set"} detail={primaryGoal ? `${primaryGoal.scope.toLowerCase().replaceAll("_", " ")} · ${primaryGoal.metric.toLowerCase().replaceAll("_", " ")}` : "Add a goal below"}/>
        <Summary title="Current clean performance" value={fmt(primaryGoal ? cleanCurrent : averages.cleanEqual.value?.average)} detail={primaryGoal && primaryGoal.metric !== "PERCENTAGE_MEAN" ? "No matching official policy scale is available" : "Based on eligible session results"}/>
        <Summary title="Target gap" value={targetGap === undefined ? "Unavailable" : targetGap > 0 ? fmt(targetGap) : "Target met"} detail="Mathematical difference; not a success probability"/>
        <Summary title="Assessment completeness" value={`${completeCount} complete · ${recoveryCount} unresolved`} detail="Missing and disputed items remain distinct from zero"/>
      </section>
      {primaryGoal && <AcademicAppearanceSurface className="mb-5 rounded-2xl p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-semibold">Primary goal outlook</h2><p className="mt-1 text-xs leading-5 text-white/55">{primaryGoal.targetValue}{primaryGoal.metric === "PERCENTAGE_MEAN" ? "%" : ""} · {primaryGoal.effectiveFrom}{primaryGoal.effectiveTo ? ` to ${primaryGoal.effectiveTo}` : " onward"} · {primaryGoal.status.toLowerCase()}</p></div><Link href="/dashboard/workspace/academics/recovery" className={linkClass}>Review recovery <ArrowRight size={15}/></Link></div>
        {coursePlan?.value ? <p className="mt-3 text-sm text-white/70">{coursePlan.value.requiredRemainingAverage === null ? "No remaining weighted assessment is available." : `Required average across remaining course weight: ${fmt(coursePlan.value.requiredRemainingAverage)}.`} Maximum attainable {fmt(coursePlan.value.maximumAchievable)} · {coursePlan.value.feasible ? "within the mathematical ceiling" : "above the mathematical ceiling"}.</p>
          : primaryGoal.metric === "PERCENTAGE_MEAN" ? <p className="mt-3 text-sm text-white/55">Required remaining performance is available only when the engine has a supported course-level calculation. Current scope progress may remain unavailable until eligible results exist.</p>
            : <p className="mt-3 text-sm text-amber-100/75">This remains a personal objective. Official evaluation and feasibility need a verified institutional policy.</p>}
      </AcademicAppearanceSurface>}
      {!primaryGoal && <AcademicAppearanceSolidSurface className="mb-5 rounded-2xl border border-dashed border-white/15 p-5"><div className="flex items-start gap-3"><Target className="mt-0.5 text-[#F2CF86]" size={18}/><div><h2 className="font-semibold">Start with a personal goal</h2><p className="mt-1 text-sm leading-6 text-white/55">Choose a metric and scope below. You do not need to choose an institutional classification.</p></div></div></AcademicAppearanceSolidSurface>}
      <AcademicGoalManagement/>
      <div className="mt-5 flex flex-wrap gap-2"><Link href="/dashboard/workspace/academics" className={linkClass}>Academic Overview</Link><Link href="/dashboard/workspace/academics/grades" className={linkClass}>Grades Tracker</Link><Link href="/dashboard/workspace/academics/recovery" className={actionClass}>Recovery Centre <ArrowRight size={15}/></Link></div>
      <p className="mt-4 flex gap-2 text-xs leading-5 text-white/40"><CircleHelp size={14} className="mt-0.5 shrink-0"/>Goal history and progress are session-only until the verified academic persistence service is available.</p>
    </>}
  </div>;
}

function Summary({ title, value, detail }: { title: string; value: string; detail: string }) {
  return <AcademicAppearanceSurface className="min-h-24 rounded-xl p-4"><p className="text-[10px] font-medium uppercase tracking-[.12em] text-white/45">{title}</p><p className="mt-2 text-lg font-semibold tabular-nums text-[#F2CF86]">{value}</p><p className="mt-1 text-xs leading-5 text-white/45">{detail}</p></AcademicAppearanceSurface>;
}
