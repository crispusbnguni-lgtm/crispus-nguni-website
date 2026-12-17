"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, AlertCircle, BookOpen, Calculator, CircleHelp, Plus, RefreshCw, Trash2 } from "lucide-react";
import { calculateRequiredRemainingMarks, simulateRecovery } from "@/lib/academic-computation";
import {
  getEffectiveTrackerAssessments,
  getCourseAggregate,
  getPortfolioAverages,
  sumAssessmentWeights,
  validateTrackerAssessment,
  type TrackerAssessment,
  type TrackerAttempt,
  type TrackerCategory,
} from "@/lib/academic-grades-tracker-core";
import { AcademicAppearanceSolidSurface, AcademicAppearanceSurface } from "@/components/appearance/AcademicAppearanceProvider";
import { AcademicSectionNav } from "@/components/workspace/AcademicSectionNav";
import { AcademicGoalManagement } from "@/components/workspace/AcademicGoalManagement";
import { useAcademicSession } from "@/components/workspace/AcademicSessionProvider";

const categories: Array<{ value: TrackerCategory; label: string }> = [
  { value: "CAT", label: "CAT" }, { value: "EXAM", label: "Examination" },
  { value: "ASSIGNMENT", label: "Assignment" }, { value: "PRACTICAL", label: "Practical" },
  { value: "ORAL", label: "Oral" }, { value: "SUPPLEMENTARY", label: "Supplementary" },
  { value: "OTHER", label: "Other" },
];
const attempts: Array<{ value: TrackerAttempt; label: string }> = [
  { value: "ORDINARY", label: "Ordinary" }, { value: "REPEAT", label: "Repeat" },
  { value: "SUPPLEMENTARY", label: "Supplementary" }, { value: "SPECIAL", label: "Special examination" },
  { value: "MAKEUP", label: "Makeup" }, { value: "OTHER", label: "Other" },
];
const statuses = [
  ["AVAILABLE", "Completed result"], ["PENDING", "Pending result"], ["MISSING", "Missing assessment"],
  ["NOT_YET_DUE", "Not yet due"], ["DISPUTED", "Disputed result"], ["UNCONFIGURED", "Not configured"],
] as const;
const field = "min-h-11 w-full rounded-xl border border-white/12 bg-[#11141d] px-3 text-sm text-white outline-none transition focus-visible:ring-2 focus-visible:ring-[#D9A441]";
const labelClass = "grid gap-1.5 text-xs font-medium text-white/65";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#D9A441] px-4 text-sm font-semibold text-[#17130a] transition hover:bg-[#efc46f] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2cf86]";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/12 px-3 text-xs font-medium text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]";

function numberOrNull(value: string) { return value.trim() === "" ? null : Number(value); }
function makeId(prefix: string) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }
function format(value: number | undefined, digits = 1) { return value === undefined || !Number.isFinite(value) ? "—" : `${value.toFixed(digits)}%`; }
function stateLabel(value: string) { return statuses.find(([key]) => key === value)?.[1] ?? value; }

