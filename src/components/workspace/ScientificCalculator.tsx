"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";
import { CALCULATOR_CONTROL_KEYS, CALCULATOR_KEYPAD, calculatorKeyAccessibleName, consumeKeyLayer, resolveCalculatorKey, transitionKeyLayer, type CalculatorKey, type WorkbenchPanel } from "@/lib/product/calculator-keypad";
import styles from "./ScientificCalculator.module.css";
import { addExactRational, exactRationalToNumber, formatExactRational, formatExactRationalImproper, subtractExactRational, toExactRationalExpression } from "@/lib/product/exact-rational";
import { evaluateScientificExpression, type AngleUnit, type ScientificEvaluation, type ScientificVariable } from "@/lib/product/scientific-expression";
import { evaluateComplexExpression, type ComplexEvaluation } from "@/lib/product/complex-arithmetic";
import { normalizeNaturalMathInput } from "@/lib/product/structured-math";
import { StructuredMathWorkbench, type StructuredMathWorkbenchRequest } from "./StructuredMathWorkbench";

type Layer = "base" | "shift" | "alpha";
type HistoryEntry = { expression: string; result: ScientificVariable };
const ANGLE_UNIT_ORDER: readonly AngleUnit[] = ["DEG", "RAD", "GRAD"];

function displayNumber(value: number, format: "normal" | "scientific" | "engineering" | "fixed", precision: number, engineeringStep = 0) {
  if (format === "scientific") return value.toExponential(Math.max(0, precision - 1));
  if (format === "engineering") {
    if (value === 0) return "0";
    const scientific = value.toExponential(Math.max(0, precision - 1));
    const [mantissa, exponentText] = scientific.split("e");
    const scientificExponent = Number(exponentText);
    const exponent = Math.floor(scientificExponent / 3) * 3 + engineeringStep * 3;
    const shiftedMantissa = Number(mantissa) * (10 ** (scientificExponent - exponent));
    return `${shiftedMantissa.toPrecision(precision)}e${exponent >= 0 ? "+" : ""}${exponent}`;
  }
  if (format === "fixed") return value.toFixed(Math.min(12, precision)).replace(/0+$/, "").replace(/\.$/, "");
  return new Intl.NumberFormat(undefined, { maximumSignificantDigits: precision }).format(value);
}

function asVariable(result: Extract<ScientificEvaluation, { ok: true }>): ScientificVariable {
  return { value: result.value, exact: result.exact };
}

function answerExpression(value: ScientificVariable) {
  return value.exact ? toExactRationalExpression(value.exact) : String(value.value);
}

