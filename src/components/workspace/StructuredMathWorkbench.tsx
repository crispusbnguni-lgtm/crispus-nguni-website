"use client";

import { useId, useMemo, useState } from "react";
import type { WorkbenchPanel } from "@/lib/product/calculator-keypad";
import type { AngleUnit } from "@/lib/product/scientific-expression";
import type { ConversionCategory } from "@/lib/product/scientific-catalog";
import {
  SCIENTIFIC_CONSTANTS,
  listUnitCategories,
  listUnitsByCategory,
  scientificConstantExact,
  searchScientificConstants,
  type ScientificConstant,
} from "@/lib/product/scientific-catalog";
import {
  runStructuredMath,
  type StructuredMathRequest,
  type StructuredMathResult,
  type StructuredMatrixOperation,
  type StructuredVectorOperation,
} from "@/lib/product/structured-math";

export type StructuredMathWorkbenchRequest = { panel: WorkbenchPanel; seed: string; nonce: number };

type WorkbenchProps = {
  request: StructuredMathWorkbenchRequest | null;
  angleUnit: AngleUnit;
  onClose: () => void;
  onInsertExpression: (text: string) => void;
};

const PANELS: ReadonlyArray<{ id: WorkbenchPanel; label: string }> = [
  { id: "solve", label: "Solve" },
  { id: "system", label: "System" },
  { id: "complex", label: "Complex" },
  { id: "matrix", label: "Matrix" },
  { id: "vector", label: "Vector" },
  { id: "substitute", label: "Substitute" },
  { id: "constants", label: "Constants" },
  { id: "conversions", label: "Conversions" },
];

const MATRIX_OPERATIONS: ReadonlyArray<{ id: StructuredMatrixOperation; label: string }> = [
  { id: "determinant", label: "Determinant" },
  { id: "inverse", label: "Inverse" },
  { id: "multiply", label: "Multiply A × B" },
  { id: "add", label: "Add A + B" },
  { id: "subtract", label: "Subtract A − B" },
  { id: "scalar", label: "Scalar × Matrix" },
  { id: "transpose", label: "Transpose" },
  { id: "trace", label: "Trace" },
];

const VECTOR_OPERATIONS: ReadonlyArray<{ id: StructuredVectorOperation; label: string }> = [
  { id: "dot", label: "Dot product" },
  { id: "cross", label: "Cross product (3D)" },
  { id: "add", label: "Add a + b" },
  { id: "subtract", label: "Subtract a − b" },
  { id: "scalar", label: "Scalar × Vector" },
  { id: "norm", label: "Magnitude (norm)" },
];

const REPRESENTATION_LABELS: Record<string, string> = {
  "exact-rational": "Exact rational",
  "exact-rational-complex": "Exact complex rational",
  "exact-integer": "Exact integer",
  "numerical-approximation": "Numerical approximation",
  "numerical-approximation-complex": "Numerical complex approximation",
  mixed: "Mixed exactness",
  identity: "Identity",
  "no-solution": "No unique solution",
  infinite: "Dependent system",
  "floating-point": "Floating-point",
};

const inputClass = "mt-1 min-h-10 w-full rounded-lg border border-white/10 bg-slate-950/70 px-2.5 text-sm text-white outline-none placeholder:text-white/25 focus-visible:ring-2 focus-visible:ring-[#85cde6]";
const labelClass = "text-[11px] font-medium text-white/60";
const panelClass = "mt-3 rounded-xl border border-white/10 bg-white/[.025] p-3";

function ResultCard({ result, onInsert }: { result: StructuredMathResult; onInsert?: () => void }) {
  if (!result.ok) {
    return <div role="alert" className="mt-3 rounded-xl border border-rose-300/30 bg-rose-400/[.08] p-3 text-sm text-rose-100">{result.message}</div>;
  }
  return <div className={panelClass} aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-white">{result.title}</h4>
      <span className="rounded-full border border-[#85cde6]/30 bg-[#85cde6]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#b7e6f6]">{REPRESENTATION_LABELS[result.representation] ?? result.representation}</span>
    </div>
    <p className="mt-2 break-all font-mono text-lg font-semibold text-emerald-100 sm:text-xl">{result.resultText}</p>
    {result.secondaryText && <p className="mt-1 break-words text-[11px] text-white/55">{result.secondaryText}</p>}
    <p className={`mt-2 text-[11px] font-medium ${result.verification.verified ? "text-emerald-200/90" : "text-amber-200"}`}>
      {result.verification.verified ? "Independently verified" : "Verification flagged a mismatch"} · {result.verification.method}
    </p>
    {result.verification.details.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10px] text-white/45">{result.verification.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
    {result.steps.length > 0 && <div className="mt-3">
      <h5 className="text-[10px] font-semibold uppercase tracking-wider text-white/45">Step-by-step</h5>
      <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[11px] text-white/65">{result.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
    </div>}
    {onInsert && <button type="button" onClick={onInsert} className="mt-3 min-h-9 rounded-lg border border-emerald-300/35 bg-emerald-400/10 px-3 text-xs font-semibold text-emerald-100">Insert result into expression</button>}
  </div>;
}

