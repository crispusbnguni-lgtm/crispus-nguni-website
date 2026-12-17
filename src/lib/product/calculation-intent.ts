import { getCalculatorMode, type CalculatorMode } from "./calculator-modes.ts";
import type { FormulaDomain } from "./formula-registry.ts";

const INTENT_RULES: ReadonlyArray<{ domain: FormulaDomain; label: string; modeId: string; phrases: readonly string[] }> = [
  { domain: "research", label: "research error metric", modeId: "statistics", phrases: ["root mean squared error", "mean squared error", "mean absolute error", "rmse", "mse", "mae"] },
  { domain: "trading", label: "trading risk or price movement", modeId: "investment", phrases: ["risk to reward", "risk-reward", "position notional", "price movement", "price change", "position size"] },
  { domain: "investment", label: "investment return or yield", modeId: "investment", phrases: ["compound annual growth", "portfolio return", "dividend yield", "real return", "holding period return", "cagr", "investment return", "inflation"] },
  { domain: "finance", label: "finance or interest calculation", modeId: "financial", phrases: ["present value", "future value", "compound interest", "simple interest", "annuity", "interest rate", "loan interest"] },
  { domain: "business", label: "business margin or break-even", modeId: "business", phrases: ["gross profit", "gross margin", "break even", "break-even", "markup", "mark-up"] },
  { domain: "statistics", label: "statistics or regression", modeId: "statistics", phrases: ["standard deviation", "sample variance", "population variance", "correlation", "regression", "z score", "z-score", "average", "arithmetic mean", "median", "variance", "mean"] },
  { domain: "geometry", label: "geometry measurement", modeId: "engineering", phrases: ["circumference", "surface area", "rectangle area", "triangle area", "circle area", "volume", "area", "hypotenuse"] },
  { domain: "physics", label: "physics mechanics", modeId: "physics", phrases: ["average speed", "kinetic energy", "potential energy", "density", "force", "acceleration"] },
  { domain: "engineering", label: "engineering quantity", modeId: "engineering", phrases: ["ohm law", "electrical power", "pressure", "electrical current", "work done", "average power", "energy"] },
  { domain: "mathematics", label: "algebra equation solving", modeId: "algebra", phrases: ["quadratic equation", "linear equation", "simultaneous equation", "simultaneous equations", "system of equations", "solve equation", "solve equations", "equation solver", "variable substitution", "substitute variables"] },
  { domain: "mathematics", label: "complex arithmetic", modeId: "complex", phrases: ["complex arithmetic", "complex number", "complex numbers", "imaginary number", "rectangular form", "polar form", "complex conjugate"] },
  { domain: "mathematics", label: "matrix arithmetic", modeId: "matrix", phrases: ["matrix inverse", "matrix determinant", "matrix multiplication", "matrix transpose", "matrix trace", "determinant", "inverse matrix"] },
  { domain: "mathematics", label: "vector arithmetic", modeId: "vector", phrases: ["cross product", "dot product", "vector arithmetic", "vector magnitude", "vector norm", "unit vector"] },
  { domain: "mathematics", label: "unit conversion or constants", modeId: "conversions", phrases: ["unit conversion", "unit converter", "convert units", "temperature conversion", "length conversion", "mass conversion", "scientific constants", "physical constants", "scientific constant"] },
  { domain: "mathematics", label: "general mathematics", modeId: "scientific", phrases: ["percentage", "percent", "ratio", "permutation", "combination", "sequence", "progression", "geometric mean", "harmonic mean"] },
];

export type CalculationIntent = {
  domain: FormulaDomain;
  label: string;
  matchedPhrase: string;
  recommendedMode: Pick<CalculatorMode, "id" | "label" | "status">;
};

export function classifyCalculatorIntent(query: string): CalculationIntent | null {
  const normalized = query.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  if (!normalized) return null;
  const matches = INTENT_RULES.flatMap((rule, ruleIndex) => rule.phrases
    .map((phrase) => ({ rule, phrase: phrase.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " "), ruleIndex }))
    .filter(({ phrase }) => (` ${normalized} `).includes(` ${phrase} `)))
    .sort((left, right) => right.phrase.length - left.phrase.length || left.ruleIndex - right.ruleIndex);
  const best = matches[0];
  if (!best) return null;
  const mode = getCalculatorMode(best.rule.modeId);
  if (!mode) return null;
  return { domain: best.rule.domain, label: best.rule.label, matchedPhrase: best.phrase, recommendedMode: { id: mode.id, label: mode.label, status: mode.status } };
}