export function ScientificCalculator() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [expression, setExpression] = useState("");
  const [angleUnit, setAngleUnit] = useState<AngleUnit>("DEG");
  const [mode, setMode] = useState<"BASIC" | "SCI">("SCI");
  const [layer, setLayer] = useState<Layer>("base");
  const [hyperbolic, setHyperbolic] = useState(false);
  const [format, setFormat] = useState<"normal" | "scientific" | "engineering" | "fixed">("normal");
  const [engineeringStep, setEngineeringStep] = useState(0);
  const [fractionFormat, setFractionFormat] = useState<"mixed" | "improper">("mixed");
  const [precision, setPrecision] = useState(12);
  const [evaluation, setEvaluation] = useState<ScientificEvaluation | null>(null);
  const [answer, setAnswer] = useState<ScientificVariable | null>(null);
  const [memory, setMemory] = useState<ScientificVariable | null>(null);
  const [variables, setVariables] = useState<Record<string, ScientificVariable>>({});
  const [selectedVariable, setSelectedVariable] = useState("A");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showExact, setShowExact] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [complexResult, setComplexResult] = useState<Extract<ComplexEvaluation, { ok: true }> | null>(null);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [workbenchRequest, setWorkbenchRequest] = useState<StructuredMathWorkbenchRequest | null>(null);

  function insertAtSelection(text: string, cursorOffset?: number) {
    const input = inputRef.current;
    const start = input?.selectionStart ?? expression.length;
    const end = input?.selectionEnd ?? expression.length;
    const next = `${expression.slice(0, start)}${text}${expression.slice(end)}`;
    const cursor = start + (cursorOffset ?? text.length);
    setExpression(next);
    setEvaluation(null);
    setComplexResult(null);
    setShowExact(false);
    setMessage("");
    setLayer(consumeKeyLayer());
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(cursor, cursor); });
  }

  function openWorkbench(panel: WorkbenchPanel, seed = "") {
    setWorkbenchRequest((current) => ({ panel, seed, nonce: (current?.nonce ?? 0) + 1 }));
    setWorkbenchOpen(true);
  }

  function evaluate() {
    const normalized = normalizeNaturalMathInput(expression);
    if (/[=＝]/.test(expression)) {
      openWorkbench("solve", expression);
      setMessage("Equation detected. Opened the equation solver with this expression.");
      setLayer(consumeKeyLayer());
      setHyperbolic(false);
      return;
    }
    if (/(?<![A-Za-z])[iI](?![A-Za-z])|∠/.test(normalized)) {
      const complex = evaluateComplexExpression(normalized, angleUnit);
      if (complex.ok) {
        setComplexResult(complex);
        setEvaluation(null);
        setShowExact(false);
        setMessage("");
      } else {
        setComplexResult(null);
        setEvaluation({ ok: false, code: complex.code, message: complex.message });
        setMessage(complex.message);
      }
      setLayer(consumeKeyLayer());
      setHyperbolic(false);
      return;
    }
    const next = evaluateScientificExpression(expression, angleUnit, { variables });
    setComplexResult(null);
    setEvaluation(next);
    setShowExact(false);
    if (next.ok) {
      const result = asVariable(next);
      setAnswer(result);
      setHistory((current) => [{ expression: next.expression, result }, ...current].slice(0, 12));
      setMessage("");
    } else setMessage(next.message);
    setLayer(consumeKeyLayer());
    setHyperbolic(false);
  }

  function moveCaret(direction: -1 | 1) {
    const input = inputRef.current;
    if (!input) return;
    const current = input.selectionStart ?? expression.length;
    const next = Math.max(0, Math.min(expression.length, current + direction));
    input.focus();
    input.setSelectionRange(next, next);
  }

  function recallMemory() {
    if (!memory) { setMessage("Memory is empty."); return; }
    insertAtSelection(answerExpression(memory));
  }

  function handleKey(key: CalculatorKey) {
    const resolved = resolveCalculatorKey(key, layer);
    const label = resolved.label;
    const operation = resolved.operation;
    const activeHyperbolic = hyperbolic;
    if (operation.kind !== "toggle-hyp") setHyperbolic(false);
    if (operation.kind === "unavailable") { setMessage(operation.reason); setLayer("base"); setHyperbolic(false); return; }
    if (operation.kind === "toggle-hyp") { setHyperbolic((current) => !current); setMessage(`Hyperbolic prefix ${hyperbolic ? "off" : "on"}. Choose sin, cos or tan.`); setLayer("base"); return; }
    if (operation.kind === "toggle-layer") { setLayer((current) => transitionKeyLayer(current, operation.layer)); setHyperbolic(false); return; }
    if (operation.kind === "toggle-mode") { setMode((current) => current === "SCI" ? "BASIC" : "SCI"); setLayer("base"); setHyperbolic(false); setMessage(""); return; }
    if (operation.kind === "toggle-setup") { setSetupOpen((open) => !open); setLayer("base"); setHyperbolic(false); return; }
    if (operation.kind === "move-cursor") { moveCaret(operation.direction); setLayer("base"); setHyperbolic(false); return; }
    if (operation.kind === "open-workbench") {
      openWorkbench(operation.panel, operation.seedFromExpression ? expression : operation.seedText ?? "");
      setMessage(`Opened the ${operation.panel} workbench.`);
      setLayer(consumeKeyLayer());
      return;
    }
    if (operation.kind === "round-answer") {
      if (!answer) { setMessage("Calculate a result before rounding."); setLayer("base"); return; }
      const rounded = Number(answer.value.toPrecision(precision));
      setAnswer({ value: rounded, exact: null });
      setMessage(`Rounded Ans to ${precision} significant digits.`);
      setLayer("base");
      return;
    }
    if (operation.kind === "angle-convert") {
      const nextUnit = ANGLE_UNIT_ORDER[(ANGLE_UNIT_ORDER.indexOf(angleUnit) + 1) % ANGLE_UNIT_ORDER.length];
      const toRadians = angleUnit === "DEG" ? Math.PI / 180 : angleUnit === "GRAD" ? Math.PI / 200 : 1;
      const fromRadians = nextUnit === "DEG" ? 180 / Math.PI : nextUnit === "GRAD" ? 200 / Math.PI : 1;
      if (answer) {
        setAnswer({ value: answer.value * toRadians * fromRadians, exact: null });
        setEvaluation(null);
        setShowExact(false);
        setMessage(`Converted Ans from ${angleUnit} to ${nextUnit} and switched angle unit to ${nextUnit}.`);
      } else {
        setMessage(`No Ans value to convert; angle unit switched from ${angleUnit} to ${nextUnit}.`);
      }
      setAngleUnit(nextUnit);
      if (complexResult) {
        const complex = evaluateComplexExpression(normalizeNaturalMathInput(expression), nextUnit);
        setComplexResult(complex.ok ? complex : null);
        if (!complex.ok) setMessage(complex.message);
      }
      setLayer("base");
      return;
    }
    if (operation.kind === "clear-session") {
      setExpression("");
      setEvaluation(null);
      setComplexResult(null);
      setAnswer(null);
      setMemory(null);
      setVariables({});
      setHistory([]);
      setShowExact(false);
      setMessage("Session variables, independent memory, Ans and history cleared.");
      setLayer("base");
      setHyperbolic(false);
      return;
    }
    if (operation.kind === "toggle-exact") {
      if (!exactText) { setMessage("S⇔D is available when the result has an exact rational form."); setLayer(consumeKeyLayer()); return; }
      setShowExact((current) => !current); setLayer(consumeKeyLayer()); return;
    }
    if (operation.kind === "toggle-fraction-format") {
      if (!exactText) { setMessage("Fraction format is available when the result has an exact rational form."); setLayer("base"); return; }
      setFractionFormat((current) => current === "mixed" ? "improper" : "mixed"); setShowExact(true); setLayer("base"); return;
    }
    if (operation.kind === "engineering-step") {
      if (format !== "engineering") { setFormat("engineering"); setEngineeringStep(operation.direction > 0 ? 1 : 0); }
      else setEngineeringStep((current) => Math.max(-100, Math.min(100, current + operation.direction)));
      setMessage(operation.direction > 0 ? "Engineering exponent shifted left." : "Engineering exponent shifted right."); setLayer("base"); return;
    }
    if (operation.kind === "calculate") { evaluate(); return; }
    if (operation.kind === "clear") { setExpression(""); setEvaluation(null); setComplexResult(null); setMessage(""); setLayer("base"); setShowExact(false); setHyperbolic(false); return; }
    if (operation.kind === "delete") {
      const input = inputRef.current;
      const start = input?.selectionStart ?? expression.length;
      const end = input?.selectionEnd ?? expression.length;
      const from = start === end ? Math.max(0, start - 1) : start;
      setExpression(`${expression.slice(0, from)}${expression.slice(end)}`);
      setEvaluation(null); setComplexResult(null); setLayer("base");
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(from, from); });
      return;
    }
    if (operation.kind === "memory") {
      if (operation.operation === "clear") { setMemory(null); setMessage("Independent memory cleared for this session."); setLayer("base"); return; }
      if (operation.operation === "add" || operation.operation === "subtract") {
        if (!answer) { setMessage("Calculate a result before changing memory."); setLayer("base"); return; }
        const next = memory?.exact && answer.exact
          ? { exact: operation.operation === "add" ? addExactRational(memory.exact, answer.exact) : subtractExactRational(memory.exact, answer.exact), value: 0 }
          : { exact: null, value: (memory?.value ?? 0) + (operation.operation === "add" ? answer.value : -answer.value) };
        if (next.exact) next.value = exactRationalToNumber(next.exact);
        setMemory(next); setMessage("Memory updated for this session."); setLayer("base"); return;
      }
      if (operation.operation === "store-variable") {
        if (!answer) { setMessage("Calculate a result before storing a variable."); setLayer("base"); return; }
        setVariables((current) => ({ ...current, [selectedVariable]: answer }));
        setMessage(`Stored the current result in ${selectedVariable} for this session.`); setLayer("base"); return;
      }
      if (operation.operation === "recall-variable") {
        if (!variables[selectedVariable]) { setMessage(`${selectedVariable} has no stored value in this session.`); setLayer("base"); return; }
        insertAtSelection(selectedVariable); return;
      }
      if (operation.operation === "recall") { recallMemory(); return; }
    }
    if (operation.kind !== "insert") return;
    let insertion = operation.expression;
    if (activeHyperbolic && resolved.layer === "base" && key.id === "sin") insertion = "sinh()";
    else if (activeHyperbolic && resolved.layer === "base" && key.id === "cos") insertion = "cosh()";
    else if (activeHyperbolic && resolved.layer === "base" && key.id === "tan") insertion = "tanh()";
    let cursor: number | undefined;
    if (key.id === "fraction" || key.id === "log-base" || key.id === "power") cursor = insertion.indexOf(",") >= 0 ? insertion.indexOf(",") : insertion.indexOf("(") + 1;
    else if (key.id === "cursor-left" && label === "°′″") cursor = insertion.indexOf(",");
    else if (key.id === "decimal" && label === "RanInt#") cursor = insertion.indexOf(",");
    else if (insertion.includes(",")) cursor = insertion.indexOf(",");
    else if (key.id === "exponent" && insertion.includes("()")) cursor = insertion.length - 1;
    else if (insertion.endsWith("()")) cursor = insertion.length - 1;
    else if (insertion === "ANS") { insertAtSelection(answer ? answerExpression(answer) : "0"); return; }
    insertAtSelection(insertion, cursor);
    if (activeHyperbolic) setHyperbolic(false);
  }

  function onExpressionKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") { event.preventDefault(); evaluate(); }
    if (event.key === "Escape") { setExpression(""); setEvaluation(null); setComplexResult(null); setMessage(""); setLayer("base"); setHyperbolic(false); }
  }

  const successfulEvaluation = evaluation?.ok ? evaluation : null;
  const exactText = successfulEvaluation?.exact ? fractionFormat === "mixed" ? formatExactRational(successfulEvaluation.exact) : formatExactRationalImproper(successfulEvaluation.exact) : null;

  return <LiquidLensSurface className="mx-auto w-full max-w-5xl p-3 sm:p-5">
    <div className="grid gap-4 lg:grid-cols-[minmax(18rem,0.9fr)_minmax(0,1.1fr)]">
      <section aria-label="Scientific expression and result" className="flex min-w-0 flex-col">
        <div className="flex items-center justify-between gap-2">
          <div><p className="text-xs font-semibold uppercase tracking-[.16em] text-[#85cde6]">Deterministic calculator</p><h2 className="mt-1 text-lg font-semibold">Scientific</h2></div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => workbenchOpen ? setWorkbenchOpen(false) : openWorkbench("solve")} aria-expanded={workbenchOpen} aria-label="Advanced math workbench: open or close" className="min-h-10 rounded-full border border-[#85cde6]/30 bg-[#85cde6]/10 px-3 text-xs font-semibold text-[#d4f1fb]">ADVANCED MATH</button>
            <button type="button" onClick={() => handleKey(CALCULATOR_CONTROL_KEYS[3])} aria-expanded={setupOpen} aria-label="SETUP: open or close calculator settings" className="min-h-10 rounded-full border border-white/15 px-3 text-xs font-semibold text-white/75">SETUP</button>
            <button type="button" onClick={() => handleKey(CALCULATOR_CONTROL_KEYS[2])} aria-label={`Calculator mode: ${mode}. Switch between supported modes`} className="min-h-10 rounded-full border border-white/15 px-3 text-xs font-semibold text-white/75">MODE · {mode}</button>
          </div>
        </div>
        <label htmlFor="scientific-expression" className="mt-4 text-xs text-white/55">Expression</label>
        <input ref={inputRef} id="scientific-expression" inputMode="text" autoComplete="off" spellCheck={false} value={expression} onChange={(event) => { setExpression(event.target.value); setEvaluation(null); setComplexResult(null); setMessage(""); setShowExact(false); setHyperbolic(false); setLayer("base"); }} onKeyDown={onExpressionKeyDown} placeholder="e.g. (12 + 8) ÷ 4" className="mt-1 min-h-14 w-full rounded-xl border border-white/15 bg-black/25 px-3 text-right font-mono text-xl text-white outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6] sm:text-2xl" aria-describedby="scientific-help scientific-status" />
        <div className="mt-1 flex justify-end gap-1">
          <button type="button" aria-label={calculatorKeyAccessibleName(CALCULATOR_CONTROL_KEYS[4], layer)} onClick={() => handleKey(CALCULATOR_CONTROL_KEYS[4])} className={`${styles.key} grid min-h-10 min-w-10 grid-rows-[.65rem_1fr] rounded-md border px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]`}>
            <span className="flex items-center justify-center gap-1 text-[6px] font-semibold leading-none" aria-hidden="true"><span className={styles.keyShift}>°′″</span><span className={styles.keyAlpha}>B</span></span><span className="text-xs">←</span>
          </button>
          <button type="button" aria-label={calculatorKeyAccessibleName(CALCULATOR_CONTROL_KEYS[5], layer)} onClick={() => handleKey(CALCULATOR_CONTROL_KEYS[5])} className={`${styles.key} grid min-h-10 min-w-10 grid-rows-[.65rem_1fr] rounded-md border px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]`}>
            <span aria-hidden="true" className="text-[6px] leading-none">&nbsp;</span><span className="text-xs">→</span>
          </button>
        </div>
        <p id="scientific-help" className="mt-1 text-[11px] text-white/40">Type or edit an expression. Enter calculates; arrow keys or cursor controls move through it. Exact arithmetic is bounded; other supported scientific functions are approximations. Expressions containing i or ∠ use complex arithmetic; equations open the solver workbench. Scientific mode is partial, and unimplemented modes are not offered here.</p>
        <div id="scientific-status" className="mt-3 min-h-24 rounded-xl border border-white/10 bg-white/[.035] p-3" aria-live="polite">
          <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-semibold uppercase tracking-wider text-white/45">Result · {complexResult ? complexResult.representation === "exact-rational-complex" ? "exact complex rational" : "numerical complex approximation" : successfulEvaluation?.representation.kind === "exact-integer" ? "exact integer" : successfulEvaluation?.representation.kind === "exact-rational" ? "exact rational" : successfulEvaluation?.representation.kind === "numerical-approximation" ? "numerical approximation" : successfulEvaluation ? "IEEE-754 floating point" : "not evaluated"}</p></div>
          {complexResult ? <><p className="mt-1 break-all text-2xl font-semibold tabular-nums text-emerald-100">{complexResult.valueText}</p><p className="mt-1 break-all text-xs text-white/65">Polar: {complexResult.polarText}</p><p className="mt-1 break-all text-[10px] text-white/40">{complexResult.steps[0]} · Complex results are shown in rectangular and polar forms; Ans and memory remain real-only.</p></> : successfulEvaluation ? <><p className="mt-1 break-all text-2xl font-semibold tabular-nums text-emerald-100">{showExact && exactText ? exactText : displayNumber(successfulEvaluation.value, format, precision, engineeringStep)}</p>{exactText && <p className="mt-1 break-all text-xs text-white/60">{showExact ? `Decimal approximation: ${displayNumber(successfulEvaluation.value, format, precision, engineeringStep)}` : `Exact: ${exactText}`}</p>}<p className="mt-1 break-all text-[10px] text-white/40">{successfulEvaluation.expression} = {displayNumber(successfulEvaluation.value, format, precision, engineeringStep)} · {successfulEvaluation.angleUnit}</p></> : <p className="mt-2 text-sm text-white/40">{message || "Ready"}</p>}
        </div>
        {setupOpen && <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-white/[.025] p-3" aria-label="Calculator setup">
          <label className="text-[10px] text-white/60">Angle unit<select value={angleUnit} onChange={(event) => setAngleUnit(event.target.value as AngleUnit)} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-slate-950 px-2 text-xs text-white"><option value="DEG">Degrees</option><option value="RAD">Radians</option><option value="GRAD">Gradians</option></select></label>
          <label className="text-[10px] text-white/60">Result format<select value={format} onChange={(event) => { const next = event.target.value as typeof format; setFormat(next); if (next !== "engineering") setEngineeringStep(0); }} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-slate-950 px-2 text-xs text-white"><option value="normal">Normal</option><option value="scientific">Scientific</option><option value="engineering">Engineering</option><option value="fixed">Fixed</option></select></label>
          <label className="text-[10px] text-white/60">Display precision<select value={precision} onChange={(event) => setPrecision(Number(event.target.value))} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-slate-950 px-2 text-xs text-white">{[8, 10, 12, 14, 16].map((digits) => <option key={digits} value={digits}>{digits} significant digits</option>)}</select></label>
          <label className="text-[10px] text-white/60">Variable<select value={selectedVariable} onChange={(event) => setSelectedVariable(event.target.value)} className="mt-1 min-h-9 w-full rounded-lg border border-white/10 bg-slate-950 px-2 text-xs text-white">{["A", "B", "C", "D", "E", "F", "M", "X", "Y"].map((name) => <option key={name} value={name}>{name}{variables[name] ? " · stored" : " · empty"}</option>)}</select></label>
          <p className="col-span-2 text-[10px] text-white/40">Setup and variables last for this page session only. They are not saved to your account.</p>
        </div>}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] text-white/60" aria-label="Calculator status"><span>SHIFT {layer === "shift" ? "ON" : "OFF"}</span><span>·</span><span>ALPHA {layer === "alpha" ? "ON" : "OFF"}</span><span>·</span><span>HYP {hyperbolic ? "ON" : "OFF"}</span><span>·</span><span>ANGLE {angleUnit}</span><span>·</span><span>MODE {mode}</span><span>·</span><span>Memory {memory === null ? "empty" : displayNumber(memory.value, "normal", precision)}</span><span>·</span><span>Ans {answer === null ? "—" : displayNumber(answer.value, "normal", precision)}</span></div>
        {history.length > 0 && <div className="mt-3 rounded-xl border border-white/10 p-3"><h3 className="text-[10px] font-semibold uppercase tracking-wider text-white/45">Recent calculations · this session</h3><ol className="mt-2 space-y-1">{history.slice(0, 5).map((entry, index) => <li key={`${entry.expression}-${index}`}><button type="button" onClick={() => insertAtSelection(entry.expression)} className="flex w-full min-h-8 items-center justify-between gap-2 text-left text-xs text-white/65 hover:text-white"><span className="truncate">{entry.expression}</span><span className="shrink-0">{entry.result.exact ? formatExactRational(entry.result.exact) : displayNumber(entry.result.value, "normal", precision)}</span></button></li>)}</ol></div>}
      </section>

      <section aria-label="Calculator keypad" className={styles.keypad}>
        <div className="mb-2 flex flex-wrap gap-2">
          <button type="button" aria-pressed={layer === "shift"} aria-label="Activate or cancel SHIFT secondary functions" onClick={() => handleKey(CALCULATOR_CONTROL_KEYS[0])} className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${layer === "shift" ? "border-amber-300/50 bg-amber-200/15 text-amber-100" : "border-white/10 text-white/60"}`}>SHIFT</button>
          <button type="button" aria-pressed={layer === "alpha"} aria-label="Activate or cancel ALPHA variable functions" onClick={() => handleKey(CALCULATOR_CONTROL_KEYS[1])} className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${layer === "alpha" ? "border-fuchsia-300/50 bg-fuchsia-200/15 text-fuchsia-100" : "border-white/10 text-white/60"}`}>ALPHA</button>
          <button type="button" onClick={() => setMemory(null)} className="min-h-9 rounded-lg border border-white/10 px-3 text-xs text-white/55" aria-label="Clear independent memory">MC</button>
          <button type="button" onClick={recallMemory} className="min-h-9 rounded-lg border border-white/10 px-3 text-xs text-white/55">MR</button>
        </div>
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
          {CALCULATOR_KEYPAD.filter((key) => mode === "SCI" || !key.scientific).map((key) => {
            const isUtility = key.tone === "utility";
            const isOperator = key.tone === "operator";
            const isMemory = key.tone === "memory";
            const keyLabel = layer === "shift" && key.shift ? key.shift.label : layer === "alpha" && key.alpha ? key.alpha.label : key.primaryLabel;
            const greenUtility = key.id === "ac" || key.id === "delete";
            const describedUnavailable = [key.primary, key.shift?.operation, key.alpha?.operation, key.modeOperation].some((item) => item?.kind === "unavailable");
            const hyperbolicLabel = hyperbolic && layer === "base" && ["sin", "cos", "tan"].includes(key.id) ? `; active HYP prefix changes this key to ${key.id}h` : "";
            return <button key={key.id} type="button" onClick={() => handleKey(key)} aria-label={`${calculatorKeyAccessibleName(key, layer)}${hyperbolicLabel}`} title={describedUnavailable ? "Some reference functions on this key are unavailable; selecting them reports the limitation." : undefined} className={`${styles.key} grid min-h-[3.5rem] min-w-0 grid-rows-[1.1rem_1fr] rounded-lg border px-0.5 pb-1 pt-1 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6] sm:min-h-14 sm:rounded-xl ${greenUtility ? styles.keyGreen : ""} ${isUtility ? "font-semibold" : ""} ${isOperator || isMemory ? "font-semibold" : ""}`}>
              <span className="flex w-full flex-wrap items-center justify-center gap-x-1 text-center text-[6px] font-semibold leading-[.55rem] sm:text-[8px] sm:leading-none" aria-hidden="true">
                {key.shift && <span className={styles.keyShift}>{key.shift.label}</span>}
                {key.alpha && <span className={styles.keyAlpha}>{key.alpha.label}</span>}
                {key.modeLabel && <span className={styles.keyMode}>{key.modeLabel}</span>}
              </span>
              <span className="flex min-w-0 items-center justify-center truncate text-[11px] font-bold leading-none sm:text-sm">{keyLabel}</span>
              {layer === "shift" && !key.shift && <span className="sr-only">This key has no SHIFT function.</span>}
              {layer === "alpha" && !key.alpha && <span className="sr-only">This key has no ALPHA function.</span>}
            </button>;
          })}
        </div>
      </section>
    </div>
    {workbenchOpen && <StructuredMathWorkbench key={workbenchRequest?.nonce ?? 0} request={workbenchRequest} angleUnit={angleUnit} onClose={() => setWorkbenchOpen(false)} onInsertExpression={(text) => insertAtSelection(text)} />}
  </LiquidLensSurface>;
}
