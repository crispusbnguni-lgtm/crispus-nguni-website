"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Plus, Target } from "lucide-react";
import { AcademicAppearanceSolidSurface } from "@/components/appearance/AcademicAppearanceProvider";
import {
  calculatePersonalPercentageGoal,
  getCourseAggregate,
  getPortfolioAverages,
  sumAssessmentWeights,
  validateTrackerGoal,
  type TrackerGoal,
} from "@/lib/academic-grades-tracker-core";
import { useAcademicSession } from "@/components/workspace/AcademicSessionProvider";

const field = "min-h-11 w-full rounded-xl border border-white/12 bg-[#11141d] px-3 text-sm text-white outline-none transition focus-visible:ring-2 focus-visible:ring-[#D9A441]";
const labelClass = "grid gap-1.5 text-xs font-medium text-white/65";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/12 px-3 text-xs font-medium text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]";

function format(value: number | undefined) {
  return value === undefined || !Number.isFinite(value) ? "Unavailable" : `${value.toFixed(1)}%`;
}

export function AcademicGoalManagement({ compact = false }: { compact?: boolean }) {
  const { years, terms, courses, yearId, termId, courseId, assessments, goals, setGoals, goalHistory, setGoalHistory } = useAcademicSession();
  const [goalScope, setGoalScope] = useState<TrackerGoal["scope"]>(courses.length ? "COURSE" : "CUMULATIVE");
  const [goalMetric, setGoalMetric] = useState<TrackerGoal["metric"]>("PERCENTAGE_MEAN");
  const [goalValue, setGoalValue] = useState("75");
  const [goalStart, setGoalStart] = useState(new Date().toISOString().slice(0, 10));
  const [goalEnd, setGoalEnd] = useState("");
  const [primary, setPrimary] = useState(true);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [customScopeLabel, setCustomScopeLabel] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const averagesByYear = useMemo(() => new Map(years.filter((year) => goals.some((goal) => goal.scope === "ACADEMIC_YEAR" && goal.scopeId === year.id)).map((year) => [year.id, getPortfolioAverages(courses, assessments, year.id)])), [years, goals, courses, assessments]);
  const averagesByTerm = useMemo(() => new Map(terms.filter((term) => goals.some((goal) => (goal.scope === "TERM" || goal.scope === "SEMESTER") && goal.scopeId === term.id)).map((term) => [term.id, getPortfolioAverages(courses, assessments, term.academicYearId, term.id)])), [terms, goals, courses, assessments]);
  const cumulativeAverage = useMemo(() => goals.some((goal) => goal.scope === "CUMULATIVE") ? getPortfolioAverages(courses, assessments).cleanEqual.value?.average : undefined, [goals, courses, assessments]);

  function addGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    setNotice("");
    const previous = goals.find((goal) => goal.goalId === editingGoalId) ?? null;
    const scopeId = goalScope === "COURSE" ? courseId : goalScope === "SEMESTER" || goalScope === "TERM" ? termId : goalScope === "ACADEMIC_YEAR" ? yearId : goalScope === "CUSTOM" ? `custom:${customScopeLabel.trim()}` : "cumulative";
    const numeric = goalMetric === "PERCENTAGE_MEAN" || goalMetric === "GPA" || goalMetric === "CGPA" ? Number(goalValue) : goalValue.trim();
    const next: TrackerGoal = {
      goalId: previous?.goalId ?? `goal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
      scope: goalScope,
      scopeId,
      metric: goalMetric,
      targetValue: numeric,
      effectiveFrom: goalStart,
      effectiveTo: goalEnd || null,
      primary,
      policyId: null,
      policyVersion: null,
      revision: previous ? previous.revision + 1 : 0,
      status: previous?.status ?? "ACTIVE",
    };
    const errors = validateTrackerGoal(goals, next);
    if (errors.length) {
      setFormError(errors[0]);
      return;
    }
    if (previous) {
      setGoalHistory((items) => [...items, previous]);
      setGoals((items) => items.map((item) => item.goalId === previous.goalId ? next : item));
      setNotice("Personal goal revision added to this page session only; it is not saved.");
    } else {
      setGoals((items) => [...items, next]);
      setNotice("Personal goal added to this page session only; it is not saved.");
    }
    setEditingGoalId(null);
    setGoalValue(goalMetric === "CLASSIFICATION" || goalMetric === "CUSTOM" ? "" : "75");
  }

  function beginEdit(goal: TrackerGoal) {
    setEditingGoalId(goal.goalId);
    setGoalScope(goal.scope);
    setGoalMetric(goal.metric);
    setGoalValue(String(goal.targetValue));
    setGoalStart(goal.effectiveFrom);
    setGoalEnd(goal.effectiveTo ?? "");
    setPrimary(goal.primary);
    setCustomScopeLabel(goal.scope === "CUSTOM" ? goal.scopeId.replace(/^custom:/, "") : "");
    setFormError("");
    setNotice("");
  }

  function archive(goal: TrackerGoal) {
    if (goal.status === "ARCHIVED") return;
    const archived = { ...goal, status: "ARCHIVED" as const, revision: goal.revision + 1, primary: false };
    setGoals((items) => items.map((item) => item.goalId === goal.goalId ? archived : item));
    setGoalHistory((items) => [...items, archived]);
    if (editingGoalId === goal.goalId) setEditingGoalId(null);
    setNotice("Goal archived in this page session only; it is not saved.");
  }

  function currentFor(goal: TrackerGoal) {
    if (goal.scope === "COURSE") {
      const result = getCourseAggregate(goal.scopeId, assessments);
      return result?.value?.rawPercentage ?? result?.provisionalValue?.rawPercentage;
    }
    if (goal.scope === "TERM" || goal.scope === "SEMESTER") return averagesByTerm.get(goal.scopeId)?.cleanEqual.value?.average;
    if (goal.scope === "ACADEMIC_YEAR") return averagesByYear.get(goal.scopeId)?.cleanEqual.value?.average;
    if (goal.scope === "CUMULATIVE") return cumulativeAverage;
    return undefined;
  }

  return (
    <AcademicAppearanceSolidSurface className={compact ? "rounded-[22px] p-4 sm:p-5" : "rounded-[22px] p-5 sm:p-6"}>
      <div className="flex items-center gap-2"><Target size={17} className="text-[#F2CF86]"/><h2 className="font-semibold">Goal management</h2></div>
      <p className="mt-1 text-xs leading-5 text-white/50">Personal objectives do not imply official standing. GPA and classification rules remain unavailable without a verified institutional policy.</p>
      {formError && <p role="alert" className="mt-3 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-100">{formError}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-emerald-100">{notice}</p>}

      <form onSubmit={addGoal} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Scope<select className={field} value={goalScope} onChange={(event) => setGoalScope(event.target.value as TrackerGoal["scope"])}><option value="COURSE" disabled={!courses.length}>Course / unit</option><option value="SEMESTER" disabled={!terms.length}>Semester / term</option><option value="ACADEMIC_YEAR" disabled={!years.length}>Academic year</option><option value="CUMULATIVE">Cumulative programme</option><option value="CUSTOM">Custom scope</option></select></label>
        {goalScope === "CUSTOM" && <label className={labelClass}>Custom scope name<input className={field} required maxLength={120} value={customScopeLabel} onChange={(event) => setCustomScopeLabel(event.target.value)} placeholder="e.g. Second-year core units"/></label>}
        <label className={labelClass}>Target type<select className={field} value={goalMetric} onChange={(event) => setGoalMetric(event.target.value as TrackerGoal["metric"])}><option value="PERCENTAGE_MEAN">Percentage mean</option><option value="GPA">Personal GPA target</option><option value="CGPA">Personal CGPA target</option><option value="CLASSIFICATION">Classification label</option><option value="CUSTOM">Custom target</option></select></label>
        <label className={labelClass}>{goalMetric === "CLASSIFICATION" || goalMetric === "CUSTOM" ? "Target label" : "Target value"}<input className={field} required={goalMetric === "CLASSIFICATION" || goalMetric === "CUSTOM"} list={goalMetric === "CLASSIFICATION" ? "academic-classification-targets" : undefined} value={goalValue} onChange={(event) => setGoalValue(event.target.value)} type={goalMetric === "CLASSIFICATION" || goalMetric === "CUSTOM" ? "text" : "number"} min={goalMetric === "PERCENTAGE_MEAN" ? 0 : undefined} max={goalMetric === "PERCENTAGE_MEAN" ? 100 : undefined} step="any" placeholder={goalMetric === "CLASSIFICATION" ? "Choose or enter a personal label" : goalMetric === "PERCENTAGE_MEAN" ? "0–100%" : "Enter your target"}/>{goalMetric === "CLASSIFICATION" && <datalist id="academic-classification-targets"><option value="First Class Honours"/><option value="Second Class Upper"/><option value="Second Class Lower"/><option value="Pass"/></datalist>}</label>
        <label className={`${labelClass} flex-row items-center gap-2 self-end pb-3`}><input type="checkbox" checked={primary} onChange={(event) => setPrimary(event.target.checked)} className="accent-[#D9A441]"/>Primary goal for this scope</label>
        <label className={labelClass}>Starts<input className={field} type="date" value={goalStart} onChange={(event) => setGoalStart(event.target.value)} required/></label>
        <label className={labelClass}>Ends (optional)<input className={field} type="date" value={goalEnd} onChange={(event) => setGoalEnd(event.target.value)}/></label>
        <div className="flex flex-wrap gap-2 sm:col-span-2"><button className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#D9A441] px-4 text-sm font-semibold text-[#17130a] hover:bg-[#efc46f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2cf86]"><Plus size={15}/>{editingGoalId ? "Revise goal" : "Add goal"}</button>{editingGoalId && <button type="button" className={secondary} onClick={() => setEditingGoalId(null)}>Cancel revision</button>}</div>
      </form>

      <div className="mt-4 grid gap-2">
        {goals.map((goal) => {
          const current = currentFor(goal);
          const gap = typeof goal.targetValue === "number" && current !== undefined ? goal.targetValue - current : undefined;
          const selectedCourse = goal.scope === "COURSE" ? courses.find((course) => course.id === goal.scopeId) : undefined;
          const courseRows = assessments.filter((row) => row.courseId === goal.scopeId);
          const completedWeight = sumAssessmentWeights(courseRows.filter((row) => row.availability === "AVAILABLE" || row.availability === "CORRECTED"));
          const targetPlan = goal.metric === "PERCENTAGE_MEAN" && selectedCourse && current !== undefined
            ? calculatePersonalPercentageGoal(current, completedWeight, Number(goal.targetValue))
            : null;
          return <article key={goal.goalId} className="rounded-xl border border-white/10 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-medium">{typeof goal.targetValue === "number" ? `${goal.targetValue}${goal.metric === "PERCENTAGE_MEAN" ? "%" : ""}` : goal.targetValue}</p><p className="mt-1 text-xs text-white/45">{goal.scope === "CUSTOM" ? goal.scopeId.replace(/^custom:/, "") : goal.scope.toLowerCase().replaceAll("_", " ")} · {goal.metric.toLowerCase().replaceAll("_", " ")} · {goal.effectiveFrom}{goal.effectiveTo ? ` to ${goal.effectiveTo}` : " onward"} · revision {goal.revision}</p></div><div className="flex flex-wrap items-center gap-2">{goal.primary && goal.status === "ACTIVE" && <span className="rounded-full border border-[#D9A441]/25 px-2 py-1 text-[10px] text-[#F2CF86]">Primary</span>}<span className={`rounded-full border px-2 py-1 text-[10px] ${goal.status === "ARCHIVED" ? "border-white/10 text-white/40" : "border-emerald-200/20 text-emerald-100/70"}`}>{goal.status.toLowerCase().replaceAll("_", " ")}</span></div></div>
            {goal.metric === "PERCENTAGE_MEAN" && current !== undefined && <p className="mt-2 text-xs leading-5 text-white/65">Current clean performance {format(current)}{gap !== undefined ? gap > 0 ? ` · shortfall ${format(gap)}` : " · personal target met" : ""}{targetPlan?.value ? ` · required remaining average ${format(targetPlan.value.requiredRemainingAverage ?? undefined)} · ${targetPlan.value.feasible ? "within the 100% planning ceiling" : "above the 100% ceiling"}` : ""}</p>}
            {goal.metric === "PERCENTAGE_MEAN" && current === undefined && <p className="mt-2 text-xs text-white/50">Progress unavailable until eligible clean results exist for this scope.</p>}
            {(goal.metric === "CLASSIFICATION" || goal.metric === "GPA" || goal.metric === "CGPA") && <p className="mt-2 text-xs text-amber-100/75">Personal target only. Official calculation and feasibility require a verified institutional policy.</p>}
            {goal.status !== "ARCHIVED" && <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => beginEdit(goal)}>Revise</button><button type="button" className={secondary} onClick={() => archive(goal)}>Archive</button></div>}
          </article>;
        })}
        {!goals.length && <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/45">No goals in this page session. Add a personal goal above; it clears when you leave or refresh.</p>}
        {goalHistory.length > 0 && <details className="rounded-xl border border-white/10 p-3"><summary className="cursor-pointer text-xs font-medium text-white/60">Goal history ({goalHistory.length})</summary><div className="mt-3 grid gap-2">{goalHistory.map((previous, index) => <p key={`${previous.goalId}-${previous.revision}-${index}`} className="text-xs text-white/45">{previous.targetValue}{previous.metric === "PERCENTAGE_MEAN" ? "%" : ""} · {previous.scope.toLowerCase().replaceAll("_", " ")} · revision {previous.revision}{previous.status === "ARCHIVED" ? " · archived" : ""}</p>)}</div></details>}
      </div>
    </AcademicAppearanceSolidSurface>
  );
}