export function AcademicGradesTracker() {
  const { years, terms, courses, yearId, setYearId, termId, setTermId, courseId, setCourseId, assessments, setAssessments, loading, error, loadWorkspace } = useAcademicSession();
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [projection, setProjection] = useState<string | null>(null);
  const [target, setTarget] = useState("75");
  const [projectionMarks, setProjectionMarks] = useState("");
  const [projectionAssessmentId, setProjectionAssessmentId] = useState("");
  const [projectionType, setProjectionType] = useState<"MAKEUP" | "CORRECTION" | "HYPOTHETICAL_IMPROVEMENT" | "SUPPLEMENTARY">("HYPOTHETICAL_IMPROVEMENT");
  const [showTargets, setShowTargets] = useState(false);

  useEffect(() => {
    const syncTargetView = () => setShowTargets(window.location.hash === "#targets");
    syncTargetView();
    window.addEventListener("hashchange", syncTargetView);
    return () => window.removeEventListener("hashchange", syncTargetView);
  }, []);

  useEffect(() => {
    if (!showTargets) return;
    window.requestAnimationFrame(() => document.getElementById("targets")?.scrollIntoView({ block: "start" }));
  }, [showTargets]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const scopedTerms = useMemo(() => terms.filter((term) => term.academicYearId === yearId), [terms, yearId]);
  const scopedCourses = useMemo(() => courses.filter((course) => course.academicYearId === yearId && (!termId || course.terms.some(({ term }) => term.id === termId))), [courses, yearId, termId]);
  const selectedCourse = courses.find((course) => course.id === courseId);
  const selectedRows = assessments.filter((row) => scopedCourses.some((course) => course.id === row.courseId));
  const averages = useMemo(() => getPortfolioAverages(courses, assessments, yearId || undefined, termId || undefined), [courses, assessments, yearId, termId]);
  const yearAverages = useMemo(() => getPortfolioAverages(courses, assessments, yearId || undefined), [courses, assessments, yearId]);
  const cumulativeAverages = useMemo(() => getPortfolioAverages(courses, assessments), [courses, assessments]);
  const selectedAggregate = selectedCourse ? getCourseAggregate(selectedCourse.id, assessments, termId || undefined) : null;
  const currentPercentage = selectedAggregate?.status === "OK" ? selectedAggregate.value?.rawPercentage : selectedAggregate?.provisionalValue?.rawPercentage;
  const eligibleRows = assessments.filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED");
  const currentAttempt = selectedCourse ? assessments.filter((row) => row.courseId === selectedCourse.id && (!termId || row.termId === termId)) : [];
  const effectiveAttempt = getEffectiveTrackerAssessments(currentAttempt);

  async function refresh() {
    await loadWorkspace(true);
    setNotice("Academic years, semesters, and courses refreshed. Session results and goals were retained.");
  }

  function addAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setFormError(""); setNotice("");
    const form = new FormData(event.currentTarget);
    const status = String(form.get("availability")) as TrackerAssessment["availability"];
    const previousId = String(form.get("correctsResultId") || "");
    const maximumMarks = status === "UNCONFIGURED" ? null : numberOrNull(String(form.get("maximumMarks") ?? ""));
    const obtainedMarks = status === "AVAILABLE" || status === "CORRECTED" || status === "DISPUTED" ? numberOrNull(String(form.get("obtainedMarks") ?? "")) : null;
    const next: TrackerAssessment = {
      assessmentId: makeId("assessment"), courseId, termId: termId || null, title: String(form.get("title") ?? "").trim(),
      category: String(form.get("category")) as TrackerCategory, maximumMarks,
      weightPercent: numberOrNull(String(form.get("weightPercent") ?? "")), availability: status,
      obtainedMarks, outcome: String(form.get("outcome")) as TrackerAssessment["outcome"],
      attemptType: String(form.get("attemptType")) as TrackerAttempt, attemptId: makeId("attempt"),
      correctsResultId: status === "CORRECTED" ? previousId : null,
    };
    const errors = validateTrackerAssessment(next);
    if (status === "CORRECTED" && !previousId) errors.push("Select the result this correction replaces.");
    if (errors.length) { setFormError(errors[0]); return; }
    const courseWeight = sumAssessmentWeights(getEffectiveTrackerAssessments(assessments.filter((row) => row.courseId === courseId && (!termId || row.termId === termId))));
    if (next.weightPercent !== null && courseWeight + next.weightPercent > 100.000000001) { setFormError("Configured assessment weights would exceed 100%. Adjust an existing weight first."); return; }
    setAssessments((items) => [...items, next]);
    setNotice("Added to this page only. It is not saved and will be cleared if you leave or refresh.");
    event.currentTarget.reset();
  }

  function runProjection() {
    setProjection(null); setFormError("");
    const base = effectiveAttempt.map((row) => ({
      assessmentId: row.assessmentId, courseId: row.courseId, category: row.category,
      maximumMarks: row.maximumMarks, weightPercent: row.weightPercent,
      availability: row.availability, obtainedMarks: row.availability === "DISPUTED" ? null : row.obtainedMarks,
      verification: row.availability === "DISPUTED" ? "DISPUTED" as const : "SELF_REPORTED" as const,
      outcome: row.outcome, attemptId: row.attemptId, correctsResultId: row.correctsResultId,
    }));
    const selected = effectiveAttempt.find((row) => row.assessmentId === projectionAssessmentId);
    if (!selected || !selected.maximumMarks || projectionMarks.trim() === "") { setFormError("Choose a configured assessment and enter hypothetical marks."); return; }
    const hypothetical = Number(projectionMarks);
    const result = simulateRecovery({
      contractVersion: 1, scenarioId: makeId("scenario"), scenarioType: projectionType,
      treatment: "REPLACE_FOR_PROJECTION", courseId: selected.courseId, assessments: base,
      assessmentId: selected.assessmentId, hypotheticalObtainedMarks: hypothetical,
      hypotheticalMaximumMarks: selected.maximumMarks, attemptId: makeId("projection-attempt"),
    });
    if (result.status === "UNAVAILABLE_POLICY") { setProjection("Supplementary projection is unavailable until a verified institutional supplementary rule is configured."); return; }
    if (!result.value) { setFormError(result.reasons.join(" ") || "Scenario could not be calculated."); return; }
    const before = result.value.originalAggregate.value?.rawPercentage ?? result.value.originalAggregate.provisionalValue?.rawPercentage;
    const after = result.value.projectedAggregate.value?.rawPercentage ?? result.value.projectedAggregate.provisionalValue?.rawPercentage;
    setProjection(`Hypothetical ${projectionType.toLowerCase().replaceAll("_", " ")} result: ${format(before)} current contribution → ${format(after)} projected contribution. This does not change any entry.`);
  }

  const weightTotal = sumAssessmentWeights(effectiveAttempt);
  const completedWeight = sumAssessmentWeights(effectiveAttempt.filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED"));
  const remainingWeight = Math.max(0, 100 - completedWeight);
  const required = currentPercentage !== undefined && target.trim() !== "" && remainingWeight > 0 ? calculateRequiredRemainingMarks({ contractVersion: 1, currentContribution: currentPercentage, completedWeightPercent: completedWeight, remainingWeightPercent: remainingWeight, targetPercent: Number(target), maximumMarks: 100 }) : null;

  return <div className="mx-auto w-full max-w-7xl px-4 pb-12 pt-5 sm:px-6 lg:px-8">
    <div className="mb-5"><AcademicSectionNav active={showTargets ? "targets" : "grades"}/></div>
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-xs font-semibold uppercase tracking-[.16em] text-[#E7BF6D]">Academic workspace</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Grades Tracker</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/55">Enter assessment results, see transparent course calculations, and plan personal goals.</p></div>
      <button type="button" className={secondary} onClick={() => void refresh()} disabled={loading}><RefreshCw size={14} className={loading ? "animate-spin" : ""}/>Refresh workspace</button>
    </header>

    <div role="status" className="mb-5 flex gap-3 rounded-2xl border border-amber-200/20 bg-amber-100/[.06] p-4 text-sm text-amber-50/85"><AlertCircle size={17} className="mt-0.5 shrink-0 text-amber-200"/><div><strong className="font-semibold">Not saved yet.</strong> Results and personal targets stay in this page’s memory and clear when you leave or refresh. Nothing is written to browser storage or the database.</div></div>
    {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-sm text-rose-100">{error}</div>}
    {notice && <p role="status" className="mb-4 text-sm text-emerald-100">{notice}</p>}
    {formError && <p role="alert" className="mb-4 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-100">{formError}</p>}
    {loading ? <div role="status" className="rounded-2xl border border-white/10 p-8 text-center text-sm text-white/55">Loading your academic years, semesters, and courses…</div> : !years.length || !courses.length ? <section className="rounded-2xl border border-dashed border-white/15 p-8"><BookOpen className="text-[#E7BF6D]"/><h2 className="mt-3 font-semibold">Set up your academic workspace</h2><p className="mt-2 text-sm leading-6 text-white/55">Add an academic year, semester, and course in Courses first. This tracker reads those existing records and does not create a second account or course list.</p></section> : <>
      <section className="mb-5 grid gap-3 rounded-2xl border border-white/10 bg-white/[.025] p-4 sm:grid-cols-3">
        <label className={labelClass}>Academic year<select className={field} value={yearId} onChange={(event) => { setYearId(event.target.value); setTermId(""); const next = courses.find((course) => course.academicYearId === event.target.value); setCourseId(next?.id ?? ""); }}><option value="">Select year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.isCurrent ? " · current" : ""}</option>)}</select></label>
        <label className={labelClass}>Semester<select className={field} value={termId} onChange={(event) => { const nextTermId = event.target.value; setTermId(nextTermId); const nextCourses = courses.filter((course) => course.academicYearId === yearId && (!nextTermId || course.terms.some(({ term }) => term.id === nextTermId))); if (!nextCourses.some((course) => course.id === courseId)) setCourseId(nextCourses[0]?.id ?? ""); }}><option value="">All semesters</option>{scopedTerms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></label>
        <label className={labelClass}>Course / unit<select className={field} value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="">Select course</option>{scopedCourses.map((course) => <option key={course.id} value={course.id}>{course.code ? `${course.code} · ` : ""}{course.name}</option>)}</select></label>
      </section>

      <div className="flex flex-col">
      <section className="order-3 mb-5 grid gap-3 sm:grid-cols-2 xl:order-2 xl:grid-cols-3" aria-label="Performance summary">
        <Metric title="Semester mean" value={termId ? format(averages.cleanEqual.value?.average) : "Select semester"} detail={termId ? "Clean completed results · equal course weight" : "Choose a semester to see its mean"}/>
        <Metric title="Academic year mean" value={format(yearAverages.cleanEqual.value?.average)} detail="Clean completed results · equal course weight"/>
        <Metric title="Cumulative mean" value={format(cumulativeAverages.cleanEqual.value?.average)} detail="Across entered clean completed results"/>
        <Metric title="Credit-weighted mean" value={format((termId ? averages : yearAverages).cleanCredit.value?.average)} detail={(termId ? averages : yearAverages).cleanCredit.status === "INCOMPLETE" ? "Add course credits to complete" : "Based on course credits"}/>
        <Metric title="Official performance" value="Unavailable" detail="A verified institution policy is not connected"/>
        <Metric title="Projected performance" value="On request" detail="Use a recovery scenario below; projections never replace results"/>
      </section>

      <div id={showTargets ? "targets" : undefined} className={`order-2 grid gap-5 xl:order-3 ${showTargets ? "" : "xl:grid-cols-[1.05fr_.95fr]"}`}>
        {!showTargets && <div className="grid content-start gap-5">
          <AcademicAppearanceSolidSurface className="rounded-[22px] p-5 sm:p-6">
            <div className="mb-4 flex items-start gap-3"><span className="rounded-xl bg-[#D9A441]/10 p-2 text-[#F2CF86]"><Plus size={17}/></span><div><h2 className="font-semibold">Record an assessment</h2><p className="mt-1 text-xs leading-5 text-white/45">Assessment identity, scale, weight, result state, and attempt type remain independent of the planner.</p></div></div>
            {!courseId ? <p className="rounded-xl border border-white/10 p-4 text-sm text-white/50">Select or add a course before entering assessments.</p> : <form onSubmit={addAssessment} className="grid gap-3 sm:grid-cols-2">
              <label className={`${labelClass} sm:col-span-2`}>Assessment name<input name="title" required maxLength={120} placeholder="e.g. CAT 1, final examination" className={field}/></label>
              <label className={labelClass}>Assessment type<select name="category" className={field}>{categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
              <label className={labelClass}>Attempt<select name="attemptType" className={field}>{attempts.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
              <label className={labelClass}>Result state<select name="availability" className={field}>{statuses.map(([key, label]) => <option key={key} value={key}>{label}</option>)}<option value="CORRECTED">Corrected result</option></select></label>
              <label className={labelClass}>Outcome<select name="outcome" className={field}><option value="UNKNOWN">Not specified</option><option value="PASS">Reported pass</option><option value="FAIL">Reported fail</option></select></label>
              <label className={labelClass}>Maximum marks<input name="maximumMarks" type="number" min="0.01" max="1000000" step="any" className={field} placeholder="e.g. 30"/></label>
              <label className={labelClass}>Assessment weight<input name="weightPercent" type="number" min="0" max="100" step="any" className={field} placeholder="e.g. 20%"/></label>
              <label className={labelClass}>Obtained marks<input name="obtainedMarks" type="number" min="0" step="any" className={field} placeholder="0 is a valid result"/></label>
              <label className={labelClass}>Correction replaces<select name="correctsResultId" className={field}><option value="">Not a correction</option>{effectiveAttempt.map((row) => <option key={row.assessmentId} value={row.assessmentId}>{row.title} · {row.attemptType.toLowerCase()}</option>)}</select></label>
              <div className="sm:col-span-2"><button className={button}><Plus size={15}/>Add result to this session</button></div>
            </form>}
          </AcademicAppearanceSolidSurface>

          <AcademicAppearanceSolidSurface className="rounded-[22px] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{selectedCourse ? `${selectedCourse.code ? `${selectedCourse.code} · ` : ""}${selectedCourse.name}` : "Course results"}</h2><p className="mt-1 text-xs leading-5 text-white/45">Course total uses configured component weights exactly; incomplete weights and results are never renormalized.</p></div><span className="shrink-0 rounded-full border border-white/10 px-3 py-1.5 text-xs text-white/65">{selectedAggregate?.status === "OK" ? format(selectedAggregate.value?.rawPercentage) : selectedAggregate?.provisionalValue ? `${format(selectedAggregate.provisionalValue.rawPercentage)} partial` : "No completed results"}</span></div>
            {selectedCourse && <p className="mt-3 text-xs text-white/45">Configured weight: {weightTotal.toFixed(1)}% · Remaining: {Math.max(0, 100 - weightTotal).toFixed(1)}% · Course credits: {selectedCourse.credits ?? "not set"}</p>}
            <div className="mt-4 grid gap-2">{currentAttempt.map((row) => <article key={row.assessmentId} className="rounded-xl border border-white/10 bg-black/10 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium">{row.title}</p><p className="mt-1 text-xs text-white/45">{categories.find((item) => item.value === row.category)?.label} · {attempts.find((item) => item.value === row.attemptType)?.label} · {stateLabel(row.availability)}</p></div><button type="button" aria-label={`Remove unsaved ${row.title}`} className="rounded-lg p-2 text-white/40 hover:bg-white/10 hover:text-white" onClick={() => setAssessments((items) => items.filter((item) => item.assessmentId !== row.assessmentId))}><Trash2 size={14}/></button></div><div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/60"><span>{row.obtainedMarks === null ? "No marks entered" : `${row.obtainedMarks} / ${row.maximumMarks} marks`}</span><span>{row.weightPercent === null ? "Weight not set" : `${row.weightPercent}% weight`}</span>{row.obtainedMarks !== null && row.maximumMarks && row.weightPercent !== null && <span className="text-[#F2CF86]">Contribution {format(row.obtainedMarks / row.maximumMarks * row.weightPercent)}</span>}{row.availability === "DISPUTED" && <span className="text-amber-100">Excluded from clean mean while disputed</span>}{row.outcome === "FAIL" && <span className="text-amber-100">User-reported failure; official treatment unavailable</span>}{row.correctsResultId && <span>Correction of {currentAttempt.find((item) => item.assessmentId === row.correctsResultId)?.title ?? "earlier result"}</span>}</div></article>)}{!currentAttempt.length && <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/45">No session results yet. Existing assignment grades and planned examination scores are not imported automatically.</p>}</div>
            {selectedAggregate?.status === "INCOMPLETE" && <p className="mt-3 text-xs leading-5 text-amber-100/75">Incomplete calculation: {selectedAggregate.reasons.join(" · ")}. The displayed partial contribution is not a completed course total.</p>}
            <div className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-[190px_1fr]"><label className={labelClass}>Planning target (%)<input className={field} type="number" min="0" max="100" step="any" value={target} onChange={(event) => setTarget(event.target.value)}/></label><p aria-live="polite" className="self-end pb-2 text-xs leading-5 text-white/55">{required?.value ? `Required average across remaining weight: ${format(required.value.requiredPercentageOfRemainingAssessment)} · maximum achievable ${format(required.value.maximumAchievable)} · ${required.value.feasible ? "feasible" : "above the 100% ceiling"}.` : remainingWeight === 0 ? "All assessment weight is completed; no remaining result can change this target." : "Enter a completed result and a target to estimate the marks needed. This is a personal planning calculation."}</p></div>
          </AcademicAppearanceSolidSurface>
        </div>}

        <div className="grid content-start gap-5">
          {!showTargets && <AcademicAppearanceSolidSurface className="rounded-[22px] p-5 sm:p-6">
            <div className="flex items-center gap-2"><Calculator size={17} className="text-[#F2CF86]"/><h2 className="font-semibold">What-if recovery</h2></div><p className="mt-1 text-xs leading-5 text-white/45">Explore a hypothetical replacement. It never changes your recorded entry. Supplementary rules require a verified policy.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className={labelClass}>Assessment<select className={field} value={projectionAssessmentId} onChange={(event) => setProjectionAssessmentId(event.target.value)}><option value="">Choose component</option>{currentAttempt.filter((row) => row.maximumMarks !== null).map((row) => <option key={row.assessmentId} value={row.assessmentId}>{row.title}</option>)}</select></label><label className={labelClass}>Scenario<select className={field} value={projectionType} onChange={(event) => setProjectionType(event.target.value as typeof projectionType)}><option value="HYPOTHETICAL_IMPROVEMENT">Hypothetical improvement</option><option value="MAKEUP">Makeup</option><option value="CORRECTION">Correction preview</option><option value="SUPPLEMENTARY">Supplementary</option></select></label><label className={labelClass}>Hypothetical marks<input className={field} type="number" min="0" step="any" value={projectionMarks} onChange={(event) => setProjectionMarks(event.target.value)} placeholder="Enter marks"/></label><div className="flex items-end"><button type="button" onClick={runProjection} className={secondary}><Activity size={14}/>Calculate preview</button></div></div>
            {projection && <p role="status" className="mt-3 rounded-xl border border-[#D9A441]/20 bg-[#D9A441]/[.06] p-3 text-sm leading-6 text-amber-50">{projection}</p>}
          </AcademicAppearanceSolidSurface>}

          <AcademicGoalManagement compact={showTargets} />
        </div>
      </div>
      </div>

      <section className="mt-5 rounded-2xl border border-white/10 bg-white/[.025] p-5"><div className="flex items-start gap-3"><CircleHelp size={17} className="mt-0.5 shrink-0 text-white/45"/><div><h2 className="text-sm font-semibold">How to read these figures</h2><ul className="mt-2 grid gap-1.5 text-xs leading-5 text-white/50 sm:grid-cols-2"><li>Official GPA, CGPA, classification, rounding, and supplementary treatment are unavailable without a verified policy.</li><li>Clean results include only entered numeric results; missing, pending, and disputed entries remain separately visible.</li><li>Reported failures remain visible and contribute to the entered score; their official treatment is not inferred.</li><li>Projected outcomes are hypothetical scenarios. Existing planner records are never imported as confirmed results.</li><li>{eligibleRows.length} completed numeric entr{eligibleRows.length === 1 ? "y" : "ies"} currently in this unsaved session; {selectedRows.filter((row) => row.availability === "MISSING").length} missing, {selectedRows.filter((row) => row.availability === "PENDING").length} pending, {selectedRows.filter((row) => row.availability === "DISPUTED").length} disputed.</li></ul></div></div></section>
    </>}
  </div>;
}

function Metric({ title, value, detail }: { title: string; value: string; detail: string }) {
  return <AcademicAppearanceSurface className="min-h-28 p-4"><p className="text-[11px] font-medium uppercase tracking-[.12em] text-white/45">{title}</p><p className="mt-2 text-xl font-semibold tabular-nums text-[#F2CF86]">{value}</p><p className="mt-1 text-xs leading-5 text-white/45">{detail}</p></AcademicAppearanceSurface>;
}
