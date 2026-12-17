import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runUniversalQuestion } from "../src/lib/product/question-solver/solver.ts";
import { executeDecimalOperation } from "../src/lib/product/question-solver/decimal-engine.ts";
import { executeSymbolicOperation, evaluateExpressionAtPoint, evaluateDerivativeAtPoint } from "../src/lib/product/question-solver/symbolic-engine.ts";
import { renderSafeMath, latexPresentationCapabilities } from "../src/lib/product/question-solver/math-presentation.ts";
import { SPECIALIST_FORMULAS, specialistRegistrySummary, getSpecialistKnowledgeFormula } from "../src/lib/product/question-solver/specialist-formulas.ts";
import { calculateKnowledgeFormula, FORMULA_KNOWLEDGE, knowledgeRegistrySummary, getKnowledgeFormula } from "../src/lib/product/question-solver/formula-knowledge.ts";
import { ENGINE_REGISTRY } from "../src/lib/product/question-solver/engines.ts";
import { buildCalculationPlan, validateCalculationPlan } from "../src/lib/product/question-solver/plan.ts";
import { UQS_LIMITS } from "../src/lib/product/question-solver/contracts.ts";

const solve = (question, extra = {}) => runUniversalQuestion({ question, ...extra });
const dec = (operation) => executeDecimalOperation("op-1", { kind: "decimal", precision: 50, rounding: "ROUND_HALF_UP", ...operation });
const sym = (operation) => executeSymbolicOperation("op-1", operation);

test("R04B-DEC-01 high-precision decimal arithmetic avoids binary floating point drift and preserves exactness", () => {
  const sum = dec({ operation: "evaluate", expression: "0.1 + 0.2" });
  assert.equal(sum.ok, true);
  assert.equal(sum.answer.exactText, "0.3");
  assert.equal(sum.verification.verified, true);
  assert.equal(sum.engineId, "decimal-high-precision");

  const division = dec({ operation: "evaluate", expression: "1 / 3" });
  assert.equal(division.ok, true);
  assert.match(division.answer.approximateText, /^0\.33333333333333333333333333333333/);
  assert.equal(division.verification.verified, true);

  const percent = dec({ operation: "percent-of", percent: "12.5", value: "800", currency: "USD" });
  assert.equal(percent.ok, true);
  assert.equal(percent.answer.exactText, "100");
  assert.equal(percent.answer.currency, "USD");
  assert.equal(percent.verification.verified, true);

  const postfix = dec({ operation: "evaluate", expression: "15% * 240" });
  assert.equal(postfix.ok, true);
  assert.equal(postfix.answer.exactText, "36");
});

test("R04B-DEC-02 precision, all rounding modes, financial rounding and assumptions are explicit", () => {
  const cases = [
    ["ROUND_HALF_UP", "2.5", 0, "3"],
    ["ROUND_HALF_EVEN", "2.5", 0, "2"],
    ["ROUND_DOWN", "2.99", 0, "2"],
    ["ROUND_UP", "2.01", 0, "3"],
    ["ROUND_FLOOR", "-2.1", 0, "-3"],
    ["ROUND_CEIL", "-2.9", 0, "-2"],
  ];
  for (const [rounding, value, decimalPlaces, expected] of cases) {
    const result = executeDecimalOperation("op-round", { kind: "decimal", operation: "round", value, decimalPlaces, rounding, precision: 40 });
    assert.equal(result.ok, true, rounding);
    assert.equal(result.answer.roundedText, expected, rounding);
    assert.equal(result.verification.verified, true, rounding);
    assert.match(result.answer.representation, new RegExp(`rounding ${rounding}`));
  }
  const money = dec({ operation: "round", value: "1234.565", decimalPlaces: 2, currency: "USD" });
  assert.equal(money.ok, true);
  assert.equal(money.answer.roundedText, "1234.57");
  assert.equal(money.answer.currency, "USD");

  const lowPrecision = executeDecimalOperation("op-p", { kind: "decimal", operation: "evaluate", expression: "1 / 3", precision: 5 });
  assert.equal(lowPrecision.ok, true);
  assert.match(lowPrecision.answer.representation, /precision 5/);

  assert.equal(executeDecimalOperation("op-bad", { kind: "decimal", operation: "evaluate", expression: "2+2", precision: 0 }).code, "invalid-precision");
  assert.equal(executeDecimalOperation("op-bad", { kind: "decimal", operation: "evaluate", expression: "2+2", rounding: "ROUND_NOPE" }).code, "invalid-rounding");
  assert.equal(dec({ operation: "evaluate", expression: "2+2", currency: "usd" }).code, "invalid-currency");
  assert.equal(dec({ operation: "evaluate", expression: "1/0" }).code, "division-by-zero");
  assert.equal(dec({ operation: "evaluate", expression: "sqrt(-1)" }).code, "domain");
  assert.equal(dec({ operation: "evaluate", expression: "sin(1)" }).code, "unsupported");
});

