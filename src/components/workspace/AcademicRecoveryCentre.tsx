"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowRightLeft, CircleHelp } from "lucide-react";
import { simulateRecovery } from "@/lib/academic-computation";
import { calculatePersonalPercentageGoal, getCourseAggregate, getEffectiveTrackerAssessments, sumAssessmentWeights, toEngineAssessment, type TrackerAssessment } from "@/lib/academic-grades-tracker-core";
import { AcademicAppearanceSolidSurface, AcademicAppearanceSurface } from "@/components/appearance/AcademicAppearanceProvider";
import { AcademicSectionNav } from "@/components/workspace/AcademicSectionNav";
import { useAcademicSession } from "@/components/workspace/AcademicSessionProvider";

type ScenarioType = "MAKEUP" | "CORRECTION" | "HYPOTHETICAL_IMPROVEMENT" | "SUPPLEMENTARY";
type ProjectionSnapshot = { result: ReturnType<typeof simulateRecovery>; assessmentId: string; hypotheticalMarks: number; scenarioType: ScenarioType };
const labelClass = "grid gap-1.5 text-xs font-medium text-white/65";
const field = "min-h-11 w-full rounded-xl border border-white/12 bg-[#11141d] px-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#D9A441] px-4 text-sm font-semibold text-[#17130a] hover:bg-[#efc46f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2cf86]";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/12 px-3 text-xs font-medium text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]";

function fmt(value: number | undefined) {
  return value === undefined || !Number.isFinite(value) ? "Unavailable" : `${value.toFixed(1)}%`;
}

function cleanAggregate(rows: TrackerAssessment[], courseId: string, termId: string) {
  return getCourseAggregate(courseId, rows, termId || undefined);
}

