export type CalculatorModeStatus = "available" | "partially-available" | "planned" | "blocked";
export type CalculatorMode = {
  id: string;
  label: string;
  group: "mathematics-science" | "finance-business" | "engineering-professional";
  status: CalculatorModeStatus;
  availableFeatures: string[];
  limitation: string;
};

/** Approved ICSE planning registry. Only AVAILABLE modes may be selected as a complete mode. */
export const CALCULATOR_MODE_REGISTRY: readonly CalculatorMode[] = [
  { id: "standard", label: "Standard", group: "mathematics-science", status: "available", availableFeatures: ["basic arithmetic", "precedence", "parentheses", "memory", "session variables"], limitation: "Standard scalar arithmetic only." },
  { id: "scientific", label: "Scientific", group: "mathematics-science", status: "partially-available", availableFeatures: ["bounded real expression parser", "exact rational subset", "trigonometry", "roots", "logarithms", "statistics registry formulas", "bounded structured math workbench (equations, systems, complex, matrix, vector, substitution, constants, conversions)"], limitation: "Not full fx-991ES PLUS parity; no symbolic algebra, calculus, base-n, graphing, function table, or general solver; advanced workbench is bounded to documented features." },
  { id: "algebra", label: "Algebra", group: "mathematics-science", status: "partially-available", availableFeatures: ["bounded linear and quadratic equation solver", "exact rational roots", "bounded simultaneous linear systems up to 4 variables", "variable substitution"], limitation: "Bounded polynomial equations (degree ≤ 2) and linear systems only; no symbolic factoring, inequalities, or general algebraic manipulation." },
  { id: "calculus", label: "Calculus", group: "mathematics-science", status: "planned", availableFeatures: [], limitation: "No differentiation or integration implementation." },
  { id: "matrix", label: "Matrix", group: "mathematics-science", status: "partially-available", availableFeatures: ["exact rational matrices up to 6×6", "addition, subtraction, scalar multiplication and matrix multiplication", "transpose, trace and determinant", "Gauss-Jordan inverse with identity verification"], limitation: "Exact rational entries only; bounded 6×6; no eigenvalues, LU/QR or large sparse systems; no dedicated Matrix mode keypad layout." },
  { id: "vector", label: "Vector", group: "mathematics-science", status: "partially-available", availableFeatures: ["exact rational vectors up to 8 components", "addition, subtraction and scalar multiplication", "dot product, 3D cross product and norm"], limitation: "Exact rational components only; bounded 8 components; cross product is 3D only; no vector calculus." },
  { id: "complex", label: "Complex", group: "mathematics-science", status: "partially-available", availableFeatures: ["exact rational real/imaginary arithmetic", "rectangular and polar forms", "sqrt, abs, arg, conj, re and im", "bounded integer and non-integer powers"], limitation: "Bounded complex expression parser; principal square root only; no complex exponentials, logarithms or trigonometric functions." },
  { id: "base-n", label: "Base-N", group: "mathematics-science", status: "planned", availableFeatures: [], limitation: "No radix or logical operation mode." },
  { id: "graphing", label: "Graphing", group: "mathematics-science", status: "planned", availableFeatures: [], limitation: "No plotted functions, roots, intersections, or extrema." },
  { id: "function-table", label: "Function Table", group: "mathematics-science", status: "planned", availableFeatures: [], limitation: "No range/step function evaluation table." },
  { id: "statistics", label: "Statistics", group: "mathematics-science", status: "partially-available", availableFeatures: ["14 registered statistics formulas", "descriptive statistics", "correlation", "linear regression"], limitation: "Formula utilities only; no distributions or graphing workbench." },
  { id: "probability", label: "Probability", group: "mathematics-science", status: "partially-available", availableFeatures: ["permutations", "combinations"], limitation: "No probability distribution engine or sampling model." },
  { id: "financial", label: "Financial", group: "finance-business", status: "partially-available", availableFeatures: ["6 registered finance formulas"], limitation: "No monetary settlement, currency or rounding policy." },
  { id: "accounting", label: "Accounting", group: "finance-business", status: "partially-available", availableFeatures: ["gross profit", "gross margin", "markup", "break-even units"], limitation: "No ledger, tax, or accounting-standards system." },
  { id: "investment", label: "Investment", group: "finance-business", status: "partially-available", availableFeatures: ["5 registered investment formulas"], limitation: "No market data, portfolio execution, or advice." },
  { id: "insurance", label: "Insurance", group: "finance-business", status: "blocked", availableFeatures: [], limitation: "No approved product scope, actuarial basis, or validated formulas." },
  { id: "actuarial", label: "Actuarial", group: "finance-business", status: "blocked", availableFeatures: [], limitation: "Existing actuarial destination has no formulas; specialist validation required." },
  { id: "banking", label: "Banking", group: "finance-business", status: "partially-available", availableFeatures: ["simple/compound interest", "present/future value", "ordinary annuities"], limitation: "Limited formula utilities; no amortization schedules or settlement policy." },
  { id: "mortgage", label: "Mortgage", group: "finance-business", status: "planned", availableFeatures: [], limitation: "No repayment schedule or fee/tax assumptions." },
  { id: "business", label: "Business", group: "finance-business", status: "partially-available", availableFeatures: ["4 registered business formulas"], limitation: "No general business planning or accounting records." },
  { id: "engineering", label: "Engineering", group: "engineering-professional", status: "partially-available", availableFeatures: ["8 registered engineering formulas"], limitation: "Formula utilities only; not safety-certified." },
  { id: "electrical", label: "Electrical", group: "engineering-professional", status: "partially-available", availableFeatures: ["Ohm's law current", "electrical power"], limitation: "Two utilities only; no circuit analysis or safety certification." },
  { id: "mechanical", label: "Mechanical", group: "engineering-professional", status: "partially-available", availableFeatures: ["work", "power", "kinetic energy", "acceleration"], limitation: "Selected formula utilities only; no equipment/design validation." },
  { id: "construction", label: "Construction", group: "engineering-professional", status: "planned", availableFeatures: ["basic geometry formulas are shared"], limitation: "No materials, load, code, or estimation model." },
  { id: "surveying", label: "Surveying", group: "engineering-professional", status: "planned", availableFeatures: [], limitation: "No coordinate, DMS, geodesy, or field adjustment tools." },
  { id: "aviation", label: "Aviation", group: "engineering-professional", status: "blocked", availableFeatures: [], limitation: "Safety-critical; no validated scope, data, or certification basis." },
  { id: "maritime", label: "Maritime", group: "engineering-professional", status: "blocked", availableFeatures: [], limitation: "Safety-critical; no validated scope, data, or certification basis." },
  { id: "physics", label: "Physics", group: "engineering-professional", status: "partially-available", availableFeatures: ["3 registered physics formulas"], limitation: "Selected mechanics formulas only; no broad physical constants or uncertainty model." },
  { id: "chemistry", label: "Chemistry", group: "engineering-professional", status: "planned", availableFeatures: [], limitation: "No chemistry formula/constant system." },
  { id: "healthcare", label: "Healthcare", group: "engineering-professional", status: "blocked", availableFeatures: [], limitation: "Clinical calculations require specialist validation; dosage calculators are prohibited in this round." },
  { id: "conversions", label: "Conversions", group: "engineering-professional", status: "partially-available", availableFeatures: ["bounded exact-rational unit catalog", "length, mass, temperature, volume, speed, pressure, energy, angle, time, area and force conversions", "inverse-conversion verification"], limitation: "Bounded unit catalog only; no general dimensional analysis, currency conversion or user-defined units." },
  { id: "programmable", label: "Programmable", group: "engineering-professional", status: "planned", availableFeatures: [], limitation: "No user formula execution or programmable sequences." },
] as const;

export function getCalculatorMode(id: string) {
  return CALCULATOR_MODE_REGISTRY.find((mode) => mode.id === id) ?? null;
}

export function getSelectableCalculatorModes() {
  return CALCULATOR_MODE_REGISTRY.filter((mode) => mode.status === "available");
}