test("R04B-DEC-03 simple/compound interest and high precision division/powers verify independently", () => {
  const simple = dec({ operation: "simple-interest", principal: "10000", ratePercent: "6", years: "4", currency: "USD", decimalPlaces: 2 });
  assert.equal(simple.ok, true);
  assert.equal(simple.answer.valueText, "2400");
  assert.equal(simple.verification.verified, true);

  const compound = dec({ operation: "compound-interest", principal: "10000", ratePercent: "6", years: "4", compoundsPerYear: 12, currency: "USD", decimalPlaces: 2 });
  assert.equal(compound.ok, true);
  assert.equal(compound.verification.verified, true);
  assert.equal(compound.answer.valueText.slice(0, 10), "12704.8916");

  const power = dec({ operation: "evaluate", expression: "2^100" });
  assert.equal(power.ok, true);
  assert.equal(power.answer.exactText, "1267650600228229401496703205376");

  const negative = dec({ operation: "simple-interest", principal: "-1", ratePercent: "5", years: "1" });
  assert.equal(negative.ok, false);
  assert.equal(negative.code, "domain");
});

test("R04B-SYM-01 symbolic simplify/expand/factor/algebraic fractions verify by independent numeric equivalence", () => {
  const simplify = sym({ kind: "symbolic", operation: "simplify", expression: "2*x + 3*x - 4 + 1", variable: "x" });
  assert.equal(simplify.ok, true);
  assert.equal(simplify.engineId, "symbolic-compute-engine");
  assert.equal(simplify.verification.verified, true);
  assert.match(simplify.answer.text.replace(/\s+/g, ""), /5\*?x-3|5x-3/);

  const expand = sym({ kind: "symbolic", operation: "expand", expression: "(x + 3)^2", variable: "x" });
  assert.equal(expand.ok, true);
  assert.equal(expand.verification.verified, true);
  assert.match(expand.answer.text.replace(/\s+/g, ""), /x\^2\+6\*?x\+9/);

  const factor = sym({ kind: "symbolic", operation: "factor", expression: "x^2 - 5*x + 6", variable: "x" });
  assert.equal(factor.ok, true);
  assert.equal(factor.verification.verified, true);
  assert.match(factor.answer.text, /x/);

  const fraction = sym({ kind: "symbolic", operation: "simplify", expression: "(x^2 - 1)/(x - 1)", variable: "x" });
  assert.equal(fraction.ok, true);
  assert.equal(fraction.verification.verified, true);
  assert.match(fraction.answer.text.replace(/\s+/g, ""), /x\+1/);
});

