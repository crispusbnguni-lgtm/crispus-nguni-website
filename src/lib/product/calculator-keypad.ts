export type KeyLayer = "base" | "shift" | "alpha";
export type WorkbenchPanel = "solve" | "system" | "complex" | "matrix" | "vector" | "substitute" | "constants" | "conversions";

export type KeyOperation =
  | { kind: "insert"; expression: string }
  | { kind: "calculate" }
  | { kind: "clear" }
  | { kind: "delete" }
  | { kind: "toggle-hyp" }
  | { kind: "toggle-exact" }
  | { kind: "toggle-fraction-format" }
  | { kind: "engineering-step"; direction: -1 | 1 }
  | { kind: "set-format"; format: "engineering" | "scientific" }
  | { kind: "toggle-mode" }
  | { kind: "toggle-setup" }
  | { kind: "toggle-layer"; layer: "shift" | "alpha" }
  | { kind: "move-cursor"; direction: -1 | 1 }
  | { kind: "memory"; operation: "add" | "subtract" | "recall" | "clear" | "store-variable" | "recall-variable" }
  | { kind: "open-workbench"; panel: WorkbenchPanel; seedFromExpression?: boolean; seedText?: string }
  | { kind: "round-answer" }
  | { kind: "angle-convert" }
  | { kind: "clear-session" }
  | { kind: "unavailable"; reason: string };

export type CalculatorKey = {
  id: string;
  primaryLabel: string;
  primary: KeyOperation;
  shift?: { label: string; operation: KeyOperation };
  alpha?: { label: string; operation: KeyOperation };
  modeLabel?: string;
  modeOperation?: KeyOperation;
  tone?: "utility" | "operator" | "memory";
  scientific?: boolean;
};

const insert = (expression: string): KeyOperation => ({ kind: "insert", expression });
const unavailable = (reason: string): KeyOperation => ({ kind: "unavailable", reason });
const notImplemented = (feature: string) => unavailable(`${feature} is not implemented yet. This key is shown for reference only.`);

/**
 * Stable-key Casio-inspired map. Labels are metadata, not decorative JSX:
 * each layer resolves to an operation or an explicit unavailable result.
 * Casio mode-specific labels are shown in blue; CMPLX, MATRIX and VECTOR open
 * the bounded structured math workbench, while unsupported modes (STAT,
 * BASE-N, calculus) report their limitation explicitly.
 */
