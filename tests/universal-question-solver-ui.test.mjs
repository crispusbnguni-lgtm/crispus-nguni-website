import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const universalSource = await readFile(new URL("../src/components/workspace/UniversalQuestionSolver.tsx", import.meta.url), "utf8");
const workspaceSource = await readFile(new URL("../src/components/workspace/FormulaWorkspace.tsx", import.meta.url), "utf8");
const calculatorSource = await readFile(new URL("../src/components/workspace/ScientificCalculator.tsx", import.meta.url), "utf8");

test("UQS-01/UQS-11 FormulaWorkspace exposes Ask a Question as the default primary experience while preserving calculator and workbench tabs", () => {
  assert.match(workspaceSource, /const \[activeTool, setActiveTool\] = useState<"ask" \| "scientific" \| "workbench">\("ask"\)/);
  assert.match(workspaceSource, /role="tablist" aria-label="Calculation experiences"/);
  assert.match(workspaceSource, /id="ask-question-tab"[^>]*aria-selected=\{activeTool === "ask"\}/);
  assert.match(workspaceSource, /id="scientific-calculator-tab"[^>]*aria-selected=\{activeTool === "scientific"\}/);
  assert.match(workspaceSource, /id="mathematical-workbench-tab"[^>]*aria-selected=\{activeTool === "workbench"\}/);
  assert.match(workspaceSource, /\{activeTool === "ask" && <div id="ask-question-panel"[^>]*><UniversalQuestionSolver \/><\/div>\}/);
  assert.match(workspaceSource, /\{activeTool === "scientific" && <div id="scientific-calculator-panel"[^>]*><ScientificCalculator \/><\/div>\}/);
  assert.match(workspaceSource, /id="formula-library-tab"/);
  assert.match(workspaceSource, /Formula library · \{FORMULAS\.length\}/);
  assert.match(workspaceSource, /id="structured-workbench-tab"/);
  assert.match(workspaceSource, /<StructuredMathWorkbench request=\{\{ panel: "solve", seed: "", nonce: 1 \}\}/);
  assert.match(workspaceSource, /onInsertExpression=\{/);
  const surfaces = workspaceSource.match(/<LiquidLensSurface\b[^>]*>/g) ?? [];
  assert.equal(surfaces.length, 3);
  assert.ok(surfaces.every((surface) => !/\bradius\s*=/.test(surface)));
});

test("UQS-01/UQS-08/UQS-09 universal interface is a single multiline question form without compulsory category selection or decorative unavailable controls", () => {
  assert.match(universalSource, /<textarea[\s\S]*?id="universal-question-input"[\s\S]*?rows=\{5\}[\s\S]*?maxLength=\{UQS_LIMITS\.maxQuestionCharacters\}/);
  assert.match(universalSource, />\s*Solve question\s*<\/button>/);
  assert.match(universalSource, /const \[override, setOverride\] = useState<InterpretationOverride>\("auto"\)/);
  assert.match(universalSource, /value: "auto", label: "Auto-detect interpretation"/);
  assert.match(universalSource, /Review \/ correct interpretation/);
  assert.match(universalSource, /id="interpretation-override"/);
  assert.doesNotMatch(universalSource, /\brequired\b[^>]*id="interpretation-override"/);
  assert.doesNotMatch(universalSource, /choose (?:a )?category before|select a category to continue/i);
  assert.match(universalSource, /type="submit"/);
  assert.match(universalSource, /onSubmit=\{submit\}/);
  assert.match(universalSource, /onKeyDown=\{onQuestionKeyDown\}/);
  assert.match(universalSource, /event\.key === "Enter" && \(event\.ctrlKey \|\| event\.metaKey\)/);
  assert.match(universalSource, /<LiquidLensSurface className="mx-auto w-full max-w-7xl p-4 sm:p-6">/);
  assert.doesNotMatch(universalSource, /<LiquidLensSurface[^>]*\bradius\s*=/);
  assert.match(universalSource, /STATUS_LABELS/);
  assert.match(universalSource, /missingInformation/);
  assert.match(universalSource, /unsupported/);
});

test("UQS-19 explanation controls and required explanation sections are present", () => {
  assert.match(universalSource, /const \[explanationMode, setExplanationMode\] = useState<"concise" \| "detailed">\("concise"\)/);
  assert.match(universalSource, /id="universal-explanation-mode"/);
  assert.match(universalSource, />Concise<\/option>/);
  assert.match(universalSource, />Detailed<\/option>/);
  for (const section of [
    "Question interpretation", "Given information", "Required quantity", "Method",
    "Final answer explanation", "Verification explanation",
  ]) {
    assert.match(universalSource, new RegExp(section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(universalSource, /explanation\.steps/);
  assert.match(universalSource, /explanation\.assumptions/);
  assert.match(universalSource, /explanation\.limitations/);
  assert.match(universalSource, /explanation\.verification/);
  assert.match(universalSource, /verificationVerified/);
  assert.match(universalSource, /independently verified|Not independently verified/i);
});

test("UQS-21 follow-up context is local component state only with no persistence or external transmission", () => {
  assert.match(universalSource, /const \[sessionEntries, setSessionEntries\] = useState<SessionEntry\[\]>\(\[\]\)/);
  assert.match(universalSource, /session: sessionEntries\.length \? \{ entries: sessionEntries \} : undefined/);
  assert.match(universalSource, /\.slice\(-UQS_LIMITS\.maxSessionEntries\)/);
  assert.match(universalSource, /Clear session context/);
  assert.match(universalSource, /Held only in this component state/);
  assert.match(universalSource, /nothing is saved to your account or sent to an external service/i);
  for (const forbidden of [
    /\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\blocalStorage\b/, /\bsessionStorage\b/,
    /\bindexedDB\b/, /\bdocument\.cookie\b/, /\bprisma\b/i, /\bOpenAI\b/i, /\bAnthropic\b/i, /\bHuggingFace\b/i,
  ]) {
    assert.doesNotMatch(universalSource, forbidden);
  }
});

test("Priority D scientific calculator and manual keypad remain integrated and unmodified in available controls", () => {
  assert.match(calculatorSource, /export function ScientificCalculator/);
  assert.match(calculatorSource, /CALCULATOR_KEYPAD/);
  assert.match(calculatorSource, /StructuredMathWorkbench/);
  assert.match(workspaceSource, /import \{ ScientificCalculator \} from "@\/components\/workspace\/ScientificCalculator"/);
  assert.match(workspaceSource, /import \{ StructuredMathWorkbench \} from "@\/components\/workspace\/StructuredMathWorkbench"/);
  assert.match(workspaceSource, /import \{ UniversalQuestionSolver \} from "@\/components\/workspace\/UniversalQuestionSolver"/);
});
