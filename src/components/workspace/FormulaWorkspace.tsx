"use client";

import { useState, type FormEvent } from "react";
import { calculate, COMPUTATION_DESTINATIONS, FORMULAS, type FormulaDomain, type FormulaValue } from "@/lib/product/formula-registry";
import { classifyCalculatorIntent } from "@/lib/product/calculation-intent";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";
import { ScientificCalculator } from "@/components/workspace/ScientificCalculator";
import { StructuredMathWorkbench } from "@/components/workspace/StructuredMathWorkbench";
import { UniversalQuestionSolver } from "@/components/workspace/UniversalQuestionSolver";

type Mode = "quick" | "advanced" | "professional" | "academic" | "intelligent";
const modes: { id: Mode; label: string; description: string }[] = [
  { id: "quick", label: "Quick", description: "Inputs and result." },
  { id: "advanced", label: "Advanced", description: "Show formula inputs and assumptions." },
  { id: "professional", label: "Professional", description: "Include version and provenance." },
  { id: "academic", label: "Academic", description: "Show the definition and calculation context." },
  { id: "intelligent", label: "Intelligent", description: "Deterministic guidance about the selected formula." },
];
const domains: ({ id: FormulaDomain | "all"; label: string })[] = [
  { id: "all", label: "All" }, { id: "mathematics", label: "Mathematics" }, { id: "statistics", label: "Statistics" }, { id: "geometry", label: "Geometry" }, { id: "physics", label: "Physics" }, { id: "engineering", label: "Engineering" }, { id: "finance", label: "Finance" }, { id: "investment", label: "Investment" }, { id: "business", label: "Business" }, { id: "trading", label: "Trading" }, { id: "research", label: "Research" },
];

function initialFields(formulaId: string) {
  const selected = FORMULAS.find(({ id }) => id === formulaId) ?? FORMULAS[0];
  return Object.fromEntries(selected.inputs.map((input) => [input.key, input.kind === "number-list" ? "1, 2, 3" : ""]));
}

function parseFields(formulaId: string, fields: Record<string, string>): Record<string, FormulaValue | undefined> {
  const selected = FORMULAS.find(({ id }) => id === formulaId) ?? FORMULAS[0];
  return Object.fromEntries(selected.inputs.map((input) => {
    const raw = fields[input.key] ?? "";
    if (input.kind === "number-list") {
      const chunks = raw.split(",").map((value) => value.trim());
      if (chunks.some((chunk) => !chunk)) return [input.key, undefined];
      return [input.key, chunks.map((chunk) => Number(chunk))];
    }
    return [input.key, raw.trim() === "" ? undefined : Number(raw)];
  }));
}