test("R04B-SYM-02 equations, rearrangements, inequalities, derivatives, partial derivatives, integrals, limits and stationary points", () => {
  const linear = sym({ kind: "symbolic", operation: "solve", expression: "7*x - 4 = 3*x + 20", variable: "x" });
  assert.equal(linear.ok, true);
  assert.match(linear.answer.text, /x = 6/);
  assert.equal(linear.verification.verified, true);

  const quadratic = sym({ kind: "symbolic", operation: "solve", expression: "2*x^2 - 7*x + 3 = 0", variable: "x" });
  assert.equal(quadratic.ok, true);
  assert.equal(quadratic.verification.verified, true);
  assert.match(quadratic.answer.text, /x = 3/);
  assert.match(quadratic.answer.text, /1\/2/);

  const rearrange = sym({ kind: "symbolic", operation: "rearrange", expression: "2*x + 3*y = 12", variable: "y" });
  assert.equal(rearrange.ok, true);
  assert.equal(rearrange.verification.verified, true);
  assert.match(rearrange.answer.text, /^y = /);

  const less = sym({ kind: "symbolic", operation: "inequality", expression: "3*x - 5 < 7", variable: "x" });
  assert.equal(less.ok, true);
  assert.equal(less.answer.text, "x < 4");
  assert.equal(less.verification.verified, true);

  const flip = sym({ kind: "symbolic", operation: "inequality", expression: "-2*x + 3 <= 7", variable: "x" });
  assert.equal(flip.ok, true);
  assert.match(flip.answer.text, /^x >= -2$/);
  assert.equal(flip.verification.verified, true);

  const constant = sym({ kind: "symbolic", operation: "inequality", expression: "0*x + 1 < 2", variable: "x" });
  assert.equal(constant.ok, true);
  assert.equal(constant.answer.text, "All real numbers");

  const nonlinear = sym({ kind: "symbolic", operation: "inequality", expression: "x^2 < 4", variable: "x" });
  assert.equal(nonlinear.ok, true);
  assert.equal(nonlinear.answer.text, "-2 < x < 2");
  assert.equal(nonlinear.verification.verified, true);

  const derivative = sym({ kind: "symbolic", operation: "derivative", expression: "3*x^3 - 5*x + 2", variable: "x" });
  assert.equal(derivative.ok, true);
  assert.equal(derivative.verification.verified, true);
  assert.match(derivative.answer.text.replace(/\s+/g, ""), /9\*?x\^2-5/);

  const partial = sym({ kind: "symbolic", operation: "partial-derivative", expression: "x^2*y + y^3", variable: "y" });
  assert.equal(partial.ok, true);
  assert.equal(partial.verification.verified, true);
  assert.match(partial.answer.text.replace(/\s+/g, ""), /x\^2\+3\*?y\^2/);

  const indefinite = sym({ kind: "symbolic", operation: "integral", expression: "x^2", variable: "x" });
  assert.equal(indefinite.ok, true);
  assert.equal(indefinite.verification.verified, true);
  assert.match(indefinite.answer.text, /\+ C$/);

  const definite = sym({ kind: "symbolic", operation: "definite-integral", expression: "2*x", variable: "x", lower: "0", upper: "4" });
  assert.equal(definite.ok, true);
  assert.equal(definite.answer.text, "16");
  assert.equal(definite.verification.verified, true);

  const limit = sym({ kind: "symbolic", operation: "limit", expression: "(x^2 - 4)/(x - 2)", variable: "x", point: "2" });
  assert.equal(limit.ok, true);
  assert.equal(limit.answer.text, "4");
  assert.equal(limit.verification.verified, true);

  const oneSided = sym({ kind: "symbolic", operation: "limit", expression: "1/x", variable: "x", point: "0", direction: "right" });
  assert.equal(oneSided.ok, false);
  assert.equal(oneSided.unsupportedCapability.code, "unsupported-one-sided-limit");

  const stationary = sym({ kind: "symbolic", operation: "stationary-points", expression: "x^2 - 4*x + 1", variable: "x" });
  assert.equal(stationary.ok, true);
  assert.match(stationary.answer.text, /x = 2/);
  assert.equal(stationary.verification.verified, true);

  assert.ok(Math.abs(evaluateExpressionAtPoint("x^3 - 2", "x", 1.5) - 1.375) < 1e-12);
  assert.ok(Math.abs(evaluateDerivativeAtPoint("x^3 - 2", "x", 1.5) - 6.75) < 1e-12);
  assert.equal(evaluateExpressionAtPoint("not valid ((", "x", 1), null);
});

test("R04B-SYM-03 unsupported symbolic operations are reported honestly without fabricated answers", () => {
  const unsupportedSolve = sym({ kind: "symbolic", operation: "solve", expression: "sin(x) = x/10", variable: "x" });
  if (!unsupportedSolve.ok) {
    assert.ok(unsupportedSolve.code.startsWith("unsupported") || unsupportedSolve.unsupportedCapability);
    assert.equal(unsupportedSolve.answer, undefined);
  } else {
    assert.equal(unsupportedSolve.verification.verified, true);
  }
  const laplace = solve("Find the inverse Laplace transform of 1/(s^2 + 1)");
  assert.equal(laplace.status, "unsupported");
  assert.equal(laplace.answer, undefined);
  assert.ok(laplace.unsupported);
  const logDomain = solve("Evaluate ln(0)");
  assert.equal(logDomain.status, "invalid");
  assert.equal(logDomain.answer, undefined);
});