export const CALCULATOR_KEYPAD: readonly CalculatorKey[] = [
  { id: "integral", primaryLabel: "∫", primary: notImplemented("Numerical integration"), shift: { label: "d/dx", operation: notImplemented("Numerical differentiation") }, alpha: { label: ":", operation: notImplemented("Ratio separator") }, scientific: true },
  { id: "reciprocal", primaryLabel: "x⁻¹", primary: insert("^-1"), shift: { label: "x!", operation: insert("!") }, scientific: true },
  { id: "log-base", primaryLabel: "logₐ", primary: insert("logbase(,)"), shift: { label: "Σ", operation: notImplemented("General summation") }, scientific: true },
  { id: "fraction", primaryLabel: "a b/c", primary: insert("()/()"), shift: { label: "d/c", operation: { kind: "toggle-fraction-format" } }, scientific: true },
  { id: "square-root", primaryLabel: "√", primary: insert("sqrt()"), shift: { label: "∛", operation: insert("cbrt()") }, scientific: true },
  { id: "square", primaryLabel: "x²", primary: insert("^2"), shift: { label: "x³", operation: insert("^3") }, modeLabel: "DEC", modeOperation: notImplemented("BASE-N decimal mode"), scientific: true },
  { id: "power", primaryLabel: "xʸ", primary: insert("^()"), shift: { label: "ʸ√x", operation: insert("nroot(,)" ) }, modeLabel: "HEX", modeOperation: notImplemented("BASE-N hexadecimal mode"), scientific: true },
  { id: "common-log", primaryLabel: "log", primary: insert("log()"), shift: { label: "10ˣ", operation: insert("10^()") }, modeLabel: "BIN", modeOperation: notImplemented("BASE-N binary mode"), scientific: true },
  { id: "natural-log", primaryLabel: "ln", primary: insert("ln()"), shift: { label: "eˣ", operation: insert("exp()") }, modeLabel: "OCT", modeOperation: notImplemented("BASE-N octal mode"), scientific: true },
  { id: "negative", primaryLabel: "(−)", primary: insert("−"), shift: { label: "∠", operation: insert("∠") }, alpha: { label: "A", operation: insert("A") }, tone: "operator" },
  { id: "hyp", primaryLabel: "hyp", primary: { kind: "toggle-hyp" }, shift: { label: "Abs", operation: insert("abs()") }, alpha: { label: "C", operation: insert("C") }, scientific: true },
  { id: "sin", primaryLabel: "sin", primary: insert("sin()"), shift: { label: "sin⁻¹", operation: insert("asin()") }, alpha: { label: "D", operation: insert("D") }, scientific: true },
  { id: "cos", primaryLabel: "cos", primary: insert("cos()"), shift: { label: "cos⁻¹", operation: insert("acos()") }, alpha: { label: "E", operation: insert("E") }, scientific: true },
  { id: "tan", primaryLabel: "tan", primary: insert("tan()"), shift: { label: "tan⁻¹", operation: insert("atan()") }, alpha: { label: "F", operation: insert("F") }, scientific: true },
  { id: "seven", primaryLabel: "7", primary: insert("7"), shift: { label: "CONST", operation: { kind: "open-workbench", panel: "constants" } } },
  { id: "eight", primaryLabel: "8", primary: insert("8"), shift: { label: "CONV", operation: { kind: "open-workbench", panel: "conversions" } } },
  { id: "nine", primaryLabel: "9", primary: insert("9"), shift: { label: "CLR", operation: { kind: "clear-session" } } },
  { id: "divide", primaryLabel: "÷", primary: insert("÷"), shift: { label: "nCr", operation: insert("ncr(,)") }, tone: "operator" },
  { id: "ac", primaryLabel: "AC", primary: { kind: "clear" }, shift: { label: "OFF", operation: notImplemented("Power off") }, tone: "utility" },
  { id: "four", primaryLabel: "4", primary: insert("4"), modeLabel: "MATRIX", modeOperation: { kind: "open-workbench", panel: "matrix" } },
  { id: "five", primaryLabel: "5", primary: insert("5"), modeLabel: "VECTOR", modeOperation: { kind: "open-workbench", panel: "vector" } },
  { id: "six", primaryLabel: "6", primary: insert("6") },
  { id: "multiply", primaryLabel: "×", primary: insert("×"), shift: { label: "nPr", operation: insert("npr(,)") }, tone: "operator" },
  { id: "delete", primaryLabel: "DEL", primary: { kind: "delete" }, shift: { label: "INS", operation: notImplemented("Insert-mode toggle") }, tone: "utility" },
  { id: "one", primaryLabel: "1", primary: insert("1"), modeLabel: "STAT", modeOperation: notImplemented("Statistics editor mode") },
  { id: "two", primaryLabel: "2", primary: insert("2"), modeLabel: "CMPLX", modeOperation: { kind: "open-workbench", panel: "complex" } },
  { id: "three", primaryLabel: "3", primary: insert("3"), modeLabel: "BASE-N", modeOperation: notImplemented("BASE-N mode") },
  { id: "subtract", primaryLabel: "−", primary: insert("−"), shift: { label: "Rec", operation: { kind: "open-workbench", panel: "complex", seedFromExpression: true } }, tone: "operator" },
  { id: "open", primaryLabel: "(", primary: insert("("), shift: { label: "%", operation: insert("%") } },
  { id: "zero", primaryLabel: "0", primary: insert("0"), shift: { label: "Rnd", operation: { kind: "round-answer" } } },
  { id: "decimal", primaryLabel: ".", primary: insert("."), shift: { label: "Ran#", operation: insert("rand()") }, alpha: { label: "RanInt#", operation: insert("randint(,)") } },
  { id: "ans", primaryLabel: "Ans", primary: insert("ANS"), shift: { label: "DRG▶", operation: { kind: "angle-convert" } }, scientific: true },
  { id: "add", primaryLabel: "+", primary: insert("+"), shift: { label: "Pol", operation: { kind: "open-workbench", panel: "complex", seedFromExpression: true } }, tone: "operator" },
  { id: "close", primaryLabel: ")", primary: insert(")"), shift: { label: ",", operation: insert(",") }, alpha: { label: "X", operation: insert("X") } },
  { id: "sto-rcl", primaryLabel: "RCL", primary: { kind: "memory", operation: "recall-variable" }, shift: { label: "STO", operation: { kind: "memory", operation: "store-variable" } }, tone: "memory" },
  { id: "m-plus", primaryLabel: "M+", primary: { kind: "memory", operation: "add" }, shift: { label: "M−", operation: { kind: "memory", operation: "subtract" } }, alpha: { label: "M", operation: insert("M") }, tone: "memory" },
  { id: "s-d", primaryLabel: "S⇔D", primary: { kind: "toggle-exact" }, shift: { label: "ab/c↔d/c", operation: { kind: "toggle-fraction-format" } }, alpha: { label: "Y", operation: insert("Y") }, tone: "utility" },
  { id: "eng", primaryLabel: "ENG", primary: { kind: "engineering-step", direction: -1 }, shift: { label: "←ENG", operation: { kind: "engineering-step", direction: 1 } }, alpha: { label: "i", operation: insert("i") }, tone: "utility" },
  { id: "calc", primaryLabel: "CALC", primary: { kind: "calculate" }, shift: { label: "SOLVE", operation: { kind: "open-workbench", panel: "solve", seedFromExpression: true } }, alpha: { label: "=", operation: insert("=") }, tone: "utility" },
  { id: "memory-clear", primaryLabel: "MC", primary: { kind: "memory", operation: "clear" }, tone: "memory" },
  { id: "exponent", primaryLabel: "×10ˣ", primary: insert("×10^()"), shift: { label: "π", operation: insert("π") }, alpha: { label: "e", operation: insert("e") }, scientific: true },
];