function recommendFormulas(query: string, candidates: typeof FORMULAS, intent: ReturnType<typeof classifyCalculatorIntent>) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return candidates.map((formula) => {
    const name = formula.name.toLowerCase();
    const details = `${formula.definition} ${formula.domain} ${formula.inputs.map((input) => input.label).join(" ")}`.toLowerCase();
    const lexicalScore = terms.reduce((total, term) => total + (name.includes(term) ? 4 : 0) + (details.includes(term) ? 2 : 0), terms.length ? 0 : 1);
    const score = lexicalScore + (intent?.domain === formula.domain ? 5 : 0);
    return { formula, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.formula.name.localeCompare(b.formula.name)).slice(0, 3).map(({ formula }) => ({ formula, reason: intent?.domain === formula.domain ? `Matches the deterministic ${intent.label} intent and this formula’s name, definition or inputs.` : terms.length ? "Matches deterministic search terms in the formula name, definition or inputs." : `Available in the selected ${formula.domain} domain.` }));
}

export function FormulaWorkspace() {
  const [activeTool, setActiveTool] = useState<"ask" | "scientific" | "workbench">("ask");
  const [workbenchView, setWorkbenchView] = useState<"formulas" | "structured">("formulas");
  const [insertedExpression, setInsertedExpression] = useState("");
  const [destinationId, setDestinationId] = useState<string>("mathematics");
  const [domain, setDomain] = useState<FormulaDomain | "all">("all");
  const [query, setQuery] = useState("");
  const [formulaId, setFormulaId] = useState(FORMULAS[0].id);
  const [mode, setMode] = useState<Mode>("quick");
  const [fields, setFields] = useState<Record<string, string>>(() => initialFields(FORMULAS[0].id));
  const [result, setResult] = useState<ReturnType<typeof calculate> | null>(null);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<{ formulaId: string; inputs: Record<string, FormulaValue>; result: Extract<ReturnType<typeof calculate>, { ok: true }>; at: number }[]>([]);
  const selected = FORMULAS.find(({ id }) => id === formulaId) ?? FORMULAS[0];
  const destination = COMPUTATION_DESTINATIONS.find(({ id }) => id === destinationId) ?? COMPUTATION_DESTINATIONS[4];
  const calculationIntent = classifyCalculatorIntent(query);
  const destinationAvailable = (candidate: typeof COMPUTATION_DESTINATIONS[number]) => candidate.domains.some((item) => FORMULAS.some((formula) => formula.domain === item));
  const visibleDomains = domains.filter(({ id }) => id === "all" || destination.domains.includes(id as FormulaDomain));
  const filtered = FORMULAS.filter((formula) => destination.domains.includes(formula.domain) && (domain === "all" || formula.domain === domain) && `${formula.name} ${formula.definition} ${formula.domain}`.toLowerCase().includes(query.toLowerCase()));
  const recommendations = recommendFormulas(query, FORMULAS.filter((formula) => destination.domains.includes(formula.domain) && (domain === "all" || formula.domain === domain)), calculationIntent);

  function selectFormula(id: string) {
    setFormulaId(id);
    setFields(initialFields(id));
    setResult(null);
    setNotice("");
  }
  function selectDestination(id: string) {
    const next = COMPUTATION_DESTINATIONS.find((item) => item.id === id);
    if (!next || !destinationAvailable(next)) return;
    setDestinationId(id);
    setDomain("all");
    const first = FORMULAS.find((formula) => next.domains.includes(formula.domain));
    if (first) selectFormula(first.id);
  }
  function selectDomain(id: FormulaDomain | "all") {
    setDomain(id);
    const first = FORMULAS.find((formula) => destination.domains.includes(formula.domain) && (id === "all" || formula.domain === id));
    if (first) selectFormula(first.id);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const missing = selected.inputs.filter((input) => !(fields[input.key] ?? "").trim());
    if (missing.length) {
      setResult(null);
      setNotice(`Missing required inputs: ${missing.map(({ label }) => label).join(", ")}.`);
      return;
    }
    const inputs = parseFields(formulaId, fields);
    const next = calculate(formulaId, inputs);
    setResult(next);
    setNotice("");
    if (next.ok) setHistory((current) => [{ formulaId, inputs: inputs as Record<string, FormulaValue>, result: next, at: Date.now() }, ...current].slice(0, 12));
  }
  function restoreHistory(entry: (typeof history)[number]) {
    selectFormula(entry.formulaId);
    setFields(Object.fromEntries(Object.entries(entry.inputs).map(([key, value]) => [key, Array.isArray(value) ? value.join(", ") : String(value)])));
    setResult(entry.result);
  }
  async function copyResult() {
    if (!result?.ok) return;
    try { await navigator.clipboard.writeText(`${result.value} ${result.unit}`); setNotice("Result copied."); }
    catch { setNotice("Clipboard access is unavailable in this browser."); }
  }

  return <main className="mx-auto w-full max-w-7xl px-4 pb-20 pt-7 text-white sm:px-6 lg:px-8">
    <header className="mb-5"><p className="text-xs font-semibold uppercase tracking-[.2em] text-[#D9A441]">Deterministic tools</p><h1 className="mt-2 text-3xl font-semibold">Calculations</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/55">Ask a question, use the scientific calculator, or open the mathematical workbench. Every result is deterministic and session-only; unsupported capabilities are reported explicitly.</p></header>
    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Calculation experiences">
      <button id="ask-question-tab" type="button" role="tab" aria-selected={activeTool === "ask"} aria-controls="ask-question-panel" onClick={() => setActiveTool("ask")} className={`min-h-10 rounded-full border px-5 text-sm font-medium ${activeTool === "ask" ? "border-[#85cde6]/45 bg-[#85cde6]/10 text-[#c8edf8]" : "border-white/10 text-white/55"}`}>Ask a Question</button>
      <button id="scientific-calculator-tab" type="button" role="tab" aria-selected={activeTool === "scientific"} aria-controls="scientific-calculator-panel" onClick={() => setActiveTool("scientific")} className={`min-h-10 rounded-full border px-5 text-sm font-medium ${activeTool === "scientific" ? "border-[#85cde6]/45 bg-[#85cde6]/10 text-[#c8edf8]" : "border-white/10 text-white/55"}`}>Scientific Calculator</button>
      <button id="mathematical-workbench-tab" type="button" role="tab" aria-selected={activeTool === "workbench"} aria-controls="mathematical-workbench-panel" onClick={() => setActiveTool("workbench")} className={`min-h-10 rounded-full border px-5 text-sm font-medium ${activeTool === "workbench" ? "border-[#85cde6]/45 bg-[#85cde6]/10 text-[#c8edf8]" : "border-white/10 text-white/55"}`}>Mathematical Workbench</button>
    </div>
    {activeTool === "ask" && <div id="ask-question-panel" role="tabpanel" aria-labelledby="ask-question-tab"><UniversalQuestionSolver /></div>}
    {activeTool === "scientific" && <div id="scientific-calculator-panel" role="tabpanel" aria-labelledby="scientific-calculator-tab"><ScientificCalculator /></div>}
    {activeTool === "workbench" && <div id="mathematical-workbench-panel" role="tabpanel" aria-labelledby="mathematical-workbench-tab">
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Mathematical workbench tools">
        <button id="formula-library-tab" type="button" role="tab" aria-selected={workbenchView === "formulas"} aria-controls="formula-library-panel" onClick={() => setWorkbenchView("formulas")} className={`min-h-10 rounded-full border px-4 text-sm ${workbenchView === "formulas" ? "border-[#85cde6]/45 bg-[#85cde6]/10 text-[#c8edf8]" : "border-white/10 text-white/55"}`}>Formula library · {FORMULAS.length}</button>
        <button id="structured-workbench-tab" type="button" role="tab" aria-selected={workbenchView === "structured"} aria-controls="structured-workbench-panel" onClick={() => setWorkbenchView("structured")} className={`min-h-10 rounded-full border px-4 text-sm ${workbenchView === "structured" ? "border-[#85cde6]/45 bg-[#85cde6]/10 text-[#c8edf8]" : "border-white/10 text-white/55"}`}>Structured math workbench</button>
      </div>
      {workbenchView === "structured" ? <div id="structured-workbench-panel" role="tabpanel" aria-labelledby="structured-workbench-tab" className="rounded-2xl border border-white/10 bg-white/[.02] p-4 sm:p-5">
        {insertedExpression && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#85cde6]/20 bg-[#85cde6]/[.05] p-3 text-xs text-[#c8edf8]"><span className="break-all">Captured expression from structured result: <code>{insertedExpression}</code></span><button type="button" onClick={() => void navigator.clipboard?.writeText(insertedExpression)} className="min-h-8 rounded-full border border-[#85cde6]/30 px-3 text-xs">Copy expression</button></div>}
        <StructuredMathWorkbench request={{ panel: "solve", seed: "", nonce: 1 }} angleUnit="DEG" onClose={() => setWorkbenchView("formulas")} onInsertExpression={(text) => { setInsertedExpression(text); setWorkbenchView("structured"); }} />
      </div> : <div id="formula-library-panel" role="tabpanel" aria-labelledby="formula-library-tab"><div className="grid gap-5 lg:grid-cols-[minmax(15rem,0.8fr)_minmax(0,1.5fr)]">
      <LiquidLensSurface className="h-fit p-4 sm:p-5">
        <label htmlFor="formula-search" className="text-sm font-semibold">Find a formula</label>
        <input id="formula-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or domain" className="mt-2 min-h-11 w-full rounded-xl border border-white/15 bg-black/20 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]" />
        <label htmlFor="calculation-destination" className="mt-4 block text-sm font-semibold">Calculation destination</label>
        <select id="calculation-destination" value={destinationId} onChange={(event) => selectDestination(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-white/15 bg-slate-950 px-3 text-sm text-white">{COMPUTATION_DESTINATIONS.map((item) => <option key={item.id} value={item.id} disabled={!destinationAvailable(item)}>{item.label}{destinationAvailable(item) ? "" : " · unavailable"}</option>)}</select>
        <p className="mt-1 text-[11px] text-white/40">Unavailable destinations require verified rules or storage contracts; no sample calculators are shown.</p>
        <div className="mt-3 flex flex-wrap gap-2" aria-label="Formula domains">{visibleDomains.map((item) => <button key={item.id} type="button" onClick={() => selectDomain(item.id)} aria-pressed={domain === item.id} className={`min-h-9 rounded-full border px-3 text-xs ${domain === item.id ? "border-[#85cde6]/50 bg-[#85cde6]/10 text-[#c7ecf7]" : "border-white/10 text-white/55"}`}>{item.label}</button>)}</div>
        <ul className="mt-4 grid max-h-[30rem] gap-1 overflow-y-auto" aria-label="Available formulas">{filtered.map((formula) => <li key={formula.id}><button type="button" onClick={() => selectFormula(formula.id)} aria-current={formula.id === formulaId ? "true" : undefined} className={`w-full rounded-xl px-3 py-2.5 text-left text-sm ${formula.id === formulaId ? "bg-white/10 text-white" : "text-white/60 hover:bg-white/[.05] hover:text-white"}`}><span className="block font-medium">{formula.name}</span><span className="mt-0.5 block text-xs capitalize text-white/40">{formula.domain}</span></button></li>)}{!filtered.length && <li className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-white/45">No formulas match this search.</li>}</ul>
      </LiquidLensSurface>
      <div className="grid gap-4">
        <LiquidLensSurface className="p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs uppercase tracking-[.15em] text-[#85cde6]">{selected.domain} · v{selected.version}</p><h2 className="mt-2 text-xl font-semibold">{selected.name}</h2><p className="mt-1 text-sm text-white/55">{selected.definition}</p></div><button type="button" onClick={() => { setFields(initialFields(formulaId)); setResult(null); setNotice(""); }} className="min-h-10 rounded-full border border-white/15 px-4 text-xs text-white/65 hover:bg-white/[.06]">Reset</button></div>
          <div className="mt-5 flex flex-wrap gap-2" aria-label="Calculation presentation mode">{modes.map((item) => <button key={item.id} type="button" onClick={() => setMode(item.id)} aria-pressed={mode === item.id} className={`min-h-10 rounded-full border px-3.5 text-xs ${mode === item.id ? "border-[#D9A441]/50 bg-[#D9A441]/10 text-[#f2cf86]" : "border-white/10 text-white/50"}`}>{item.label}</button>)}</div>
          <p className="mt-2 text-xs text-white/40">{modes.find((item) => item.id === mode)?.description} All modes use the same calculation engine.</p>
          {mode === "intelligent" && <section aria-label="Deterministic formula recommendations" className="mt-3 rounded-xl border border-[#85cde6]/15 bg-[#85cde6]/[.035] p-3"><h3 className="text-xs font-semibold text-[#c8edf8]">Formula suggestions</h3><p className="mt-1 text-[11px] text-white/45">{calculationIntent ? `Likely ${calculationIntent.label} intent from “${calculationIntent.matchedPhrase}”. Existing ${calculationIntent.recommendedMode.label} mode is ${calculationIntent.recommendedMode.status.replaceAll("-", " ")}. ` : "No specific calculation intent detected. "}This is deterministic keyword guidance using your search and selected destination/domain; it is not a confidence score, AI model, or generated numerical answer.</p><ul className="mt-2 grid gap-1.5">{recommendations.map(({ formula, reason }) => <li key={formula.id}><button type="button" onClick={() => selectFormula(formula.id)} className="w-full rounded-lg px-2.5 py-2 text-left hover:bg-white/[.05]"><span className="block text-xs font-medium text-white/80">{formula.name}</span><span className="mt-0.5 block text-[10px] text-white/40">{reason}</span></button></li>)}</ul>{!recommendations.length && <p className="text-xs text-white/45">No formula matches this destination and domain.</p>}</section>}
          <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
            {selected.inputs.map((input) => <label key={input.key} className="grid gap-1.5 text-sm text-white/75">{input.label}<span className="text-[11px] text-white/40">Unit: {input.unit}{input.min !== undefined ? ` · minimum ${input.min}${input.exclusiveMin ? " (exclusive)" : ""}` : ""}{input.max !== undefined ? ` · maximum ${input.max}` : ""}{input.nonZero ? " · nonzero" : ""}</span><input type="text" inputMode={input.kind === "number-list" ? "text" : "decimal"} value={fields[input.key] ?? ""} onChange={(event) => { setFields((current) => ({ ...current, [input.key]: event.target.value })); setNotice(""); }} placeholder={input.kind === "number-list" ? "Example: 1, 2, 3" : "Enter a number"} className="min-h-11 w-full rounded-xl border border-white/15 bg-black/20 px-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]" /></label>)}
            <button type="submit" className="min-h-11 rounded-full bg-[#D9A441] px-5 font-semibold text-[#17120a] hover:bg-[#e6bd6c] sm:col-span-2">Calculate</button>
          </form>
          {result && (result.ok ? <div className="mt-5 rounded-2xl border border-emerald-300/20 bg-emerald-300/[.06] p-4" aria-live="polite"><p className="text-xs uppercase tracking-wider text-emerald-100/65">Result</p><p className="mt-2 break-all text-2xl font-semibold tabular-nums text-emerald-100">{new Intl.NumberFormat(undefined, { maximumSignificantDigits: 14 }).format(result.value)} <span className="text-base font-normal">{result.unit}</span></p><button type="button" onClick={() => void copyResult()} className="mt-3 min-h-9 rounded-full border border-emerald-100/20 px-3 text-xs text-emerald-50">Copy result</button>{mode !== "quick" && <div className="mt-4 border-t border-emerald-100/10 pt-3 text-xs leading-5 text-emerald-50/70"><p><strong>Definition:</strong> {result.definition}</p><p className="mt-1"><strong>Assumptions:</strong> {result.assumptions.join(" ")}</p>{mode === "professional" && <p className="mt-1"><strong>Version:</strong> {result.formulaId} v{result.formulaVersion} · <strong>Provenance:</strong> {result.provenance.join("; ")}</p>}{mode === "intelligent" && <p className="mt-1">This deterministic explanation reflects the selected formula and stated assumptions; it does not inspect other account data.</p>}</div>}</div> : <p className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-100" role="alert">{result.message}</p>)}
          {notice && <p className="mt-3 text-sm text-white/65" role="status">{notice}</p>}
        </LiquidLensSurface>
      </div>
    </div>
    {history.length > 0 && <LiquidLensSurface className="mx-auto mt-6 max-w-7xl p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Recent calculations</h2><p className="text-xs text-white/45">Held in this page session only.</p></div><button type="button" onClick={() => setHistory([])} className="min-h-9 rounded-full border border-white/15 px-3 text-xs text-white/65">Clear history</button></div><ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{history.map((entry, index) => <li key={`${entry.at}-${entry.formulaId}-${index}`}><button type="button" onClick={() => restoreHistory(entry)} className="w-full rounded-xl border border-white/10 p-3 text-left hover:bg-white/[.05]"><span className="block text-xs text-white/50">{entry.result.formulaId} · v{entry.result.formulaVersion}</span><strong className="mt-1 block text-sm">{new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(entry.result.value)} {entry.result.unit}</strong><span className="mt-1 block text-[10px] text-white/40">Restore inputs</span></button></li>)}</ol></LiquidLensSurface>}
    </div>}
    </div>}
  </main>;
}
