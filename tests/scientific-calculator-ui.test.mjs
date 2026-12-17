import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/components/workspace/ScientificCalculator.tsx", import.meta.url), "utf8");
const keypadSource = await readFile(new URL("../src/lib/product/calculator-keypad.ts", import.meta.url), "utf8");
const keypadStyles = await readFile(new URL("../src/components/workspace/ScientificCalculator.module.css", import.meta.url), "utf8");
const formulaSource = await readFile(new URL("../src/components/workspace/FormulaWorkspace.tsx", import.meta.url), "utf8");
const workbenchSource = await readFile(new URL("../src/components/workspace/StructuredMathWorkbench.tsx", import.meta.url), "utf8");

test("scientific calculator exposes working expression, secondary, mode, memory, angle and format controls", () => {
  for (const pattern of [
    /onKeyDown=\{onExpressionKeyDown\}/,
    /CALCULATOR_CONTROL_KEYS, CALCULATOR_KEYPAD/,
    /onClick=\{\(\) => handleKey\(key\)\}/,
    /id: "calc", primaryLabel: "CALC", primary: \{ kind: "calculate" \}/,
    /value=\{angleUnit\}/,
    /value=\{format\}/,
    /id: "sin", primaryLabel: "sin", primary: insert\("sin\(\)"\), shift: \{ label: "sin⁻¹", operation: insert\("asin\(\)"\) \}/,
    /id: "square-root", primaryLabel: "√", primary: insert\("sqrt\(\)"\)/,
    /id: "common-log", primaryLabel: "log", primary: insert\("log\(\)"\)/,
    /onClick=\{\(\) => setMemory\(null\)\}[^>]*aria-label="Clear independent memory"/,
    />MR<\/button>/, /primaryLabel: "M\+"/, /label: "M−"/,
    /aria-expanded=\{setupOpen\}/, /Engineering/, /GRAD/, /shift: \{ label: "STO", operation:/, /primaryLabel: "RCL"/,
    /S⇔D/, /Recent calculations/, /Session only|this session/,
    /keyShift/, /keyAlpha/, /keyMode/, /keyGreen/,
    /HYP \{hyperbolic \? "ON" : "OFF"\}/,
    /active HYP prefix changes this key to/,
  ]) assert.match(`${source}\n${keypadSource}`, pattern);
  for (const pattern of [/--calculator-shift-label/, /--calculator-alpha-label/, /--calculator-mode-label/, /prefers-reduced-motion/, /data-high-contrast/]) assert.match(keypadStyles, pattern);
  assert.doesNotMatch(source, /<LiquidLensSurface[^>]*\bradius\s*=/);
});

test("formula modes use the existing deterministic registry with explicit missing-input and search recommendations", () => {
  assert.match(formulaSource, /const missing = selected\.inputs\.filter/);
  assert.match(formulaSource, /function recommendFormulas\(/);
  assert.match(formulaSource, /deterministic keyword guidance using your search and selected destination\/domain/);
  assert.match(formulaSource, /classifyCalculatorIntent\(query\)/);
  assert.match(formulaSource, /calculate\(formulaId, inputs\)/);
  assert.match(formulaSource, /All modes use the same calculation engine/);
});

test("scientific calculator wires the structured math workbench, complex evaluation and advanced keypad operations", () => {
  for (const pattern of [
    /StructuredMathWorkbench/,
    /evaluateComplexExpression/,
    /openWorkbench\(/,
    /open-workbench/,
    /round-answer/,
    /angle-convert/,
    /clear-session/,
    /ADVANCED MATH/,
    /onInsertExpression=/,
    /setComplexResult/,
  ]) assert.match(`${source}\n${keypadSource}`, pattern);
  for (const title of ["Solve", "System", "Complex", "Matrix", "Vector", "Substitute", "Constants", "Conversions"]) assert.match(workbenchSource, new RegExp(`label: "${title}"`));
  for (const pattern of [/runStructuredMath/, /Independently verified/, /Step-by-step/, /Insert result into expression/, /aria-selected=/, /exact-rational/]) assert.match(`${workbenchSource}\n${source}`, pattern);
  assert.doesNotMatch(workbenchSource, /LiquidLensSurface/);
  assert.doesNotMatch(`${source}\n${workbenchSource}`, /<LiquidLensSurface[^>]*\bradius\s*=/);
});