test("R04B-SOLVER-01 natural questions route through the universal solver to symbolic and decimal engines", () => {
  const cases = [
    ["Expand (x + 3)^2.", "x^2 + 6x + 9"],
    ["Simplify 2(x + 4) - 3(x - 1).", "11 - x"],
    ["Find the derivative of 3x^3 - 5x + 2 with respect to x.", "9x^2 - 5"],
    ["Evaluate the definite integral of 2x from x = 0 to x = 4.", "16"],
    ["Find the limit of (x^2 - 4)/(x - 2) as x approaches 2.", "4"],
  ];
  for (const [question, expected] of cases) {
    const result = solve(question);
    assert.equal(result.ok, true, question);
    assert.equal(result.answer.text, expected, question);
    assert.equal(result.verification.verified, true, question);
    assert.ok(result.explanation.method.length > 0);
    assert.ok(result.explanation.steps.length > 0);
    assert.ok(result.explanation.givenInformation.length > 0);
  }
  const decimal = solve("Calculate 0.1 + 0.2 with high precision.");
  assert.equal(decimal.ok, true);
  assert.equal(decimal.answer.exactText, "0.3");
  assert.equal(decimal.intent.intentId, "uqs.intent.decimal-evaluate");
  assert.equal(decimal.verification.verified, true);
  const override = solve("0.1 + 0.2", { override: "decimal" });
  assert.equal(override.ok, true);
  assert.equal(override.answer.exactText, "0.3");
});

test("R04B-SPECIALIST-01 specialist formula registry has 46 records/92 fixtures, passes all fixtures, and preserves baseline 73/140", () => {
  const summary = specialistRegistrySummary();
  assert.equal(summary.totalRecords, 46);
  assert.equal(summary.totalFixtures, 92);
  assert.equal(SPECIALIST_FORMULAS.length, 46);
  const base = knowledgeRegistrySummary();
  assert.equal(base.totalRecords, 73);
  assert.equal(base.legacyRecords, 67);
  assert.equal(FORMULA_KNOWLEDGE.length, 73);
  assert.equal(FORMULA_KNOWLEDGE.reduce((count, record) => count + record.exampleFixtures.length, 0), 140);

  let fixtureCount = 0;
  for (const record of SPECIALIST_FORMULAS) {
    assert.equal(typeof getSpecialistKnowledgeFormula(record.formulaId), "object", record.formulaId);
    assert.equal(getKnowledgeFormula(record.formulaId)?.formulaId, record.formulaId);
    for (const fixture of record.exampleFixtures) {
      fixtureCount += 1;
      const result = calculateKnowledgeFormula(record.formulaId, fixture.inputs);
      assert.equal(result.ok, true, `${record.formulaId}: ${JSON.stringify(result)}`);
      if (result.ok) {
        const tolerance = 1e-9 * Math.max(1, Math.abs(fixture.expected));
        assert.ok(Math.abs(result.value - fixture.expected) <= tolerance, `${record.formulaId}: ${result.value} != ${fixture.expected}`);
      }
      const extraAllowed = calculateKnowledgeFormula(record.formulaId, { ...fixture.inputs, lengthScale: 1 });
      assert.equal(extraAllowed.ok, true, `${record.formulaId} extra numeric metadata`);
    }
  }
  assert.equal(fixtureCount, 92);
  assert.equal(calculateKnowledgeFormula("math.permutations", { n: 5, r: 2 }).value, 20);
  assert.equal(calculateKnowledgeFormula("math.permutations", { n: -1, r: 2 }).ok, false);
});

