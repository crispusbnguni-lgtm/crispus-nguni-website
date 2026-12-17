import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runUniversalQuestion } from "../src/lib/product/question-solver/solver.ts";
import { SPECIALIST_FORMULAS, specialistRegistrySummary } from "../src/lib/product/question-solver/specialist-formulas.ts";
import {
  FORMULA_KNOWLEDGE,
  calculateKnowledgeFormula,
  getKnowledgeFormula,
  legacyFormulaIds,
} from "../src/lib/product/question-solver/formula-knowledge.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const near = (actual, expected, tolerance = 1e-9) => {
  assert.equal(typeof actual, "number", `expected numeric value, got ${typeof actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
};

test("R04B-01 specialist formula records expose complete metadata and passing fixtures", () => {
  assert.equal(SPECIALIST_FORMULAS.length, 46);
  assert.equal(new Set(SPECIALIST_FORMULAS.map((record) => record.formulaId)).size, 46);
  const summary = specialistRegistrySummary();
  assert.equal(summary.totalRecords, 46);
  assert.equal(summary.totalFixtures, 92);
  const legacyIds = new Set(legacyFormulaIds());
  for (const record of SPECIALIST_FORMULAS) {
    assert.ok(!legacyIds.has(record.formulaId), record.formulaId);
    assert.ok(getKnowledgeFormula(record.formulaId), record.formulaId);
    assert.ok(record.topic.length > 0, record.formulaId);
    assert.ok(record.objective.length > 0, record.formulaId);
    assert.ok(record.expression.length > 0, record.formulaId);
    assert.ok(record.requiredVariables.length > 0, record.formulaId);
    assert.ok(record.assumptions.length > 0, record.formulaId);
    assert.ok(record.validityConditions.length > 0, record.formulaId);
    assert.ok(record.sources.length > 0, record.formulaId);
    assert.ok(record.verificationMethods.length > 0, record.formulaId);
    assert.ok(record.limitations.length > 0, record.formulaId);
    assert.ok(record.exampleFixtures.length >= 2, record.formulaId);
    for (const fixture of record.exampleFixtures) {
      const computed = calculateKnowledgeFormula(record.formulaId, fixture.inputs);
      assert.equal(computed.ok, true, `${record.formulaId}: ${JSON.stringify(fixture.inputs)}`);
      near(computed.value, fixture.expected, 1e-9);
    }
  }
  assert.equal(FORMULA_KNOWLEDGE.length, 73);
  assert.equal(getKnowledgeFormula("nonexistent.specialist"), null);
});

test("R04B-02 integrated specialist formulas match the Chat 1 R04A dossier independent reference vectors", () => {
  const dossier = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/intelligent-calculator-studio/evidence/round04a/formula-dossier.json"), "utf8"));
  assert.equal(dossier.formulas.length, 46);
  const integratedIds = new Set(SPECIALIST_FORMULAS.map((record) => record.formulaId));
  let checked = 0;
  for (const formula of dossier.formulas) {
    if (!integratedIds.has(formula.formula_id)) continue;
    for (const vector of formula.independent_reference_vectors) {
      const inputs = Object.fromEntries(
        Object.entries(vector.inputs).map(([key, value]) => [key, Array.isArray(value) ? value.map(Number) : Number(value)]),
      );
      const computed = calculateKnowledgeFormula(formula.formula_id, inputs);
      assert.equal(computed.ok, true, `${formula.formula_id}:${vector.vector_id}`);
      const toleranceMatch = /(\d+(?:\.\d+)?(?:e[-+]?\d+)?)/i.exec(vector.tolerance ?? "");
      const tolerance = toleranceMatch ? Number(toleranceMatch[1]) : 1e-9;
      near(computed.value, Number(vector.expected_value), tolerance);
      checked += 1;
    }
  }
  assert.equal(checked, 92);
  assert.equal(integratedIds.size, 46);
});

test("R04B-03 all 42 R04A expanded holdout questions execute through the actual Universal Question Solver pathway", () => {
  const dataset = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/intelligent-calculator-studio/evidence/round04a/expanded-research-questions.json"), "utf8"));
  assert.equal(dataset.questions.length, 42);
  const results = dataset.questions.map((question) => ({
    question,
    result: runUniversalQuestion({ question: question.original_question_text }),
  }));
  const solved = results.filter(({ result }) => result.ok && result.status === "solved");
  assert.equal(solved.length, 38);
  for (const { question, result } of solved) {
    assert.ok(result.answer?.text, question.question_id);
    assert.equal(result.verification.verified, true, question.question_id);
    assert.ok(result.plan.operationRecords.length > 0, question.question_id);
  }

  const specialistHoldoutIds = [
    "R04A-EXP-019", "R04A-EXP-020", "R04A-EXP-023", "R04A-EXP-024", "R04A-EXP-025",
    "R04A-EXP-026", "R04A-EXP-027", "R04A-EXP-028", "R04A-EXP-029", "R04A-EXP-030",
    "R04A-EXP-031", "R04A-EXP-032", "R04A-EXP-033", "R04A-EXP-034", "R04A-EXP-035",
    "R04A-EXP-036", "R04A-EXP-037", "R04A-EXP-038",
  ];
  const specialistIds = new Set(SPECIALIST_FORMULAS.map((record) => record.formulaId));
  for (const id of specialistHoldoutIds) {
    const { result } = results.find((item) => item.question.question_id === id);
    assert.equal(result.ok, true, id);
    assert.equal(result.status, "solved", id);
    assert.equal(result.plan.engineIds[0], "knowledge-formula", id);
    assert.ok(specialistIds.has(result.intent.intentId), `${id}:${result.intent.intentId}`);
  }

  const clarificationIds = ["R04A-EXP-039", "R04A-EXP-040"];
  for (const id of clarificationIds) {
    const { result } = results.find((item) => item.question.question_id === id);
    assert.equal(result.ok, false, id);
    assert.equal(result.status, "needs-clarification", id);
    assert.equal(result.answer, undefined, id);
    assert.ok(result.missingInformation.length > 0, id);
  }

  const domain = results.find((item) => item.question.question_id === "R04A-EXP-041").result;
  assert.equal(domain.ok, false);
  assert.equal(domain.status, "invalid");
  assert.equal(domain.answer, undefined);
  assert.match(domain.explanation.finalAnswer, /positive|domain/i);

  const unsupported = results.find((item) => item.question.question_id === "R04A-EXP-042").result;
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.intent.intentId, "uqs.intent.symbolic-transform");
  assert.equal(unsupported.unsupported.code, "unsupported-engine-capability");
  assert.equal(unsupported.answer, undefined);
});

test("R04B-04 decimal parameter-property fix and symbolic capabilities execute under Node strip-only TypeScript", () => {
  const decimal = runUniversalQuestion({ question: "Calculate 0.1 + 0.2 to 30 decimal places" });
  assert.equal(decimal.ok, true);
  assert.equal(decimal.intent.intentId, "uqs.intent.decimal-evaluate");
  assert.equal(decimal.answer.text, "0.300000000000000000000000000000");
  assert.equal(decimal.verification.verified, true);

  const derivative = runUniversalQuestion({ question: "Find the derivative of 3x^3 - 5x + 2 with respect to x." });
  assert.equal(derivative.ok, true);
  assert.equal(derivative.intent.intentId, "uqs.intent.symbolic-differentiate");
  assert.equal(derivative.answer.text, "9x^2 - 5");
  assert.equal(derivative.verification.verified, true);

  const limit = runUniversalQuestion({ question: "Find the limit of (x^2 - 4)/(x - 2) as x approaches 2." });
  assert.equal(limit.ok, true);
  assert.equal(limit.intent.intentId, "uqs.intent.symbolic-limit");
  assert.equal(limit.answer.text, "4");
  assert.equal(limit.verification.verified, true);
});