export function AcademicRecoveryCentre() {
  const { years, terms, courses, yearId, setYearId, termId, setTermId, courseId, setCourseId, assessments, goals, loading, error, loadWorkspace } = useAcademicSession();
  const [assessmentId, setAssessmentId] = useState("");
  const [scenarioType, setScenarioType] = useState<ScenarioType>("MAKEUP");
  const [hypotheticalMarks, setHypotheticalMarks] = useState("");
  const [projection, setProjection] = useState<ProjectionSnapshot | null>(null);
  const [formError, setFormError] = useState("");

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  const scopedTerms = useMemo(() => terms.filter((term) => term.academicYearId === yearId), [terms, yearId]);
  const scopedCourses = useMemo(() => courses.filter((course) => course.academicYearId === yearId && (!termId || course.terms.some(({ term }) => term.id === termId))), [courses, yearId, termId]);
  const scopedRows = useMemo(() => assessments.filter((row) => scopedCourses.some((course) => course.id === row.courseId) && (!termId || row.termId === termId)), [assessments, scopedCourses, termId]);
  const selectedCourseRows = useMemo(() => getEffectiveTrackerAssessments(assessments.filter((row) => row.courseId === courseId && (!termId || row.termId === termId))), [assessments, courseId, termId]);
  const candidates = useMemo(() => selectedCourseRows.filter((row) => row.maximumMarks !== null), [selectedCourseRows]);
  const selected = candidates.find((row) => row.assessmentId === assessmentId) ?? candidates[0];

  const aggregate = courseId ? cleanAggregate(assessments, courseId, termId) : null;
  const currentContribution = aggregate?.value?.rawPercentage ?? aggregate?.provisionalValue?.rawPercentage;
  const completedWeight = sumAssessmentWeights(selectedCourseRows.filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED"));
  const primaryGoal = goals.find((goal) => goal.scope === "COURSE" && goal.scopeId === courseId && goal.metric === "PERCENTAGE_MEAN" && goal.primary && goal.status === "ACTIVE");
  const targetBefore = primaryGoal && currentContribution !== undefined ? calculatePersonalPercentageGoal(currentContribution, completedWeight, Number(primaryGoal.targetValue)) : null;
  const scenarioResult = projection?.result.value;
  const projectedAggregate = scenarioResult?.projectedAggregate;
  const projectedContribution = projectedAggregate?.value?.rawPercentage ?? projectedAggregate?.provisionalValue?.rawPercentage;
  const projectedCompletedWeight = projection
    ? sumAssessmentWeights(selectedCourseRows.map((row) => row.assessmentId === projection.assessmentId ? { ...row, availability: "AVAILABLE" as const, obtainedMarks: projection.hypotheticalMarks } : row).filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED"))
    : completedWeight;
  const targetAfter = primaryGoal && projectedContribution !== undefined ? calculatePersonalPercentageGoal(projectedContribution, projectedCompletedWeight, Number(primaryGoal.targetValue)) : null;

  function calculate() {
    setFormError("");
    setProjection(null);
    if (!selected || !courseId || hypotheticalMarks.trim() === "") {
      setFormError("Select a configured assessment and enter hypothetical marks.");
      return;
    }
    const hypothetical = Number(hypotheticalMarks);
    if (!Number.isFinite(hypothetical) || hypothetical < 0 || hypothetical > selected.maximumMarks!) {
      setFormError(`Hypothetical marks must be between 0 and ${selected.maximumMarks}.`);
      return;
    }
    const result = simulateRecovery({
      contractVersion: 1,
      scenarioId: `recovery-${Date.now().toString(36)}`,
      scenarioType,
      treatment: "REPLACE_FOR_PROJECTION",
      courseId,
      assessments: selectedCourseRows.map(toEngineAssessment),
      assessmentId: selected.assessmentId,
      hypotheticalObtainedMarks: hypothetical,
      hypotheticalMaximumMarks: selected.maximumMarks!,
      attemptId: `hypothetical-${Date.now().toString(36)}`,
    });
    setProjection({ result, assessmentId: selected.assessmentId, hypotheticalMarks: hypothetical, scenarioType });
    if (!result.value && result.reasons.length) setFormError(result.reasons.join(" "));
  }

  const unresolved = scopedRows.filter((row) => row.availability === "MISSING" || row.availability === "PENDING" || row.availability === "DISPUTED");

  return <div className="mx-auto w-full max-w-7xl px-4 pb-12 pt-5 sm:px-6 lg:px-8">
    <div className="mb-5"><AcademicSectionNav active="recovery"/></div>
    <header className="mb-6"><p className="text-xs font-semibold uppercase tracking-[.16em] text-[#E7BF6D]">Academic workspace</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Recovery Centre</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/55">Explore hypothetical outcomes for unresolved or correctable assessments. Scenarios are session-only and never replace recorded results.</p></header>

    <div role="status" className="mb-5 rounded-2xl border border-amber-200/20 bg-amber-100/[.06] p-4 text-sm leading-6 text-amber-50/85"><strong className="font-semibold">Session preview only.</strong> Results and scenarios are not saved or synchronized. Official standing and institution-specific recovery treatment require verified policy and provenance.</div>
    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-sm text-rose-100">{error}</p>}
    {formError && <p role="alert" className="mb-4 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-100">{formError}</p>}
    {loading ? <p role="status" className="rounded-2xl border border-white/10 p-8 text-center text-sm text-white/55">Loading your academic scope…</p> : !years.length || !courses.length ? <AcademicAppearanceSolidSurface className="rounded-2xl border border-dashed border-white/15 p-6"><h2 className="font-semibold">Academic scope not set up</h2><p className="mt-2 text-sm leading-6 text-white/55">Add an academic year, term and course in the existing Courses area before planning a recovery scenario.</p></AcademicAppearanceSolidSurface> : <>
      <section className="mb-5 grid gap-3 rounded-2xl border border-white/10 bg-white/[.025] p-4 sm:grid-cols-3" aria-label="Recovery scope">
        <label className={labelClass}>Academic year<select className={field} value={yearId} onChange={(event) => { setYearId(event.target.value); setTermId(""); const next = courses.find((course) => course.academicYearId === event.target.value); setCourseId(next?.id ?? ""); setProjection(null); }}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.isCurrent ? " · current" : ""}</option>)}</select></label>
        <label className={labelClass}>Term<select className={field} value={termId} onChange={(event) => { const nextTerm = event.target.value; setTermId(nextTerm); const nextCourse = courses.find((course) => course.academicYearId === yearId && (!nextTerm || course.terms.some(({ term }) => term.id === nextTerm))); setCourseId(nextCourse?.id ?? ""); setProjection(null); }}><option value="">All terms</option>{scopedTerms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></label>
        <label className={labelClass}>Course / unit<select className={field} value={courseId} onChange={(event) => { setCourseId(event.target.value); setProjection(null); }}><option value="">Select course</option>{scopedCourses.map((course) => <option key={course.id} value={course.id}>{course.code ? `${course.code} · ` : ""}{course.name}</option>)}</select></label>
      </section>

      <div className="grid gap-5 xl:grid-cols-[.9fr_1.1fr]">
        <AcademicAppearanceSolidSurface className="rounded-[22px] p-5 sm:p-6">
          <div className="flex items-center gap-2"><Activity size={17} className="text-[#F2CF86]"/><h2 className="font-semibold">Recovery opportunities</h2></div>
          <p className="mt-1 text-xs leading-5 text-white/50">{unresolved.length} missing, pending or disputed row{unresolved.length === 1 ? "" : "s"} in this selected scope.</p>
          <div className="mt-4 grid gap-2">{scopedRows.map((row) => <article key={row.assessmentId} className="rounded-xl border border-white/10 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-medium">{row.title}</p><p className="mt-1 text-xs text-white/45">{courses.find((course) => course.id === row.courseId)?.name ?? "Course"} · {row.category.toLowerCase()} · {row.availability.toLowerCase().replaceAll("_", " ")}</p></div><span className="rounded-full border border-white/10 px-2 py-1 text-[10px] text-white/55">{row.weightPercent === null ? "weight unavailable" : `${row.weightPercent}% weight`}</span></div><p className="mt-2 text-xs text-white/55">{row.availability === "MISSING" ? "Missing is not treated as a zero mark." : row.availability === "DISPUTED" ? "Disputed marks are excluded until resolved; no official result is changed here." : row.availability === "PENDING" ? "Awaiting a result; this view can only model a hypothetical replacement." : "A recorded result may be used for a hypothetical correction or improvement."}</p></article>)}{!scopedRows.length && <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/50">No results have been entered in this page session. Open Grades Tracker to add an explicitly unsaved planning row.</p>}</div>
          <p className="mt-4 flex gap-2 text-xs leading-5 text-white/45"><CircleHelp size={15} className="mt-0.5 shrink-0"/>Special and repeat attempts can be recorded in the tracker. This recovery engine exposes only its defined MAKEUP, CORRECTION, SUPPLEMENTARY and hypothetical-improvement scenarios; no institution-specific treatment is inferred.</p>
        </AcademicAppearanceSolidSurface>

        <AcademicAppearanceSolidSurface className="rounded-[22px] p-5 sm:p-6">
          <div className="flex items-center gap-2"><ArrowRightLeft size={17} className="text-[#F2CF86]"/><h2 className="font-semibold">Hypothetical scenario</h2></div>
          {!courseId ? <p className="mt-4 text-sm text-white/50">Choose a course to configure a scenario.</p> : !candidates.length ? <p className="mt-4 text-sm text-white/50">No assessment with a configured maximum is available to simulate. Add an assessment scale in Grades Tracker first.</p> : <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className={`${labelClass} sm:col-span-2`}>Assessment<select className={field} value={selected?.assessmentId ?? ""} onChange={(event) => { setAssessmentId(event.target.value); setProjection(null); }}>{candidates.map((row) => <option key={row.assessmentId} value={row.assessmentId}>{row.title} · {row.availability.toLowerCase().replaceAll("_", " ")}</option>)}</select></label>
            <label className={labelClass}>Scenario type<select className={field} value={scenarioType} onChange={(event) => { setScenarioType(event.target.value as ScenarioType); setProjection(null); }}><option value="MAKEUP">Makeup assessment</option><option value="CORRECTION">Correction preview</option><option value="HYPOTHETICAL_IMPROVEMENT">Hypothetical improvement</option><option value="SUPPLEMENTARY">Supplementary (policy required)</option></select></label>
            <label className={labelClass}>Hypothetical marks<input className={field} type="number" min="0" max={selected?.maximumMarks ?? undefined} step="any" value={hypotheticalMarks} onChange={(event) => { setHypotheticalMarks(event.target.value); setProjection(null); }} placeholder={`0–${selected?.maximumMarks ?? "maximum"}`}/></label>
            <button type="button" className={`${button} sm:col-span-2`} onClick={calculate}>Calculate session preview</button>
          </div>}
          {projection && <div className="mt-5 rounded-xl border border-[#D9A441]/20 bg-[#D9A441]/[.05] p-4" aria-live="polite">
            <p className="text-sm font-semibold text-amber-50">{projection.result.status === "OK" ? "Hypothetical result" : projection.result.status === "UNAVAILABLE_POLICY" ? "Policy unavailable" : "Scenario unavailable"}</p>
            <p className="mt-2 text-xs leading-5 text-white/65">{projection.result.reasons.join(" ") || scenarioResult?.assumptions.join(" ")}</p>
            {scenarioResult && <div className="mt-3 grid gap-2 sm:grid-cols-2"><Metric label="Current course contribution" value={fmt(scenarioResult.originalAggregate.value?.rawPercentage ?? scenarioResult.originalAggregate.provisionalValue?.rawPercentage)}/><Metric label="Projected contribution" value={fmt(projectedContribution)}/><Metric label="Target gap before" value={targetBefore?.value ? fmt(targetBefore.value.targetGap) : primaryGoal ? "Unavailable" : "No course percentage goal"}/><Metric label="Target gap after" value={targetAfter?.value ? fmt(targetAfter.value.targetGap) : primaryGoal ? "Unavailable" : "No course percentage goal"}/></div>}
            <p className="mt-3 text-xs text-white/45">Persisted: no. This scenario remains separate from academic results.</p>
          </div>}
          {projection?.result.status === "UNAVAILABLE_POLICY" && <p role="status" className="mt-3 text-xs text-amber-100/80">Supplementary results cannot be projected until a verified rule defines replacement/additive treatment and its cap.</p>}
        </AcademicAppearanceSolidSurface>
      </div>

      <AcademicAppearanceSurface className="mt-5 rounded-2xl p-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-medium">Current clean course performance: {fmt(currentContribution)}</p><a href="/dashboard/workspace/academics/grades" className={secondary}>Review Grades Tracker</a></div><p className="mt-1 text-xs text-white/45">{primaryGoal ? `Primary personal target: ${primaryGoal.targetValue}% · required remaining average ${targetBefore?.value?.requiredRemainingAverage === null ? "unavailable" : fmt(targetBefore?.value?.requiredRemainingAverage ?? undefined)}.` : "No active primary percentage target is set for this course."}</p></AcademicAppearanceSurface>
    </>}
  </div>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-white/10 bg-black/10 p-3"><p className="text-[10px] uppercase tracking-wide text-white/40">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums text-[#F2CF86]">{value}</p></div>;
}