test("R04B-SPECIALIST-02 all 28 newly integrated specialist formulas route natural questions through the real universal solver", () => {
  const cases = [
    ["actuarial.nominal-rate", "Convert an effective annual rate of 5% to a nominal annual rate convertible semi-annually."],
    ["actuarial.discount-factor", "Find the present value discount factor at an effective annual interest rate of 6%."],
    ["actuarial.force-of-interest", "Compute the force of interest equivalent to an effective annual rate of 6%."],
    ["actuarial.perpetuity-immediate-pv", "Find the present value of a level perpetuity-immediate paying 240 per period at an effective rate of 6% per period."],
    ["actuarial.increasing-annuity-immediate-pv", "Find the present value of an increasing annuity-immediate with base payment 100, effective rate 5% per period, over 5 payments."],
    ["actuarial.constant-force-survival", "Find the probability of surviving 10 years under a constant force of mortality of 0.02."],
    ["actuarial.table-survival-probability", "A life table has l_x = 100000 and l_{x+t} = 94000. Find the survival probability."],
    ["actuarial.conditional-survival-probability", "Given survival function S(x) = 0.97 and S(x+t) = 0.94, find the conditional survival probability."],
    ["actuarial.whole-life-apv-constant-force", "Find the actuarial present value of a continuous whole-life benefit per unit under a constant force of mortality of 0.02 and an effective annual rate of 5%."],
    ["actuarial.term-life-apv-constant-force", "Find the actuarial present value per unit for a 10-year term life continuous benefit under constant force of mortality 0.02 and effective annual rate 5%."],
    ["actuarial.level-net-premium", "Find the level net premium when the net single premium is $600 and the annuity-due factor is 12."],
    ["actuarial.gross-premium-loading", "Find the gross premium if the net premium is $400 and the expense loading ratio is 0.2."],
    ["actuarial.prospective-net-premium-reserve", "Find the prospective net-premium reserve with APV of future benefits $800, annual net premium $50, and future annuity-due factor 12."],
    ["actuarial.exponential-var", "Find the exponential Value at Risk for a mean loss of $1000 at confidence level 0.95."],
    ["actuarial.exponential-tvar", "Find the exponential Tail Value at Risk for a mean loss of $1000 at confidence level 0.95."],
    ["actuarial.aggregate-expected-loss", "Find the expected aggregate loss when expected frequency is 12 claims per period and expected severity is $750."],
    ["stats.poisson-pmf", "Find the Poisson probability P(X = 3) for a Poisson mean rate of 2.5."],
    ["stats.sample-size-for-mean", "Find the required sample size for a margin of error of 2 with z = 1.96 and standard deviation 10."],
    ["stats.pooled-proportion-se", "Find the pooled standard error for two proportions with x1 = 30, n1 = 100, x2 = 40, n2 = 100."],
    ["finance.bond-price", "Find the price of a bond with face value $1000, coupon rate 6%, yield to maturity 6%, and 3 years to maturity."],
    ["finance.macaulay-duration", "Find the Macaulay duration of cash flows [100, 100, 1100] at a yield of 5%."],
    ["finance.modified-duration", "Find the modified duration for a Macaulay duration of 2.75 and a yield of 5%."],
    ["finance.dividend-discount-price", "Find the intrinsic value of a share with next dividend $2, required return 8%, and growth rate 3%."],
    ["engineering.axial-strain", "Find the engineering axial strain for a change in length of 0.002 m and original length 2 m."],
    ["engineering.youngs-modulus", "Find Young's modulus when stress is 6000000 Pa and strain is 0.001."],
    ["engineering.reynolds-number", "Find the Reynolds number for density 1000 kg/m^3, velocity 2 m/s, diameter 0.05 m, and dynamic viscosity 0.001 Pa*s."],
    ["electrical.capacitor-energy", "Find the energy stored in a capacitor with capacitance 0.0001 F and voltage 12 V."],
    ["computer-science.data-transfer-time", "Find the data transfer time for 250000000 bytes at a bandwidth of 1250000000 bytes per second."],
  ];
  for (const [expectedIntent, question] of cases) {
    const result = solve(question);
    assert.equal(result.ok, true, `${expectedIntent}: ${JSON.stringify(result)}`);
    assert.equal(result.status, "solved", expectedIntent);
    assert.equal(result.intent.intentId, expectedIntent, question);
    assert.equal(result.verification?.verified, true, expectedIntent);
    assert.ok(result.answer?.text.length > 0, expectedIntent);
    assert.ok(result.plan.operationRecords.length >= 1, expectedIntent);
  }
});

