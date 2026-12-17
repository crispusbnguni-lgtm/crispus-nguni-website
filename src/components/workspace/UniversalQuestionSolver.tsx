"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";
import { MathLiveQuestionInput } from "@/components/workspace/MathLiveQuestionInput";
import { SafeMath } from "@/components/workspace/SafeMath";
import { UQS_LIMITS, type InterpretationOverride, type SessionEntry, type UniversalQuestionResult } from "@/lib/product/question-solver/contracts";
import { runUniversalQuestion } from "@/lib/product/question-solver/solver";

const OVERRIDE_OPTIONS: ReadonlyArray<{ value: InterpretationOverride; label: string }> = [
  { value: "auto", label: "Auto-detect interpretation" },
  { value: "expression", label: "Numeric / scientific expression" },
  { value: "equation", label: "Single equation" },
  { value: "system", label: "Simultaneous equations" },
  { value: "complex", label: "Complex arithmetic" },
  { value: "matrix", label: "Matrix operation" },
  { value: "vector", label: "Vector operation" },
  { value: "conversion", label: "Unit conversion" },
  { value: "formula", label: "Formula / word problem" },
  { value: "decimal", label: "High-precision decimal / finance" },
  { value: "symbolic", label: "Symbolic algebra / calculus" },
];

const STATUS_STYLES: Record<UniversalQuestionResult["status"], string> = {
  solved: "border-emerald-300/30 bg-emerald-400/10 text-emerald-100",
  "solved-with-verification-flag": "border-amber-300/35 bg-amber-400/10 text-amber-100",
  "needs-clarification": "border-sky-300/35 bg-sky-400/10 text-sky-100",
  unsupported: "border-white/20 bg-white/[.06] text-white/75",
  invalid: "border-rose-300/35 bg-rose-400/10 text-rose-100",
};

const STATUS_LABELS: Record<UniversalQuestionResult["status"], string> = {
  solved: "Solved · independently verified",
  "solved-with-verification-flag": "Solved · verification flagged",
  "needs-clarification": "Needs clarification",
  unsupported: "Unsupported in this round",
  invalid: "Could not process input",
};

function clampedList(items: readonly string[], detailed: boolean, limit = 4): { items: string[]; hidden: number } {
  if (detailed || items.length <= limit) return { items: [...items], hidden: 0 };
  return { items: items.slice(0, limit), hidden: items.length - limit };
}

function SectionList({ title, items, detailed, ordered = false }: { title: string; items: readonly string[]; detailed: boolean; ordered?: boolean }) {
  const { items: shown, hidden } = clampedList(items, detailed);
  const ListTag = ordered ? "ol" : "ul";
  return (
    <section aria-label={title}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">{title}</h3>
      {shown.length ? (
        <ListTag className={`mt-1.5 space-y-1.5 pl-4 text-sm leading-6 text-white/75 ${ordered ? "list-decimal" : "list-disc"}`}>
          {shown.map((item, index) => <li key={`${title}-${index}`}>{item}</li>)}
        </ListTag>
      ) : (
        <p className="mt-1.5 text-sm text-white/50">None recorded.</p>
      )}
      {hidden > 0 && <p className="mt-1 text-xs text-white/45">{hidden} more item{hidden === 1 ? "" : "s"} shown in the detailed explanation.</p>}
    </section>
  );
}