export const CALCULATOR_CONTROL_KEYS: readonly CalculatorKey[] = [
  { id: "shift-control", primaryLabel: "SHIFT", primary: { kind: "toggle-layer", layer: "shift" }, tone: "utility" },
  { id: "alpha-control", primaryLabel: "ALPHA", primary: { kind: "toggle-layer", layer: "alpha" }, tone: "utility" },
  { id: "mode-control", primaryLabel: "MODE", primary: { kind: "toggle-mode" }, tone: "utility" },
  { id: "setup-control", primaryLabel: "SETUP", primary: { kind: "toggle-setup" }, tone: "utility" },
  { id: "cursor-left", primaryLabel: "←", primary: { kind: "move-cursor", direction: -1 }, shift: { label: "°′″", operation: insert("dms(,,)") }, alpha: { label: "B", operation: insert("B") }, tone: "utility" },
  { id: "cursor-right", primaryLabel: "→", primary: { kind: "move-cursor", direction: 1 }, tone: "utility" },
];

export function resolveCalculatorKey(key: CalculatorKey, layer: KeyLayer) {
  if (layer === "shift" && key.shift) return { label: key.shift.label, operation: key.shift.operation, layer };
  if (layer === "alpha" && key.alpha) return { label: key.alpha.label, operation: key.alpha.operation, layer };
  return { label: key.primaryLabel, operation: key.primary, layer: "base" as const };
}

export function transitionKeyLayer(current: KeyLayer, requested: "shift" | "alpha"): KeyLayer {
  return current === requested ? "base" : requested;
}

export function consumeKeyLayer(): KeyLayer { return "base"; }

export function calculatorKeyAccessibleName(key: CalculatorKey, layer: KeyLayer) {
  const alternatives = [
    key.shift && `SHIFT ${key.shift.label}${key.shift.operation.kind === "unavailable" ? " (unavailable)" : ""}`,
    key.alpha && `ALPHA ${key.alpha.label}${key.alpha.operation.kind === "unavailable" ? " (unavailable)" : ""}`,
    key.modeLabel && `Mode ${key.modeLabel}${key.modeOperation?.kind === "unavailable" ? " (unavailable)" : ""}`,
  ].filter(Boolean);
  const selected = resolveCalculatorKey(key, layer);
  const selectedAvailability = selected.operation.kind === "unavailable" ? `; selected function unavailable: ${selected.operation.reason}` : "";
  return `Key ${key.primaryLabel}${alternatives.length ? `; ${alternatives.join("; ")}` : ""}; active ${selected.layer} function ${selected.label}${selectedAvailability}`;
}