test("R04B-BENCH-01 representative validated R04A questions are solved through the actual universal pathway", () => {
  const datasetPath = new URL("../docs/intelligent-calculator-studio/evidence/round04a/expanded-research-questions.json", import.meta.url);
  const dataset = JSON.parse(fs.readFileSync(datasetPath, "utf8"));
  assert.equal(dataset.questions.length, 42);
  const eligible = dataset.questions.filter((q) => !["R04A-EXP-039", "R04A-EXP-040", "R04A-EXP-041", "R04A-EXP-042"].includes(q.question_id));
  assert.equal(eligible.length, 38);
  for (const question of eligible) {
    const result = solve(question.original_question_text);
    assert.equal(result.ok, true, `${question.question_id}: ${JSON.stringify(result.explanation)}`);
    assert.equal(result.status, "solved", question.question_id);
    assert.equal(result.verification.verified, true, question.question_id);
    assert.ok(result.plan.operationRecords.length >= 1, question.question_id);
    assert.ok(result.explanation.finalAnswer.length > 0, question.question_id);
    assert.ok(result.explanation.verification.length > 0, question.question_id);
  }
  const find = (id) => dataset.questions.find((q) => q.question_id === id).original_question_text;
  const gamma = solve(find("R04A-EXP-011"));
  assert.equal(gamma.answer.text, "153.938040026 cm²");
  const pythagoras = solve(find("R04A-EXP-010"));
  assert.equal(pythagoras.answer.text, "15 cm");
  const bayes = solve(find("R04A-EXP-017"));
  assert.ok(bayes.answer.text.startsWith("0.268656716418"));
  const clarification = solve(find("R04A-EXP-039"));
  assert.equal(clarification.status, "needs-clarification");
  assert.ok((clarification.missingInformation ?? []).length >= 3);
  const ambiguity = solve(find("R04A-EXP-040"));
  assert.equal(ambiguity.status, "needs-clarification");
  assert.equal(ambiguity.answer, undefined);
  const domain = solve(find("R04A-EXP-041"));
  assert.equal(domain.status, "invalid");
  const unsupported = solve(find("R04A-EXP-042"));
  assert.equal(unsupported.status, "unsupported");
});