export function UniversalQuestionSolver() {
  const [question, setQuestion] = useState("");
  const [override, setOverride] = useState<InterpretationOverride>("auto");
  const [angleUnit, setAngleUnit] = useState<"DEG" | "RAD" | "GRAD">("DEG");
  const [explanationMode, setExplanationMode] = useState<"concise" | "detailed">("concise");
  const [richInputEnabled, setRichInputEnabled] = useState(false);
  const [result, setResult] = useState<UniversalQuestionResult | null>(null);
  const [sessionEntries, setSessionEntries] = useState<SessionEntry[]>([]);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (result && resultHeadingRef.current) resultHeadingRef.current.focus();
  }, [result]);

  function solve() {
    const next = runUniversalQuestion({
      question,
      override,
      angleUnit,
      session: sessionEntries.length ? { entries: sessionEntries } : undefined,
    });
    setResult(next);
    if (next.sessionEntry) {
      setSessionEntries((current) => [...current, next.sessionEntry as SessionEntry].slice(-UQS_LIMITS.maxSessionEntries));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    solve();
  }

  function onQuestionKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      solve();
    }
  }

  const detailed = explanationMode === "detailed";
  const verificationVerified = result?.verification?.verified === true;

  return (
    <LiquidLensSurface className="mx-auto w-full max-w-7xl p-4 sm:p-6">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section aria-label="Ask a question">
          <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#85cde6]">Universal question solver</p>
          <h2 className="mt-1 text-xl font-semibold sm:text-2xl">Ask a Question</h2>
          <p className="mt-1 text-sm leading-6 text-white/55">Type a mathematics, statistics, science, finance or engineering question. The bounded classifier selects a supported method automatically, shows its interpretation, and keeps every calculation deterministic in this session.</p>
          <form onSubmit={submit} className="mt-4 grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={richInputEnabled ? undefined : "universal-question-input"} className="text-sm font-medium text-white/80">
                Your question
              </label>
              <button
                type="button"
                id="universal-rich-input-toggle"
                aria-pressed={richInputEnabled}
                onClick={() => setRichInputEnabled((current) => !current)}
                className="min-h-8 rounded-full border border-white/15 px-3 text-xs text-white/65 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]"
              >
                {richInputEnabled ? "Use standard text box" : "Use textbook math input (MathLive)"}
              </button>
            </div>
            {richInputEnabled ? (
              <MathLiveQuestionInput value={question} onChange={setQuestion} ariaDescribedBy="universal-question-help universal-question-status" />
            ) : (
              <textarea
                id="universal-question-input"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={onQuestionKeyDown}
                rows={5}
                maxLength={UQS_LIMITS.maxQuestionCharacters}
                spellCheck={false}
                placeholder="e.g. Solve x² − 5x + 6 = 0, convert 90 km/h to m/s, or ask a finance / statistics word problem."
                className="w-full resize-y rounded-2xl border border-white/15 bg-black/25 px-3.5 py-3 text-base leading-7 text-white outline-none placeholder:text-white/30 focus-visible:ring-2 focus-visible:ring-[#85cde6]"
                aria-describedby="universal-question-help universal-question-status"
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/40" id="universal-question-help">
              <span>Up to {UQS_LIMITS.maxQuestionCharacters} characters. Ctrl/⌘ + Enter solves in the standard text box. Original and normalized text are preserved separately.</span>
              <span>{question.length}/{UQS_LIMITS.maxQuestionCharacters}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1.5 text-xs font-medium text-white/65">
                Review / correct interpretation
                <select
                  id="interpretation-override"
                  value={override}
                  onChange={(event) => setOverride(event.target.value as InterpretationOverride)}
                  className="min-h-10 w-full rounded-xl border border-white/15 bg-slate-950 px-2.5 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]"
                >
                  {OVERRIDE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-white/65">
                Angle unit
                <select
                  id="universal-angle-unit"
                  value={angleUnit}
                  onChange={(event) => setAngleUnit(event.target.value as "DEG" | "RAD" | "GRAD")}
                  className="min-h-10 w-full rounded-xl border border-white/15 bg-slate-950 px-2.5 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]"
                >
                  <option value="DEG">Degrees (DEG)</option>
                  <option value="RAD">Radians (RAD)</option>
                  <option value="GRAD">Gradians (GRAD · keypad uses DEG/RAD/GRAD where supported)</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-white/65">
                Explanation
                <select
                  id="universal-explanation-mode"
                  value={explanationMode}
                  onChange={(event) => setExplanationMode(event.target.value as "concise" | "detailed")}
                  className="min-h-10 w-full rounded-xl border border-white/15 bg-slate-950 px-2.5 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]"
                >
                  <option value="concise">Concise</option>
                  <option value="detailed">Detailed</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="min-h-12 rounded-full bg-[#D9A441] px-7 text-sm font-semibold text-[#17120a] transition-colors hover:bg-[#e6bd6c] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2cf86]"
              >
                Solve question
              </button>
              {override !== "auto" && <span className="text-xs text-[#f2cf86]">Interpretation override: {OVERRIDE_OPTIONS.find((option) => option.value === override)?.label}. Submit again to apply it.</span>}
            </div>
          </form>
          <div id="universal-question-status" className="mt-4 rounded-2xl border border-white/10 bg-white/[.025] p-3.5" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white/50">Session-local follow-ups</h3>
              {sessionEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => { setSessionEntries([]); setResult(null); }}
                  className="min-h-8 rounded-full border border-white/15 px-3 text-xs text-white/65 hover:bg-white/[.06]"
                >
                  Clear session context
                </button>
              )}
            </div>
            {sessionEntries.length ? (
              <>
                <p className="mt-1.5 text-xs leading-5 text-white/50">Held only in this component state. Follow-up examples: “What if the interest rate increases to 10%?” and “Now calculate the total interest earned.” All reused values and assumptions stay visible in the next explanation.</p>
                <ol className="mt-2 grid gap-1.5">
                  {sessionEntries.map((entry) => (
                    <li key={entry.id} className="rounded-xl border border-white/10 px-3 py-2 text-xs text-white/65">
                      <span className="font-semibold text-white/80">#{entry.id}</span> · {entry.originalQuestion} → {entry.resultText}
                      {entry.formulaId ? <span className="text-white/40"> · {entry.formulaId}</span> : null}
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="mt-1.5 text-xs leading-5 text-white/50">No prior calculations in this session. Formula answers become reusable follow-up context only in local component memory; nothing is saved to your account or sent to an external service.</p>
            )}
          </div>
        </section>

        <section aria-label="Solver result" className="min-w-0">
          {!result ? (
            <div className="grid h-full min-h-64 place-items-center rounded-2xl border border-dashed border-white/12 bg-white/[.02] p-6 text-center">
              <div>
                <p className="text-sm font-medium text-white/70">Your answer and explanation will appear here.</p>
                <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-white/40">Supported now: exact/approximate expressions, linear/quadratic equations, simultaneous linear systems, complex arithmetic, matrices, vectors, unit conversions, admitted formulas, high-precision decimal/finance calculations, bounded symbolic algebra/calculus, and ordered multi-step plans. Unsupported domains are reported explicitly.</p>
              </div>
            </div>
          ) : (
            <div className="grid gap-4" aria-live="polite">
              <div className="rounded-2xl border border-white/12 bg-white/[.03] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 ref={resultHeadingRef} tabIndex={-1} className="text-base font-semibold outline-none">{result.intent.label}</h2>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${STATUS_STYLES[result.status]}`}>{STATUS_LABELS[result.status]}</span>
                </div>
                <p className="mt-1 text-xs text-white/45">{result.subjectLabel} · {result.intent.topic} · interpretation: {result.intent.kind}</p>
                {result.answer && (
                  <div className="mt-3 rounded-xl border border-emerald-300/20 bg-emerald-300/[.06] p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-100/65">Final answer</p>
                    {result.answer.latex ? (
                      <>
                        <div className="mt-1 break-words text-2xl font-semibold tabular-nums text-emerald-100">
                          <SafeMath latex={result.answer.latex} displayMode />
                        </div>
                        <p className="mt-1 break-words text-xs text-white/60">Plain notation: {result.answer.text}</p>
                      </>
                    ) : (
                      <p className="mt-1 break-words text-2xl font-semibold tabular-nums text-emerald-100">{result.answer.text}</p>
                    )}
                    <p className="mt-1 break-words text-[11px] text-white/45">{result.answer.representation}</p>
                    {result.answer.exactText && <p className="mt-1 break-words text-xs text-white/65">Exact: {result.answer.exactText}</p>}
                    {result.answer.approximateText && <p className="mt-0.5 break-words text-xs text-white/55">Approximate: {result.answer.approximateText}</p>}
                    {result.answer.roundedText && result.answer.roundedText !== result.answer.text && <p className="mt-0.5 break-words text-xs text-white/55">Rounded display: {result.answer.roundedText}</p>}
                  </div>
                )}
                {result.followUpNote && <p className="mt-3 rounded-xl border border-[#85cde6]/20 bg-[#85cde6]/[.05] p-2.5 text-xs leading-5 text-[#c8edf8]">Follow-up context used: {result.followUpNote}</p>}
                {result.missingInformation?.length ? (
                  <div className="mt-3 rounded-xl border border-sky-300/25 bg-sky-400/[.06] p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-100/70">Missing information</p>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-sky-50/85">{result.missingInformation.map((item, index) => <li key={index}>{item}</li>)}</ul>
                  </div>
                ) : null}
                {result.unsupported && (
                  <div className="mt-3 rounded-xl border border-white/15 bg-white/[.04] p-3 text-xs leading-5 text-white/75">
                    <span className="font-semibold text-white/85">Unsupported capability:</span> {result.unsupported.message}
                  </div>
                )}
                {result.verification && (
                  <div className={`mt-3 rounded-xl border p-3 text-xs leading-5 ${verificationVerified ? "border-emerald-300/25 bg-emerald-300/[.05] text-emerald-50/85" : "border-amber-300/25 bg-amber-300/[.06] text-amber-50/85"}`}>
                    <p className="font-semibold">{verificationVerified ? "Independently verified" : "Not independently verified / verification flagged"}</p>
                    <p className="mt-0.5 text-white/60">Method: {result.verification.method}</p>
                    {result.verification.details.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-white/55">{result.verification.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
                    {result.verification.unavailableReason && <p className="mt-1 text-amber-100/80">Limitation: {result.verification.unavailableReason}</p>}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-white/12 bg-white/[.025] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Explanation</h3>
                  <div className="flex gap-1" role="group" aria-label="Explanation detail level">
                    {(["concise", "detailed"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setExplanationMode(mode)}
                        aria-pressed={explanationMode === mode}
                        className={`min-h-8 rounded-full border px-3 text-xs capitalize ${explanationMode === mode ? "border-[#85cde6]/45 bg-[#85cde6]/10 text-[#c8edf8]" : "border-white/10 text-white/55"}`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 grid gap-4">
                  <section aria-label="Question interpretation">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">Question interpretation</h3>
                    <p className="mt-1.5 text-sm leading-6 text-white/75">{result.explanation.questionInterpretation}</p>
                    <p className="mt-1 break-words text-[11px] text-white/40">Original: {result.originalQuestion}</p>
                    {result.normalizedQuestion !== result.originalQuestion && <p className="mt-0.5 break-words text-[11px] text-white/40">Normalized: {result.normalizedQuestion}</p>}
                  </section>
                  <section aria-label="Given information">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">Given information</h3>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm leading-6 text-white/75">
                      {(detailed ? result.explanation.givenInformation : result.explanation.givenInformation.slice(0, 6)).map((item, index) => <li key={index}>{item}</li>)}
                    </ul>
                    {!detailed && result.explanation.givenInformation.length > 6 && <p className="mt-1 text-xs text-white/45">{result.explanation.givenInformation.length - 6} more given items in detailed view.</p>}
                  </section>
                  <section aria-label="Required quantity">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">Required quantity</h3>
                    <p className="mt-1.5 text-sm leading-6 text-white/75">{result.explanation.requiredQuantity}</p>
                  </section>
                  <section aria-label="Method">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">Method</h3>
                    <p className="mt-1.5 text-sm leading-6 text-white/75">{result.explanation.method}</p>
                  </section>
                  <SectionList title="Step-by-step calculation" items={result.explanation.steps} detailed={detailed} ordered />
                  <section aria-label="Final answer explanation">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">Final answer</h3>
                    {result.answer?.latex && result.explanation.finalAnswer === result.answer.text ? (
                      <div className="mt-1.5 break-words rounded-xl border border-white/10 bg-black/15 p-3 text-sm font-medium leading-6 text-white/85">
                        <SafeMath latex={result.answer.latex} className="text-white/90" />
                      </div>
                    ) : (
                      <p className="mt-1.5 break-words rounded-xl border border-white/10 bg-black/15 p-3 text-sm font-medium leading-6 text-white/85">{result.explanation.finalAnswer}</p>
                    )}
                  </section>
                  <section aria-label="Verification explanation">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/55">Verification</h3>
                    <p className="mt-1.5 text-sm leading-6 text-white/75">{result.explanation.verification}</p>
                  </section>
                  <SectionList title="Assumptions" items={result.explanation.assumptions} detailed={detailed} />
                  <SectionList title="Limitations" items={result.explanation.limitations} detailed={detailed} />
                  <details className="rounded-xl border border-white/10 bg-black/10 p-3">
                    <summary className="cursor-pointer text-xs font-semibold text-white/65">Calculation plan details (version {result.plan.version})</summary>
                    <dl className="mt-3 grid gap-2 text-xs leading-5 text-white/60 sm:grid-cols-2">
                      <div><dt className="text-white/40">Status</dt><dd>{result.plan.resultStatus}</dd></div>
                      <div><dt className="text-white/40">Subject / topic</dt><dd>{result.plan.subjectLabel} · {result.plan.topic}</dd></div>
                      <div><dt className="text-white/40">Engine routing</dt><dd>{result.plan.engineIds.length ? result.plan.engineIds.join(", ") : "No engine invoked"}</dd></div>
                      <div><dt className="text-white/40">Operations</dt><dd>{result.plan.operations.length} planned / {result.plan.operationRecords.length} recorded</dd></div>
                      <div><dt className="text-white/40">Precision and rounding</dt><dd>{result.plan.precisionAndRounding}</dd></div>
                      <div><dt className="text-white/40">Selected method</dt><dd>{result.plan.selectedMethod}</dd></div>
                    </dl>
                    {result.plan.verificationRequirements.length > 0 && <div className="mt-3">
                      <h4 className="text-[10px] font-semibold uppercase tracking-wider text-white/40">Verification requirements</h4>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">{result.plan.verificationRequirements.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </div>}
                    {result.plan.unsupportedCapabilities.length > 0 && <div className="mt-3">
                      <h4 className="text-[10px] font-semibold uppercase tracking-wider text-white/40">Unsupported capabilities</h4>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">{result.plan.unsupportedCapabilities.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    </div>}
                  </details>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </LiquidLensSurface>
  );
}