function ConstantRow({ constant, onInsert }: { constant: ScientificConstant; onInsert: (text: string) => void }) {
  const exact = scientificConstantExact(constant);
  return <li className="rounded-xl border border-white/10 bg-white/[.025] p-2.5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white"><span className="font-mono text-[#b7e6f6]">{constant.symbol}</span> · {constant.name}</p>
        <p className="mt-0.5 break-all font-mono text-xs text-emerald-100">{constant.displayValue} {constant.unit}</p>
        <p className="mt-1 text-[10px] text-white/45">{constant.source} · {constant.note}</p>
        <p className="mt-0.5 text-[10px] text-white/35">{exact ? `Stored as exact rational ${exact.numerator}/${exact.denominator}.` : "Approximate value; flagged as non-exact."}</p>
      </div>
      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${constant.exact ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100" : "border-amber-300/30 bg-amber-400/10 text-amber-100"}`}>{constant.exact ? "Exact" : "Approx."}</span>
    </div>
    <button type="button" onClick={() => onInsert(constant.valueExpression)} aria-label={`Insert ${constant.name} (${constant.symbol}) into the main calculator expression`} className="mt-2 min-h-9 rounded-lg border border-[#85cde6]/30 bg-[#85cde6]/10 px-3 text-xs font-semibold text-[#d4f1fb]">Insert into expression</button>
  </li>;
}

export function StructuredMathWorkbench({ request, angleUnit, onClose, onInsertExpression }: WorkbenchProps) {
  const idPrefix = useId();
  const initialPanel = request?.panel ?? "solve";
  const initialSeed = request?.seed.trim() ?? "";
  const [panel, setPanel] = useState<WorkbenchPanel>(initialPanel);
  const [result, setResult] = useState<StructuredMathResult | null>(null);

  const [equation, setEquation] = useState(initialPanel === "solve" && initialSeed ? initialSeed : "x^2 - 5x + 6 = 0");
  const [variable, setVariable] = useState("");
  const [systemText, setSystemText] = useState(initialPanel === "system" && initialSeed ? initialSeed : "2x + y = 5\nx - y = 1");
  const [complexExpression, setComplexExpression] = useState(initialPanel === "complex" && initialSeed ? initialSeed : "(2 + 3i)(1 − i)");
  const [matrixOperation, setMatrixOperation] = useState<StructuredMatrixOperation>("determinant");
  const [matrixLeft, setMatrixLeft] = useState("[2, 1; 1, 3]");
  const [matrixRight, setMatrixRight] = useState("[1, 0; 0, 1]");
  const [matrixScalar, setMatrixScalar] = useState("2");
  const [vectorOperation, setVectorOperation] = useState<StructuredVectorOperation>("dot");
  const [vectorLeft, setVectorLeft] = useState("(1, 2, 3)");
  const [vectorRight, setVectorRight] = useState("(4, 5, 6)");
  const [vectorScalar, setVectorScalar] = useState("2");
  const [substituteExpression, setSubstituteExpression] = useState(initialPanel === "substitute" && initialSeed ? initialSeed : "2x^2 + y");
  const [substituteAssignments, setSubstituteAssignments] = useState("x = 3, y = 1/2");
  const [constantsQuery, setConstantsQuery] = useState("");
  const [conversionCategory, setConversionCategory] = useState<ConversionCategory>("length");
  const [conversionValue, setConversionValue] = useState("1");
  const [conversionFrom, setConversionFrom] = useState("in");
  const [conversionTo, setConversionTo] = useState("cm");

  const categories = useMemo(() => listUnitCategories(), []);
  const categoryUnits = useMemo(() => listUnitsByCategory(conversionCategory), [conversionCategory]);
  const filteredConstants = useMemo(() => searchScientificConstants(constantsQuery), [constantsQuery]);

  function selectPanel(next: WorkbenchPanel) {
    setPanel(next);
    setResult(null);
  }

  function compute(requestInput: StructuredMathRequest) {
    setResult(runStructuredMath(requestInput));
  }

  function changeConversionCategory(next: ConversionCategory) {
    setConversionCategory(next);
    const units = listUnitsByCategory(next);
    setConversionFrom(units[0]?.id ?? "");
    setConversionTo(units[1]?.id ?? units[0]?.id ?? "");
    setResult(null);
  }

  const insertConversionResult = () => {
    if (result?.ok && result.kind === "conversion") onInsertExpression(result.resultText);
  };

  return <section aria-label="Structured math workbench" className="mt-4 border-t border-white/10 pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.16em] text-[#85cde6]">Structured math workbench</p>
        <p className="mt-1 text-[11px] text-white/45">Deterministic bounded engines with exact-rational tracking, step-by-step explanation and independent verification. Open with the blue workbench keys or the tabs below.</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close structured math workbench" className="min-h-9 rounded-lg border border-white/15 px-3 text-xs font-semibold text-white/70">Close</button>
    </div>
    <div role="tablist" aria-label="Structured math workbench sections" className="mt-3 flex flex-wrap gap-1.5">
      {PANELS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={panel === item.id} onClick={() => selectPanel(item.id)} className={`min-h-9 rounded-lg border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none ${panel === item.id ? "border-[#85cde6]/45 bg-[#85cde6]/15 text-[#d4f1fb]" : "border-white/10 text-white/60 hover:text-white"}`}>{item.label}</button>)}
    </div>

    {panel === "solve" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "equation", equation, variable: variable.trim() || undefined }); }}>
      <h3 className="text-sm font-semibold text-white">Linear and quadratic equation solver</h3>
      <p className="mt-1 text-[11px] text-white/45">Enter one polynomial equation in a single variable (a–d, t, n, m, u–z). Supports linear and degree-2 polynomial equations, exact rational/surd roots and complex conjugate roots.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_6rem]">
        <label htmlFor={`${idPrefix}-equation`} className={labelClass}>Equation
          <input id={`${idPrefix}-equation`} value={equation} onChange={(event) => setEquation(event.target.value)} placeholder="e.g. x^2 - 5x + 6 = 0" className={`${inputClass} font-mono`} />
        </label>
        <label htmlFor={`${idPrefix}-variable`} className={labelClass}>Variable
          <input id={`${idPrefix}-variable`} value={variable} onChange={(event) => setVariable(event.target.value)} placeholder="auto" maxLength={1} className={`${inputClass} font-mono`} />
        </label>
      </div>
      <button type="submit" className="mt-2 min-h-10 rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-4 text-xs font-semibold text-emerald-100">Solve equation</button>
      <p className="mt-2 text-[10px] text-white/35">Natural input accepts ×, ÷, −, superscripts such as x² and implicit multiplication such as 2x. Only polynomial equations are in scope.</p>
      {result && <ResultCard result={result} />}
    </form>}

    {panel === "system" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "system", equations: systemText }); }}>
      <h3 className="text-sm font-semibold text-white">Simultaneous linear equations</h3>
      <p className="mt-1 text-[11px] text-white/45">Enter 2–4 linear equations separated by semicolons or new lines. Uses exact-rational Gauss-Jordan reduction with no-solution and dependent-system detection.</p>
      <label htmlFor={`${idPrefix}-system`} className={`mt-2 block ${labelClass}`}>Equations
        <textarea id={`${idPrefix}-system`} value={systemText} onChange={(event) => setSystemText(event.target.value)} rows={4} placeholder={"2x + y = 5\nx - y = 1"} className={`${inputClass} py-2 font-mono`} />
      </label>
      <button type="submit" className="mt-2 min-h-10 rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-4 text-xs font-semibold text-emerald-100">Solve system</button>
      {result && <ResultCard result={result} />}
    </form>}

    {panel === "complex" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "complex", expression: complexExpression, angleUnit }); }}>
      <h3 className="text-sm font-semibold text-white">Complex arithmetic</h3>
      <p className="mt-1 text-[11px] text-white/45">Use i for the imaginary unit, ∠ for polar angle in the current unit ({angleUnit}), and functions sqrt, abs, arg, conj, re, im. Rectangular and polar forms are shown together; exact rational components are preserved where possible.</p>
      <label htmlFor={`${idPrefix}-complex`} className={`mt-2 block ${labelClass}`}>Complex expression
        <input id={`${idPrefix}-complex`} value={complexExpression} onChange={(event) => setComplexExpression(event.target.value)} placeholder="e.g. (2 + 3i)(1 − i)" className={`${inputClass} font-mono`} />
      </label>
      <button type="submit" className="mt-2 min-h-10 rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-4 text-xs font-semibold text-emerald-100">Evaluate complex expression</button>
      <p className="mt-2 text-[10px] text-white/35">Tip: typing an expression containing i or ∠ in the main calculator input also calculates with this engine. Pol/Rec keys open this panel with your current expression.</p>
      {result && <ResultCard result={result} />}
    </form>}

    {panel === "matrix" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "matrix", operation: matrixOperation, left: matrixLeft, right: matrixRight, scalar: matrixScalar }); }}>
      <h3 className="text-sm font-semibold text-white">Matrix arithmetic</h3>
      <p className="mt-1 text-[11px] text-white/45">Write rows with semicolons: [1, 2; 3, 4] or [[1, 2], [3, 4]], up to 6×6. Entries accept decimals and simple fractions. Exact rational determinant, inverse and multiplication include independent verification.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label htmlFor={`${idPrefix}-matrix-op`} className={labelClass}>Operation
          <select id={`${idPrefix}-matrix-op`} value={matrixOperation} onChange={(event) => setMatrixOperation(event.target.value as StructuredMatrixOperation)} className={inputClass}>{MATRIX_OPERATIONS.map((operation) => <option key={operation.id} value={operation.id}>{operation.label}</option>)}</select>
        </label>
        <label htmlFor={`${idPrefix}-matrix-left`} className={`${labelClass} sm:col-span-2`}>Matrix A
          <input id={`${idPrefix}-matrix-left`} value={matrixLeft} onChange={(event) => setMatrixLeft(event.target.value)} placeholder="[1, 2; 3, 4]" className={`${inputClass} font-mono`} />
        </label>
      </div>
      {(matrixOperation === "add" || matrixOperation === "subtract" || matrixOperation === "multiply" || matrixOperation === "scalar") && <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {matrixOperation === "scalar" ? <label htmlFor={`${idPrefix}-matrix-scalar`} className={labelClass}>Scalar
          <input id={`${idPrefix}-matrix-scalar`} value={matrixScalar} onChange={(event) => setMatrixScalar(event.target.value)} placeholder="2 or 1/2" className={`${inputClass} font-mono`} />
        </label> : <label htmlFor={`${idPrefix}-matrix-right`} className={labelClass}>Matrix B
          <input id={`${idPrefix}-matrix-right`} value={matrixRight} onChange={(event) => setMatrixRight(event.target.value)} placeholder="[1, 0; 0, 1]" className={`${inputClass} font-mono`} />
        </label>}
      </div>}
      <button type="submit" className="mt-2 min-h-10 rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-4 text-xs font-semibold text-emerald-100">Compute matrix operation</button>
      {result && <ResultCard result={result} />}
    </form>}

    {panel === "vector" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "vector", operation: vectorOperation, left: vectorLeft, right: vectorRight, scalar: vectorScalar }); }}>
      <h3 className="text-sm font-semibold text-white">Vector arithmetic</h3>
      <p className="mt-1 text-[11px] text-white/45">Use (1, 2, 3) or &lt;1, 2, 3&gt; up to 8 components. Dot, cross (3D) and norm include independent exact checks where possible.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label htmlFor={`${idPrefix}-vector-op`} className={labelClass}>Operation
          <select id={`${idPrefix}-vector-op`} value={vectorOperation} onChange={(event) => setVectorOperation(event.target.value as StructuredVectorOperation)} className={inputClass}>{VECTOR_OPERATIONS.map((operation) => <option key={operation.id} value={operation.id}>{operation.label}</option>)}</select>
        </label>
        <label htmlFor={`${idPrefix}-vector-left`} className={`${labelClass} sm:col-span-2`}>Vector a
          <input id={`${idPrefix}-vector-left`} value={vectorLeft} onChange={(event) => setVectorLeft(event.target.value)} placeholder="(1, 2, 3)" className={`${inputClass} font-mono`} />
        </label>
      </div>
      {(vectorOperation === "add" || vectorOperation === "subtract" || vectorOperation === "dot" || vectorOperation === "cross" || vectorOperation === "scalar") && <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {vectorOperation === "scalar" ? <label htmlFor={`${idPrefix}-vector-scalar`} className={labelClass}>Scalar
          <input id={`${idPrefix}-vector-scalar`} value={vectorScalar} onChange={(event) => setVectorScalar(event.target.value)} placeholder="2 or 1/2" className={`${inputClass} font-mono`} />
        </label> : <label htmlFor={`${idPrefix}-vector-right`} className={labelClass}>Vector b
          <input id={`${idPrefix}-vector-right`} value={vectorRight} onChange={(event) => setVectorRight(event.target.value)} placeholder="(4, 5, 6)" className={`${inputClass} font-mono`} />
        </label>}
      </div>}
      <button type="submit" className="mt-2 min-h-10 rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-4 text-xs font-semibold text-emerald-100">Compute vector operation</button>
      {result && <ResultCard result={result} />}
    </form>}

    {panel === "substitute" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "substitution", expression: substituteExpression, assignments: substituteAssignments }); }}>
      <h3 className="text-sm font-semibold text-white">Variable substitution</h3>
      <p className="mt-1 text-[11px] text-white/45">Substitute exact values or fractions into a supported scientific expression. The substituted expression is shown and re-evaluated independently.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label htmlFor={`${idPrefix}-sub-expr`} className={labelClass}>Expression
          <input id={`${idPrefix}-sub-expr`} value={substituteExpression} onChange={(event) => setSubstituteExpression(event.target.value)} placeholder="2x^2 + y" className={`${inputClass} font-mono`} />
        </label>
        <label htmlFor={`${idPrefix}-sub-assign`} className={labelClass}>Assignments
          <input id={`${idPrefix}-sub-assign`} value={substituteAssignments} onChange={(event) => setSubstituteAssignments(event.target.value)} placeholder="x = 3, y = 1/2" className={`${inputClass} font-mono`} />
        </label>
      </div>
      <button type="submit" className="mt-2 min-h-10 rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-4 text-xs font-semibold text-emerald-100">Substitute and evaluate</button>
      {result && <ResultCard result={result} />}
    </form>}

    {panel === "constants" && <div className={panelClass}>
      <h3 className="text-sm font-semibold text-white">Scientific constants</h3>
      <p className="mt-1 text-[11px] text-white/45">Curated constants with exact/approximate flags and sources. Inserted values become ordinary calculator tokens; exact SI constants remain exact in rational calculations.</p>
      <label htmlFor={`${idPrefix}-constants-search`} className={`mt-2 block ${labelClass}`}>Search constants
        <input id={`${idPrefix}-constants-search`} value={constantsQuery} onChange={(event) => setConstantsQuery(event.target.value)} placeholder="e.g. Planck, gas, gravity" className={inputClass} />
      </label>
      <ul className="mt-2 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
        {filteredConstants.map((constant) => <ConstantRow key={constant.id} constant={constant} onInsert={onInsertExpression} />)}
      </ul>
      {filteredConstants.length === 0 && <p className="mt-2 text-xs text-white/45">No constants match “{constantsQuery}”. The catalog is deliberately bounded to {SCIENTIFIC_CONSTANTS.length} sourced entries.</p>}
    </div>}

    {panel === "conversions" && <form className={panelClass} onSubmit={(event) => { event.preventDefault(); compute({ kind: "conversion", value: conversionValue, from: conversionFrom, to: conversionTo }); }}>
      <h3 className="text-sm font-semibold text-white">Unit conversions</h3>
      <p className="mt-1 text-[11px] text-white/45">Bounded exact-rational catalog with affine temperature support. Cross-quantity conversions are rejected explicitly; π-dependent angles are labelled numerical approximations.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label htmlFor={`${idPrefix}-conv-category`} className={labelClass}>Quantity
          <select id={`${idPrefix}-conv-category`} value={conversionCategory} onChange={(event) => changeConversionCategory(event.target.value as ConversionCategory)} className={inputClass}>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select>
        </label>
        <label htmlFor={`${idPrefix}-conv-value`} className={labelClass}>Value
          <input id={`${idPrefix}-conv-value`} value={conversionValue} onChange={(event) => setConversionValue(event.target.value)} placeholder="1 or 7/8" className={`${inputClass} font-mono`} />
        </label>
        <label htmlFor={`${idPrefix}-conv-from`} className={labelClass}>From
          <select id={`${idPrefix}-conv-from`} value={conversionFrom} onChange={(event) => setConversionFrom(event.target.value)} className={inputClass}>{categoryUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.label} ({unit.symbol})</option>)}</select>
        </label>
        <label htmlFor={`${idPrefix}-conv-to`} className={labelClass}>To
          <select id={`${idPrefix}-conv-to`} value={conversionTo} onChange={(event) => setConversionTo(event.target.value)} className={inputClass}>{categoryUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.label} ({unit.symbol})</option>)}</select>
        </label>
        <div className="flex items-end"><button type="submit" className="min-h-10 w-full rounded-lg border border-emerald-300/35 bg-emerald-400/15 px-3 text-xs font-semibold text-emerald-100">Convert</button></div>
      </div>
      {result && <ResultCard result={result} onInsert={result.ok && result.kind === "conversion" ? insertConversionResult : undefined} />}
    </form>}
  </section>;
}