test("R04B-PLAN-01 multipart dependent plan executes in order with validated substitution, traceability and matched explanations", () => {
  const result = solve("Start with 100, increase by 10%, then subtract 10%, then round to 2 decimal places.");
  assert.equal(result.ok, true);
  assert.equal(result.intent.intentId, "uqs.intent.multipart-dependent-plan");
  assert.ok(result.answer.text.includes("99.00"));
  assert.equal(result.status, "solved");
  assert.equal(result.plan.operations.length, 4);
  assert.deepEqual(result.plan.operations[1].dependsOn, ["op-1"]);
  assert.deepEqual(result.plan.operations[2].dependsOn, ["op-2"]);
  assert.deepEqual(result.plan.operations[3].dependsOn, ["op-3"]);
  assert.ok(result.plan.operations[1].expression.includes("{{op-1}}"));
  assert.equal(result.plan.operationRecords.every((record) => record.status === "verified"), true);
  assert.equal(result.plan.intermediateResults.length, 4);
  assert.match(result.plan.intermediateResults[0], /^op-1: 100\[|op-1: 100$/);
  assert.match(result.plan.intermediateResults[1], /op-2: 110.*depends on op-1/);
  assert.match(result.plan.intermediateResults[2], /op-3: 99.*depends on op-2/);
  assert.match(result.plan.intermediateResults[3], /op-4: 99\.00.*depends on op-3/);
  assert.ok(result.explanation.steps.some((step) => step.includes("Step 2: increase by 10%: Evaluate 100 * (1 + 10/100)")));
  assert.ok(result.explanation.steps.some((step) => step.includes("Step 3: decrease by 10%: Evaluate 110 * (1 - 10/100)")));
  assert.ok(result.explanation.finalAnswer.includes("99"));
  assert.equal(result.explanation.verification.includes("Step 4"), true);
});

test("R04B-PLAN-02 failed prerequisite blocks dependent execution, invalid plans are rejected, and cancellation halts before execution", () => {
  const dividedByZero = solve("Start with 10, then divide by 0, then add 5.");
  assert.equal(dividedByZero.ok, false);
  assert.equal(dividedByZero.status, "invalid");
  assert.equal(dividedByZero.answer, undefined);
  assert.equal(dividedByZero.plan.operations.length, 3);
  assert.equal(dividedByZero.plan.operationRecords[0].status, "verified");
  assert.equal(dividedByZero.plan.operationRecords[1].status, "blocked");
  assert.equal(dividedByZero.plan.operationRecords[2].status, "blocked");
  assert.match(dividedByZero.plan.operationRecords[2].resultSummary, /not executed because an earlier operation failed/);
  assert.match(dividedByZero.explanation.finalAnswer, /not executed|cannot|prerequisite|divide by zero|Division/i);

  const controller = new AbortController();
  controller.abort();
  const cancelled = solve("Start with 100, increase by 10%, then subtract 10%.", { signal: controller.signal });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.status, "invalid");
  assert.match(cancelled.plan.intermediateResults.join(" "), /cancelled/i);
  assert.match(cancelled.plan.operationRecords[0].resultSummary, /cancelled/i);
  assert.equal(cancelled.plan.operationRecords[0].status, "blocked");
  assert.match(cancelled.plan.operationRecords[1].resultSummary, /not executed because an earlier operation failed/);

  const invalidOperations = [
    { id: "op-1", kind: "decimal", operation: "evaluate", expression: "1 + 1" },
    { id: "op-2", kind: "decimal", operation: "evaluate", expression: "{{op-1}} + 1", dependsOn: ["op-3"] },
  ];
  const invalidPlan = buildCalculationPlan({
    originalQuestion: "invalid plan",
    normalizedQuestion: "invalid plan",
    classification: {
      match: {
        kind: "multipart",
        intentId: "uqs.intent.multipart-dependent-plan",
        label: "test",
        subject: "mathematics",
        topic: "test",
        objective: "test",
        methodSummary: "test",
        matchedRule: "test",
      },
      operations: invalidOperations,
      requestedUnknowns: ["result"],
    },
    operations: invalidOperations,
    knownQuantities: [],
    assumptions: [],
  });
  const validation = validateCalculationPlan(invalidPlan);
  assert.equal(validation.ok, false);
  assert.ok(validation.issues.some((issue) => /dependency op-3 must refer to an earlier operation id/.test(issue)));

  const tooMany = Array.from({ length: UQS_LIMITS.maxOperationsPerPlan + 1 }, (_, i) => `add ${i + 1}`).join(", then ");
  const over = solve(`Start with 0, then ${tooMany}.`);
  assert.equal(over.status, "unsupported");
  assert.match(over.unsupported?.message ?? "", /exceeding the bounded limit/);

  const formulaFailure = executeDecimalOperation("op-f", { kind: "decimal", operation: "percent-of", percent: "10", value: "abc" });
  assert.equal(formulaFailure.ok, false);
  assert.equal(formulaFailure.code, "syntax");
});

test("R04B-ENGINE-01 engine registry exposes decimal and symbolic adapters and preserves existing engines", () => {
  assert.equal(ENGINE_REGISTRY.length, 14);
  const decimal = ENGINE_REGISTRY.find((engine) => engine.id === "decimal-high-precision");
  const symbolic = ENGINE_REGISTRY.find((engine) => engine.id === "symbolic-compute-engine");
  assert.ok(decimal?.operations.includes("decimal"));
  assert.ok(symbolic?.operations.includes("symbolic"));
  assert.ok(decimal.limits.length > 0 && decimal.verificationCapabilities.length > 0);
  assert.ok(symbolic.limits.length > 0 && symbolic.verificationCapabilities.length > 0);
  for (const id of ["exact-rational", "scientific-expression", "equation-solver", "simultaneous-solver", "formula-registry", "knowledge-formula"]) {
    assert.ok(ENGINE_REGISTRY.some((engine) => engine.id === id), id);
  }
});

