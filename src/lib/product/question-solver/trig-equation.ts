import type { EngineExecution, PlannedOperation } from "./contracts.ts";
import { evaluateScientificExpression } from "../scientific-expression.ts";

type Operation = Extract<PlannedOperation, { kind: "symbolic" }>;

function scalar(text: string): number | null {
  const result = evaluateScientificExpression(text.replace(/π/g, "pi").replace(/°/g, ""), "RAD");
  return result.ok ? result.value : null;
}

// Solve a single standard trig function of one angle. Bounds use the same unit
// as the angle; interval endpoints are inclusive in this bounded adapter.
export function solveTrigEquation(id: string, operation: Operation): EngineExecution {
  const steps: string[] = [];
  const fail = (code: string, message: string): EngineExecution =>
    ({ ok: false, engineId: "symbolic-compute-engine", operationId: id, code, message, steps });
  const match = /^(sin|cos|tan)\(([a-z])\)\s*=\s*(.+)$/i.exec(operation.expression);
  if (!match) return fail("syntax", "Provide sin(x), cos(x), or tan(x) equal to a numeric value.");
  const fn = match[1].toLowerCase() as "sin" | "cos" | "tan";
  const variable = match[2];
  const target = scalar(match[3]);
  if (target === null || !Number.isFinite(target)) return fail("domain", "The right side must be a finite real number.");
  if (fn !== "tan" && Math.abs(target) > 1) {
    return { ok: true, engineId: "symbolic-compute-engine", operationId: id,
      answer: { text: "No real solution", latex: "\\varnothing", representation: "Real trigonometric range" },
      steps: ["Sine and cosine have real range [-1, 1]."],
      verification: { verified: true, method: "Range restriction", details: [`Target ${target} lies outside [-1, 1].`] } };
  }
  const unit = operation.angleUnit ?? "DEG";
  const scale = unit === "DEG" ? Math.PI / 180 : unit === "GRAD" ? Math.PI / 200 : 1;
  const principal = fn === "sin" ? Math.asin(target) : fn === "cos" ? Math.acos(target) : Math.atan(target);
  const period = fn === "tan" ? Math.PI : 2 * Math.PI;
  const bases = fn === "sin" ? [principal, Math.PI - principal] : fn === "cos" ? [principal, -principal] : [principal];
  const normalized = [...new Set(bases.map((base) => {
    const value = ((base % period) + period) % period;
    return Math.abs(value - period) < 1e-12 || Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(14));
  }))].sort((a, b) => a - b);
  const format = (value: number) => String(Number((value / scale).toPrecision(12)));
  const suffix = unit === "DEG" ? "°" : unit === "GRAD" ? " grad" : " rad";
  steps.push(`Use the inverse ${fn} function for the principal angle and apply periodicity.`);
  let values = normalized;
  let text: string;
  if (operation.lower !== undefined && operation.upper !== undefined) {
    const lower = scalar(operation.lower), upper = scalar(operation.upper);
    if (lower === null || upper === null || lower > upper || (upper - lower) * scale / period > 100) {
      return fail("domain", "Provide an ordered finite interval spanning at most 100 periods.");
    }
    values = [];
    for (const base of normalized) {
      const start = Math.ceil((lower * scale - base) / period - 1e-12);
      const end = Math.floor((upper * scale - base) / period + 1e-12);
      for (let k = start; k <= end; k++) values.push(base + k * period);
    }
    values.sort((a, b) => a - b);
    text = values.length ? values.map((v) => `${variable} = ${format(v)}${suffix}`).join("; ") : "No solution in the interval";
    steps.push(`Retain only angles in [${operation.lower}, ${operation.upper}] ${unit}.`);
  } else {
    text = normalized.map((v) => `${variable} = ${format(v)}${suffix} + k·${format(period)}${suffix}`).join(" or ") + ", k ∈ ℤ";
  }
  const direct = fn === "sin" ? Math.sin : fn === "cos" ? Math.cos : Math.tan;
  const checked = values.every((v) => Math.abs(direct(v) - target) <= 1e-9 * Math.max(1, Math.abs(target)));
  return { ok: true, engineId: "symbolic-compute-engine", operationId: id,
    answer: { text, latex: text, representation: "Numerical angles from inverse functions and periodicity" },
    steps, verification: { verified: checked, method: "Direct substitution into the original trigonometric equation",
      details: [`Checked ${values.length} angles using direct ${fn}; interval bounds applied when supplied.`] } };
}