test("R04B-PRESENT-01 KaTeX presentation escapes safely and rejects unsafe or unbounded markup", () => {
  const supported = [
    String.raw`\frac{3}{4} + 1\frac{1}{2}`,
    String.raw`x^2 + \sqrt{9}`,
    String.raw`\ln(x) + \log_{10}(y)`,
    String.raw`x \le 4 \land y \ge -2`,
    String.raw`\begin{bmatrix}1 & 2\\3 & 4\end{bmatrix} \vec{v}`,
    String.raw`\sum_{i=1}^{n} i \quad \prod_{k=1}^{m} k`,
    String.raw`\frac{d}{dx} x^3 \quad \int_0^4 2x\,dx \quad \lim_{x \to 2} f(x)`,
    String.raw`\alpha + \beta + \gamma + \pi + \infty`,
  ];
  for (const latex of supported) {
    const rendered = renderSafeMath(latex);
    assert.equal(rendered.ok, true, latex);
    assert.ok(rendered.html.includes("katex"), latex);
    assert.equal(rendered.plainText, latex);
  }
  const block = renderSafeMath(String.raw`\int_0^4 2x\,dx`, { displayMode: true });
  assert.equal(block.ok, true);
  assert.match(block.html, /katex-display/);

  for (const unsafe of [
    String.raw`\href{javascript:alert(1)}{click}`,
    String.raw`\url{https://example.com}`,
    String.raw`\htmlClass{evil}{x}`,
    String.raw`\htmlStyle{color:red}{x}`,
    String.raw`\includegraphics{file.png}`,
    String.raw`\input{/etc/passwd}`,
    String.raw`\newcommand{\x}{y}\x`,
    String.raw`\def\x{y}`,
    String.raw`\color{red}{x}`,
    String.raw`\begin{macro}{\x}`,
  ]) {
    const rendered = renderSafeMath(unsafe);
    assert.equal(rendered.ok, false, unsafe);
    assert.ok(!rendered.html.includes("<a "), unsafe);
    assert.ok(!rendered.html.includes('class="evil"'), unsafe);
    assert.ok(!rendered.html.includes("<img"), unsafe);
    assert.ok(!rendered.html.includes("<script"), unsafe);
  }
  const xss = renderSafeMath("<script>alert(1)</script>");
  assert.ok(!xss.html.includes("<script>"));
  assert.ok(!xss.html.includes("</script>"));
  if (!xss.ok) assert.ok(xss.html.includes("&lt;script&gt;"));
  const deep = renderSafeMath("{".repeat(UQS_LIMITS.maxLatexDepth + 2) + "x" + "}".repeat(UQS_LIMITS.maxLatexDepth + 2));
  assert.equal(deep.ok, false);
  const long = renderSafeMath("x".repeat(UQS_LIMITS.maxSymbolicCharacters + 1));
  assert.equal(long.ok, false);
  assert.equal(renderSafeMath(123).ok, false);
  assert.equal(renderSafeMath("").ok, false);
  assert.equal(renderSafeMath(String.raw`\unknowncommand`).ok, false);
  assert.ok(renderSafeMath(String.raw`\unknowncommand`).html.length > 0);
  assert.ok(latexPresentationCapabilities().length >= 6);
});

test("R04B-UI-01 SafeMath and optional lazy MathLive preserve plain text/keypad and accessibility contracts", () => {
  const safe = fs.readFileSync(new URL("../src/components/workspace/SafeMath.tsx", import.meta.url), "utf8");
  assert.match(safe, /renderSafeMath/);
  assert.match(safe, /aria-label/);
  assert.match(safe, /dangerouslySetInnerHTML/);
  assert.match(safe, /plainText|fallback/);

  const mathlive = fs.readFileSync(new URL("../src/components/workspace/MathLiveQuestionInput.tsx", import.meta.url), "utf8");
  assert.match(mathlive, /await import\("mathlive"\)/);
  assert.match(mathlive, /convertLatexToAsciiMath/);
  assert.match(mathlive, /mathVirtualKeyboardPolicy.*manual/);
  assert.match(mathlive, /fallback|unavailable/i);
  assert.match(mathlive, /maxLength|maxQuestionCharacters/);
  assert.ok(!/fetch\(|localStorage|sessionStorage|XMLHttpRequest|eval\(|new Function/.test(mathlive));

  const ui = fs.readFileSync(new URL("../src/components/workspace/UniversalQuestionSolver.tsx", import.meta.url), "utf8");
  assert.match(ui, /richInputEnabled/);
  assert.match(ui, /Use standard text box/);
  assert.match(ui, /MathLiveQuestionInput/);
  assert.match(ui, /SafeMath/);
  assert.match(ui, /id="universal-question-input"/);

  const layout = fs.readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /katex\/dist\/katex\.min\.css/);
});
