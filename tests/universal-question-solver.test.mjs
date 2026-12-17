import test from "node:test";
import assert from "node:assert/strict";
import { runUniversalQuestion } from "../src/lib/product/question-solver/solver.ts";
import {
  FORMULA_KNOWLEDGE,
  calculateKnowledgeFormula,
  getKnowledgeFormula,
  knowledgeRegistrySummary,
  legacyFormulaIds,
} from "../src/lib/product/question-solver/formula-knowledge.ts";
import { ENGINE_REGISTRY, engineForOperation, getEngineDescriptor } from "../src/lib/product/question-solver/engines.ts";
import { validateCalculationPlan } from "../src/lib/product/question-solver/plan.ts";
import { UQS_LIMITS, UQS_PLAN_VERSION } from "../src/lib/product/question-solver/contracts.ts";
import { FORMULAS } from "../src/lib/product/formula-registry.ts";
import { CALCULATOR_CONTROL_KEYS, CALCULATOR_KEYPAD } from "../src/lib/product/calculator-keypad.ts";

const solve = (question, extra = {}) => runUniversalQuestion({ question, ...extra });
const near = (actual, expected, tolerance = 1e-8) => {
  assert.equal(typeof actual, "number", `expected numeric value, got ${typeof actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
};

test("UQS-01/UQS-03 deterministic intent classification routes representative questions to the advertised engines", () => {
  const cases = [
    ["Solve x^2 - 5x + 6 = 0", "uqs.intent.solve-equation", "solved", "x = 3"],
    ["Calculate (3 + 4i)(2 - i)", "uqs.intent.complex-expression", "solved", "10 + 5i"],
    ["Compute the dot product of (1, 2, 3) and (4, 5, 6)", "uqs.intent.vector-dot", "solved", "32"],
    ["Find the determinant of [1,2;3,4]", "uqs.intent.matrix-determinant", "solved", "-2"],
    ["Convert 90 km/h to m/s", "uqs.intent.unit-conversion", "solved", "25"],
    ["Find the mean of 2, 4, 6, 8", "stats.arithmetic-mean", "solved", "5"],
    ["What is 15% of 240?", "math.percentage-of", "solved", "36"],
  ];
  for (const [question, intentId, status, answer] of cases) {
    const result = solve(question);
    assert.equal(result.ok, true, question);
    assert.equal(result.status, status, question);
    assert.equal(result.intent.intentId, intentId, question);
    assert.match(result.answer.text, new RegExp(answer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), question);
    assert.equal(result.verification.verified, true, question);
  }
});

test("UQS-03 natural-language command variations and uncommanded questions are classified without a category menu", () => {
  const variations = [
    ["Please evaluate 7 * 8", "uqs.intent.evaluate-expression", "56"],
    ["Kindly find x if 5(x + 2) = 3x - 4", "uqs.intent.solve-equation", "x = -7"],
    ["Find the unknown y in 2y + 3 = 9", "uqs.intent.solve-equation", "y = 3"],
    ["Determine the value of 12 / 4", "uqs.intent.evaluate-expression", "3"],
    ["A program executes 1,000,000 instructions on a 2 GHz processor with an average CPI of 1.5. Calculate the execution time.", "computer-science.cpu-execution-time", "0.75 ms"],
    ["A loan of $10,000 at 6% per year for 5 years with payments at the end of each year. Find the annual repayment.", "finance.loan-payment", "$2,373.96"],
    ["Determine the accumulated value of KES 250,000 invested at 8% effective annual for 5 years.", "finance.future-value", "KES 367,332.02"],
  ];
  for (const [question, intentId, answer] of variations) {
    const result = solve(question);
    assert.equal(result.ok, true, question);
    assert.equal(result.intent.intentId, intentId, question);
    assert.ok(result.answer.text.includes(answer), `${question}: ${result.answer.text}`);
  }

  const unknowns = solve("Find the unknown y in 2y + 3 = 9");
  assert.equal(unknowns.plan.requestedUnknowns[0], "y");
  assert.equal(unknowns.answer.text, "y = 3");

  const rootsWorded = solve("Find the roots of the equation x^2 - 5x + 6 = 0.");
  assert.equal(rootsWorded.ok, true);
  assert.match(rootsWorded.answer.text, /x = 3/);
  assert.match(rootsWorded.answer.text, /x = 2/);
});

test("UQS-05 Unicode, superscripts, operators and supported LaTeX normalize before solving while preserving the original question", () => {
  const latex = String.raw`Calculate \frac{1}{2} + \frac{1}{3}`;
  const frac = solve(latex);
  assert.equal(frac.ok, true);
  assert.equal(frac.answer.exactText, "5/6");
  assert.equal(frac.plan.originalQuestion, latex);
  assert.notEqual(frac.plan.normalizedQuestion, latex);
  assert.match(frac.plan.normalizedQuestion, /\(1\)\/\(2\)/);

  const latexEquation = solve(String.raw`Solve \frac{x}{2} = 5`);
  assert.equal(latexEquation.ok, true);
  assert.equal(latexEquation.answer.text, "x = 10");

  const unicode = solve("Solve x² − 5x + 6 = 0");
  assert.equal(unicode.ok, true);
  assert.match(unicode.answer.text, /x = 3/);
  assert.match(unicode.answer.text, /x = 2/);

  const vulgar = solve("Calculate ½ + ¼");
  assert.equal(vulgar.ok, true);
  assert.equal(vulgar.answer.exactText, "3/4");

  const operators = solve("What is 8 × 5 − 6 ÷ 2?");
  assert.equal(operators.ok, true);
  assert.equal(operators.answer.text, "37 (37)");

  const sqrtUnicode = solve("Calculate √(9) + 2²");
  assert.equal(sqrtUnicode.ok, true);
  assert.equal(sqrtUnicode.answer.text, "7 (7)");
});

test("UQS-07 direct expression evaluation, linear/quadratic routing, and exact versus approximate results are explicit", () => {
  const direct = solve("Evaluate 1/2 + 1/4");
  assert.equal(direct.ok, true);
  assert.equal(direct.intent.intentId, "uqs.intent.evaluate-expression");
  assert.equal(direct.answer.exactText, "3/4");
  assert.match(direct.answer.text, /3\/4/);
  assert.equal(direct.verification.verified, true);

  const exactThird = solve("Calculate 1/3");
  assert.equal(exactThird.answer.exactText, "1/3");
  assert.match(exactThird.answer.representation, /exact rational 1\/3/);

  const approx = solve("Evaluate sqrt(2)");
  assert.equal(approx.ok, true);
  assert.equal(approx.status, "solved");
  assert.equal(approx.answer.exactText, undefined);
  assert.equal(approx.answer.approximateText, "1.41421356237");
  assert.match(approx.answer.representation, /approximation/i);
  assert.equal(approx.verification.verified, true);

  const linear = solve("Solve 2x + 3 = 11");
  assert.equal(linear.ok, true);
  assert.equal(linear.answer.text, "x = 4");

  const quadratic = solve("Solve 3x^2 - 12 = 0");
  assert.equal(quadratic.ok, true);
  assert.equal(quadratic.intent.intentId, "uqs.intent.solve-equation");
  assert.match(quadratic.answer.text, /x = -2/);
  assert.match(quadratic.answer.text, /x = 2/);

  const fractionalRoot = solve(String.raw`Solve x^2 = \frac{1}{4}`);
  assert.equal(fractionalRoot.ok, true);
  assert.equal(fractionalRoot.answer.exactText, undefined);
  assert.match(fractionalRoot.answer.text, /1\/2/);
});

test("UQS-07 matrix, vector, complex and simultaneous-system routing returns independent exact results", () => {
  const determinant = solve("Find the determinant of matrix [1,2;3,4]");
  assert.equal(determinant.ok, true);
  assert.equal(determinant.intent.intentId, "uqs.intent.matrix-determinant");
  assert.equal(determinant.answer.text, "-2");
  assert.equal(determinant.verification.verified, true);

  const inverse = solve("Find the inverse of [1,2;3,4]");
  assert.equal(inverse.ok, true);
  assert.equal(inverse.intent.intentId, "uqs.intent.matrix-inverse");
  assert.equal(inverse.answer.text, "[-2, 1; 3/2, -1/2]");
  assert.equal(inverse.verification.verified, true);

  const transpose = solve("Find the transpose of matrix [1,2;3,4]");
  assert.equal(transpose.ok, true);
  assert.equal(transpose.answer.text, "[1, 3; 2, 4]");

  const trace = solve("Find the trace of matrix [1,2;3,4]");
  assert.equal(trace.ok, true);
  assert.equal(trace.answer.text, "5");

  const add = solve("Add matrices [1,2;3,4] and [5,6;7,8]");
  assert.equal(add.ok, true);
  assert.equal(add.answer.text, "[6, 8; 10, 12]");

  const norm = solve("Find the magnitude of vector (3, 4)");
  assert.equal(norm.ok, true);
  assert.equal(norm.answer.text, "5");

  const cross = solve("Find the cross product of (1,2,3) and (4,5,6)");
  assert.equal(cross.ok, true);
  assert.equal(cross.answer.text, "(-3, 6, -3)");

  const complex = solve("Calculate (1 + 2i) + (3 - 4i)");
  assert.equal(complex.ok, true);
  assert.equal(complex.intent.intentId, "uqs.intent.complex-expression");
  assert.equal(complex.answer.text, "4 − 2i");

  const productComplex = solve("Calculate (3 + 4i)(2 - i)");
  assert.equal(productComplex.ok, true);
  assert.equal(productComplex.answer.text, "10 + 5i");

  const system = solve("Solve the system 2x + y = 5 and x - y = 1.");
  assert.equal(system.ok, true);
  assert.equal(system.intent.intentId, "uqs.intent.simultaneous-linear-system");
  assert.equal(system.answer.text, "x = 2, y = 1");
  assert.equal(system.verification.verified, true);
});

test("UQS-03/UQS-04 variable, quantity, unit and currency extraction populates structured facts", () => {
  const cpu = solve("A program executes 1,000,000 instructions on a 2 GHz processor with an average CPI of 1.5. Calculate the execution time.");
  assert.equal(cpu.ok, true);
  assert.equal(cpu.answer.text, "0.75 ms");
  const known = Object.fromEntries(cpu.plan.knownQuantities.map((item) => [item.label, item]));
  assert.equal(known["Instruction count"].numericValue, 1_000_000);
  assert.equal(known["Instruction count"].unit, "instructions");
  assert.equal(known["Average CPI"].numericValue, 1.5);
  assert.equal(known["Clock rate"].numericValue, 2_000_000_000);
  assert.equal(known["Clock rate"].unit, "Hz");
  assert.ok(cpu.plan.unitsAndCurrencies.includes("instructions"));
  assert.ok(cpu.plan.unitsAndCurrencies.includes("Hz"));

  const force = solve("Calculate the force when mass is 10 kg and acceleration is 2 m/s^2.");
  assert.equal(force.ok, true);
  assert.equal(force.answer.text, "20 N");
  assert.equal(force.plan.knownQuantities.find((item) => item.label === "Mass").unit, "kg");
  assert.equal(force.plan.knownQuantities.find((item) => item.label === "Acceleration").unit, "m/s²");
  assert.ok(force.plan.unitsAndCurrencies.includes("kg"));
  assert.ok(force.plan.unitsAndCurrencies.includes("m/s²"));

  const mile = solve("Convert 1 mile to km");
  assert.equal(mile.ok, true);
  assert.equal(mile.answer.text, "25146/15625");
  assert.equal(mile.answer.representation, "exact-rational");

  const temperature = solve("Convert 100 degrees Celsius to Fahrenheit");
  assert.equal(temperature.ok, true);
  assert.equal(temperature.answer.text, "212");
});

test("UQS-03/UQS-07 financial, statistical, probability and engineering formula selection uses independent relations", () => {
  const simple = solve("Calculate the simple interest on $1,000 at 5% per year for 3 years.");
  assert.equal(simple.ok, true);
  assert.equal(simple.intent.intentId, "finance.simple-interest");
  assert.equal(simple.answer.text, "$150.00");

  const compound = solve("Calculate the compound interest on $1,000 at 5% per year for 2 years compounded annually.");
  assert.equal(compound.ok, true);
  assert.equal(compound.intent.intentId, "finance.compound-total");
  assert.equal(compound.answer.text, "$1,102.50");

  const annuityPv = solve("Find the present value of an annuity-immediate paying $100 at the end of each year for 5 years at 5% per year.");
  assert.equal(annuityPv.ok, true);
  assert.equal(annuityPv.intent.intentId, "finance.annuity-present-value");
  assert.equal(annuityPv.answer.text, "$432.95");

  const annuityFv = solve("What is the future value of an annuity-immediate with $100 annual payments for 5 years at 5%?");
  assert.equal(annuityFv.ok, true);
  assert.equal(annuityFv.answer.text, "$552.56");

  const present = solve("Find the present value of $1,000 received in 5 years at 8% per year.");
  assert.equal(present.ok, true);
  assert.equal(present.intent.intentId, "finance.present-value");
  assert.equal(present.answer.text, "$680.58");

  const future = solve("Find the future value of $1,000 at 5% per year for 3 years.");
  assert.equal(future.ok, true);
  assert.equal(future.intent.intentId, "finance.future-value");
  assert.equal(future.answer.text, "$1,157.63");

  const loan = solve("Find the monthly repayment of a loan of $10,000 at 6% per year for 5 years.");
  assert.equal(loan.status, "needs-clarification");
  assert.match(loan.missingInformation.join(" "), /Payment timing/i);

  const loanAnnual = solve("A loan of $10,000 at 6% per year for 5 years with payments at the end of each year. Find the annual repayment.");
  assert.equal(loanAnnual.ok, true);
  assert.equal(loanAnnual.answer.text, "$2,373.96");

  const bayes = solve("Given P(A) = 0.3, P(B|A) = 0.6 and P(B|A') = 0.2, find P(A|B).");
  assert.equal(bayes.ok, true);
  assert.equal(bayes.intent.intentId, "probability.bayes-posterior");
  near(Number(bayes.answer.numericValue), 0.5625, 1e-12);
  assert.equal(bayes.answer.text, "0.5625");

  const beam = solve("A simply supported beam of length 6 m has a point load of 12 kN at 2 m from the left support. Find the right reaction.");
  assert.equal(beam.ok, true);
  assert.equal(beam.answer.text, "4 kN");

  const mean = solve("Find the mean of 2, 4, 6, 8");
  assert.equal(mean.answer.text, "5");
  const sampleVariance = solve("Find the sample variance of 2, 4, 6, 8");
  near(Number(sampleVariance.answer.numericValue), 20 / 3, 1e-10);
  const populationVariance = solve("Find the population variance of 2, 4, 6, 8");
  near(Number(populationVariance.answer.numericValue), 5, 1e-10);
  const sampleSd = solve("Find the sample standard deviation of 2, 4, 6, 8");
  near(Number(sampleSd.answer.numericValue), Math.sqrt(20 / 3), 1e-9);
  const roundedVariance = solve("Calculate the sample variance of 2, 4, 6, 8 rounded to 2 decimal places.");
  assert.equal(roundedVariance.answer.roundedText ?? roundedVariance.answer.text, "6.67");
});

test("UQS-06 missing information, ambiguity, multi-results and unsupported capabilities are explicit structured outcomes", () => {
  const missingLoan = solve("Find the monthly repayment of a loan of $10,000 at 6% per year for 5 years.");
  assert.equal(missingLoan.ok, false);
  assert.equal(missingLoan.status, "needs-clarification");
  assert.ok(missingLoan.missingInformation.some((line) => /timing/i.test(line)));
  assert.equal(missingLoan.answer, undefined);

  const missingCompounding = solve("Calculate the compound interest on $1,000 at 5% per year for 2 years.");
  assert.equal(missingCompounding.status, "needs-clarification");
  assert.ok(missingCompounding.missingInformation.some((line) => /compounding frequency/i.test(line)));
  assert.equal(missingCompounding.answer, undefined);

  const ambiguous = solve("Find the variance of 2, 4, 6, 8");
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.status, "needs-clarification");
  assert.equal(ambiguous.intent.intentId, "uqs.intent.ambiguity-dispersion");
  assert.match(ambiguous.missingInformation.join(" "), /sample or a population/i);

  const multiStats = solve("Calculate the mean and sample variance of 2, 4, 6, 8");
  assert.equal(multiStats.ok, true);
  assert.equal(multiStats.plan.operations.length, 2);
  assert.match(multiStats.intent.intentId, /multi-stats/);
  assert.match(multiStats.answer.text, /arithmetic mean: 5/);
  assert.match(multiStats.answer.text, /6\.66666666667/);

  const triple = solve("Find the mean, median and range of 2, 4, 6, 8");
  assert.equal(triple.ok, true);
  assert.equal(triple.plan.operations.length, 3);
  assert.match(triple.answer.text, /mean: 5/);
  assert.match(triple.answer.text, /median: 5/);
  assert.match(triple.answer.text, /range: 6/);

  const complexRoots = solve("Find the roots of x^2 + 1 = 0");
  assert.equal(complexRoots.ok, true);
  assert.equal(complexRoots.answer.text, "x = i; x = −i");
  assert.equal(complexRoots.verification.verified, true);

  const symbolicSupported = [
    ["Find the derivative of x^3", "uqs.intent.symbolic-differentiate", "3x^2"],
    ["Integrate x^2 dx", "uqs.intent.symbolic-integrate", "x^3"],
    ["Simplify 2x + 3x", "uqs.intent.symbolic-simplify", "5x"],
  ];
  for (const [question, intentId, answer] of symbolicSupported) {
    const result = solve(question);
    assert.equal(result.ok, true, question);
    assert.equal(result.status, "solved", question);
    assert.equal(result.intent.intentId, intentId, question);
    assert.match(result.answer.text, new RegExp(answer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), question);
    assert.equal(result.verification.verified, true, question);
  }

  const unsupportedCases = [
    ["What is the probability of rolling a 4 on a fair die?", "uqs.intent.unsupported-probability", "unsupported-domain-capability"],
    ["Find the equilibrium price when demand is Qd = 100 - 2P and supply is Qs = 20 + 2P.", "uqs.intent.unsupported-economics", "unsupported-domain-capability"],
  ];
  for (const [question, intentId, code] of unsupportedCases) {
    const result = solve(question);
    assert.equal(result.ok, false, question);
    assert.equal(result.status, "unsupported", question);
    assert.equal(result.intent.intentId, intentId, question);
    assert.equal(result.unsupported.code, code, question);
    assert.equal(result.answer, undefined, question);
    assert.ok(result.unsupported.message.length > 20, question);
    assert.doesNotMatch(result.unsupported.message, /\b\d+(?:\.\d+)?\s*(?:kN|ms|%|\$)\b/, question);
  }
});

test("UQS-21 bounded session-local follow-ups reuse only supplied session entries and make retained assumptions visible", () => {
  const base = solve("Find the future value of $1,000 at 5% per year for 3 years.");
  assert.equal(base.ok, true);
  assert.equal(base.answer.text, "$1,157.63");
  assert.ok(base.sessionEntry);
  assert.equal(base.sessionEntry.id, 1);

  const rateChange = solve("What if the interest rate increases to 10%?", { session: { entries: [base.sessionEntry] } });
  assert.equal(rateChange.ok, true);
  assert.equal(rateChange.status, "solved");
  assert.equal(rateChange.answer.text, "$1,331.00");
  assert.match(rateChange.followUpNote, /Reused prior calculation #1/);
  assert.match(rateChange.followUpNote, /Rate per period changed from 5 to 10/);
  assert.match(rateChange.followUpNote, /all other prior values and assumptions were kept/i);
  assert.ok(rateChange.sessionEntry?.assumptions.some((line) => /compound|Reused prior calculation/i.test(line)));

  const totalInterest = solve("Now calculate the total interest earned.", { session: { entries: [base.sessionEntry, rateChange.sessionEntry] } });
  assert.equal(totalInterest.ok, true);
  assert.equal(totalInterest.answer.text, "$331.00");
  assert.match(totalInterest.followUpNote, /Total interest derived from prior session calculation #2/);
  assert.equal(totalInterest.sessionEntry.id, 3);

  const noSession = solve("What if the interest rate increases to 10%?");
  assert.equal(noSession.ok, false);
  assert.equal(noSession.status, "needs-clarification");
  assert.equal(noSession.intent.intentId, "uqs.intent.follow-up-parameter-change");
  assert.ok(noSession.missingInformation.some((line) => /prior calculation/i.test(line)));
  assert.equal(noSession.answer, undefined);
});

test("UQS-06 calculation-plan contract is structured data validated before and after engine execution", () => {
  const result = solve("Find the mean of 2, 4, 6, 8 rounded to 1 decimal place.");
  assert.equal(result.ok, true);
  const { plan } = result;
  assert.equal(plan.version, UQS_PLAN_VERSION);
  assert.equal(plan.resultStatus, "solved");
  assert.equal(plan.operationRecords[0].status, "verified");
  for (const field of [
    "originalQuestion", "normalizedQuestion", "subject", "topic", "intentId", "objective",
    "requestedUnknowns", "knownQuantities", "unitsAndCurrencies", "equations", "mathematicalDomain",
    "assumptions", "missingInformation", "candidateMethods", "selectedMethod", "requiredEngineCapabilities",
    "operations", "operationRecords", "intermediateResults", "precisionAndRounding", "verificationRequirements",
    "unsupportedCapabilities", "resultStatus",
  ]) {
    assert.ok(Object.hasOwn(plan, field), `missing plan field ${field}`);
  }
  assert.ok(Array.isArray(plan.operations) && plan.operations.length > 0);
  assert.equal(plan.operations[0].kind, "formula");
  assert.equal(plan.originalQuestion, "Find the mean of 2, 4, 6, 8 rounded to 1 decimal place.");
  assert.deepEqual(validateCalculationPlan(plan), { ok: true, issues: [] });

  const badOperation = structuredClone(plan);
  badOperation.operations[0].kind = "run-javascript";
  const badOperationCheck = validateCalculationPlan(badOperation);
  assert.equal(badOperationCheck.ok, false);
  assert.ok(badOperationCheck.issues.length > 0);

  const executableExpression = structuredClone(plan);
  executableExpression.operations[0] = { id: "op-1", kind: "evaluate-expression", expression: "eval('1+1')", angleUnit: "DEG" };
  const executableCheck = validateCalculationPlan(executableExpression);
  assert.equal(executableCheck.ok, false);

  const unsupportedPlan = structuredClone(plan);
  unsupportedPlan.requiredEngineCapabilities = [];
  unsupportedPlan.operations[0].kind = "solve-system";
  unsupportedPlan.operations[0].equations = "x + y = 1; x - y = 3";
  unsupportedPlan.unsupportedCapabilities = [{ capability: "test", code: "test", message: "test" }];
  const capabilityCheck = validateCalculationPlan(unsupportedPlan);
  assert.equal(capabilityCheck.ok, false);
});

test("UQS-07 engine registry advertises actual operations, limits, numeric representation and verification capabilities", () => {
  assert.equal(ENGINE_REGISTRY.length, 14);
  assert.equal(new Set(ENGINE_REGISTRY.map((descriptor) => descriptor.id)).size, ENGINE_REGISTRY.length);
  const operationKinds = [
    "evaluate-expression", "solve-equation", "solve-system", "substitute",
    "complex", "matrix", "vector", "conversion", "formula", "decimal", "symbolic",
  ];
  for (const descriptor of ENGINE_REGISTRY) {
    assert.ok(descriptor.label.length > 0, descriptor.id);
    assert.ok(descriptor.limits.length > 0, descriptor.id);
    assert.ok(descriptor.representation.length > 0, descriptor.id);
    assert.ok(descriptor.verificationCapabilities.length > 0, descriptor.id);
    assert.equal(descriptor.available, true, descriptor.id);
    for (const operation of descriptor.operations) assert.ok(operationKinds.includes(operation), `${descriptor.id}:${operation}`);
  }
  assert.equal(getEngineDescriptor("knowledge-formula").id, "knowledge-formula");
  assert.equal(getEngineDescriptor("nonexistent"), undefined);
  for (const kind of operationKinds) {
    const descriptor = engineForOperation(kind);
    assert.ok(descriptor.operations.includes(kind), kind);
  }
  assert.equal(engineForOperation("conversion").id, "conversions");
  assert.equal(engineForOperation("matrix").id, "matrix");
  assert.throws(() => engineForOperation("unknown-kind"), /No admitted engine/);
});

test("UQS-17 formula knowledge registry exposes stable metadata, versions, limitations and passing example fixtures for 67 legacy plus 6 new records", () => {
  assert.equal(FORMULAS.length, 67);
  assert.equal(FORMULAS.reduce((count, formula) => count + formula.referenceVectors.length, 0), 128);
  assert.equal(FORMULA_KNOWLEDGE.length, 73);
  assert.equal(new Set(FORMULA_KNOWLEDGE.map((record) => record.formulaId)).size, 73);
  const summary = knowledgeRegistrySummary();
  assert.equal(summary.totalRecords, 73);
  assert.equal(summary.legacyRecords, 67);
  assert.equal(summary.newKnowledgeRecords, 6);
  const legacyIds = legacyFormulaIds();
  assert.equal(legacyIds.length, 67);
  for (const id of legacyIds) assert.ok(getKnowledgeFormula(id), `legacy formula ${id} missing from knowledge registry`);

  const newIds = [
    "finance.loan-payment", "probability.bayes-posterior", "computer-science.cpu-execution-time",
    "engineering.beam-right-reaction", "finance.future-value-rate", "finance.future-value-periods",
  ];
  for (const id of newIds) {
    const record = getKnowledgeFormula(id);
    assert.ok(record, id);
    assert.ok(!legacyIds.includes(id));
    assert.ok(record.compatibleEngines.includes("knowledge-formula"));
  }

  for (const record of FORMULA_KNOWLEDGE) {
    assert.ok(record.subject.length > 0, record.formulaId);
    assert.ok(record.topic.length > 0, record.formulaId);
    assert.ok(record.objective.length > 0, record.formulaId);
    assert.ok(record.expression.length > 0, record.formulaId);
    assert.ok(record.requiredVariables.length > 0, record.formulaId);
    assert.ok(record.supportedUnknowns.length > 0, record.formulaId);
    assert.ok(record.unitDefinitions.length > 0, record.formulaId);
    assert.ok(record.assumptions.length > 0, record.formulaId);
    assert.ok(record.validityConditions.length > 0, record.formulaId);
    assert.ok(record.precisionRequirements.length > 0, record.formulaId);
    assert.ok(record.sources.length > 0, record.formulaId);
    assert.ok(record.verificationMethods.length > 0, record.formulaId);
    assert.ok(record.exampleFixtures.length > 0, record.formulaId);
    assert.ok(record.versionHistory.length > 0, record.formulaId);
    assert.ok(record.versionHistory.at(-1).version >= 1, record.formulaId);
    assert.ok(record.limitations.length > 0, record.formulaId);
    for (const fixture of record.exampleFixtures) {
      const computed = calculateKnowledgeFormula(record.formulaId, fixture.inputs);
      assert.equal(computed.ok, true, `${record.formulaId}: ${JSON.stringify(fixture.inputs)}`);
      near(computed.value, fixture.expected, 1e-9);
    }
  }

  near(calculateKnowledgeFormula("finance.loan-payment", { principal: 1000, ratePercent: 6, periods: 5 }).value, 237.396419, 1e-6);
  near(calculateKnowledgeFormula("probability.bayes-posterior", { pA: 0.3, pBGivenA: 0.6, pBGivenNotA: 0.2 }).value, 0.5625, 1e-12);
  near(calculateKnowledgeFormula("computer-science.cpu-execution-time", { instructions: 1_000_000, cpi: 1.5, clockRateHz: 2_000_000_000 }).value, 0.75, 1e-12);
  near(calculateKnowledgeFormula("engineering.beam-right-reaction", { load: 12, distanceFromLeft: 2, span: 6 }).value, 4, 1e-12);
  near(calculateKnowledgeFormula("finance.future-value-rate", { presentValue: 1000, futureValue: 1331, periods: 3 }).value, 10, 1e-9);
  near(calculateKnowledgeFormula("finance.future-value-periods", { presentValue: 1000, futureValue: 1331, ratePercent: 10 }).value, 3, 1e-9);
  assert.equal(calculateKnowledgeFormula("finance.loan-payment", { principal: 1000, ratePercent: 5, periods: 0 }).ok, false);
});

test("UQS-19 explanation fields describe the actual method and steps without fabricated retrospective reasoning", () => {
  const result = solve("Calculate 2 + 2");
  const { explanation, answer } = result;
  assert.match(explanation.questionInterpretation, /Arithmetic or scientific expression/);
  assert.ok(explanation.givenInformation.length >= 2);
  assert.ok(explanation.requiredQuantity.includes("2 + 2"));
  assert.match(explanation.method, /scientific-expression engine/);
  assert.ok(explanation.steps.length >= 2);
  assert.match(explanation.steps[0], /Normalized expression: 2 \+ 2/);
  assert.match(explanation.steps[1], /scientific expression engine \(angle unit DEG\)/);
  assert.equal(explanation.finalAnswer, answer.text);
  assert.match(explanation.verification, /^Verified — method: Separate bounded arithmetic parser/);
  assert.ok(explanation.assumptions.some((line) => /DEG/.test(line)));
  assert.ok(explanation.limitations.some((line) => /Bounded deterministic solver/.test(line)));

  const missing = solve("Find the monthly repayment of a loan of $10,000 at 6% per year for 5 years.");
  assert.match(missing.explanation.finalAnswer, /^Missing required information: Payment timing/);
  assert.ok(missing.explanation.limitations.some((line) => /required information/i.test(line)));

  const symbolic = solve("Find the derivative of x^3");
  assert.equal(symbolic.ok, true);
  assert.equal(symbolic.answer.text, "3x^2");
  assert.equal(symbolic.answer.latex, "3x^2");
  assert.equal(symbolic.verification.verified, true);
  assert.ok(symbolic.explanation.steps.length >= 2);
  assert.ok(symbolic.explanation.steps.some((line) => /CortexJS|differentiat|derivative/i.test(line)));

  const unsupported = solve("Find the inverse Laplace transform of 1/(s^2 + 1)");
  assert.equal(unsupported.answer, undefined);
  assert.equal(unsupported.status, "unsupported");
  assert.ok(unsupported.explanation.limitations.some((line) => /symbolic|Laplace|not fabricated|bounded/i.test(line)));
});

test("UQS-20 independent verification never presents repeated same-engine arithmetic as independent verification", () => {
  const plain = solve("Calculate 12 * 12");
  assert.equal(plain.verification.verified, true);
  assert.match(plain.verification.method, /Separate bounded arithmetic parser/);
  assert.match(plain.verification.details.join(" "), /Independent parser value = 144/);
  assert.equal(plain.plan.operationRecords[0].status, "verified");

  const functionExpression = solve("Evaluate sqrt(2) + sqrt(3)");
  assert.equal(functionExpression.verification.verified, false);
  assert.match(functionExpression.verification.method, /Separate bounded arithmetic parser/);
  assert.ok(functionExpression.verification.unavailableReason.length > 20);
  assert.equal(functionExpression.plan.operationRecords[0].status, "verification-flagged");
  assert.match(functionExpression.plan.resultStatus, /solved/);
  assert.match(functionExpression.explanation.verification, /^Not independently verified/);
  assert.doesNotMatch(functionExpression.explanation.verification, /^Verified/);

  const conversion = solve("Convert 1 mile to km");
  assert.match(conversion.verification.method, /Exact inverse conversion check/);
  assert.equal(conversion.verification.verified, true);

  const equation = solve("Solve 2x + 3 = 11");
  assert.match(equation.verification.method, /Substitut/i);
  assert.equal(equation.verification.verified, true);
});

test("UQS-02/UQS-10 domain restrictions and invalid expressions fail safely without numeric fabrication", () => {
  const zeroDivision = solve("Evaluate 1/0");
  assert.equal(zeroDivision.ok, false);
  assert.equal(zeroDivision.status, "invalid");
  assert.equal(zeroDivision.answer, undefined);

  const syntax = solve("Evaluate (2 + )");
  assert.equal(syntax.ok, false);
  assert.equal(syntax.status, "invalid");
  assert.equal(syntax.answer, undefined);

  const logZero = solve("Evaluate ln(0)");
  assert.equal(logZero.ok, false);
  assert.equal(logZero.status, "invalid");
  assert.equal(logZero.answer, undefined);

  const negativeSqrt = solve("Evaluate sqrt(-1)");
  assert.equal(negativeSqrt.ok, false);
  assert.equal(negativeSqrt.status, "invalid");
  assert.equal(negativeSqrt.answer, undefined);

  const oneValueVariance = solve("Find the sample variance of 2");
  assert.equal(oneValueVariance.ok, false);
  assert.equal(oneValueVariance.status, "needs-clarification");
  assert.ok(oneValueVariance.missingInformation.some((line) => /at least two/i.test(line)));
  assert.equal(oneValueVariance.answer, undefined);

  const twoValueVariance = solve("Calculate the sample variance of 1, 2");
  assert.equal(twoValueVariance.ok, true);
  near(Number(twoValueVariance.answer.numericValue), 0.5, 1e-12);

  const unknownUnit = solve("Convert 5 widgets to km");
  assert.equal(unknownUnit.ok, false);
  assert.equal(unknownUnit.status, "unsupported");
  assert.equal(unknownUnit.answer, undefined);
});

test("UQS-24 resource limits bound question length, expression complexity, nesting, datasets and notation depth", () => {
  assert.equal(UQS_LIMITS.maxQuestionCharacters, 4000);
  assert.equal(UQS_LIMITS.maxOperationsPerPlan, 8);
  assert.equal(UQS_LIMITS.maxDatasetValues, 1000);
  assert.equal(UQS_LIMITS.maxLatexDepth, 16);

  const longQuestion = solve("x".repeat(UQS_LIMITS.maxQuestionCharacters + 1));
  assert.equal(longQuestion.ok, false);
  assert.equal(longQuestion.status, "invalid");
  assert.equal(longQuestion.answer, undefined);

  const longExpression = solve(`Calculate ${"9+".repeat(300)}9`);
  assert.equal(longExpression.ok, false);
  assert.equal(longExpression.status, "invalid");
  assert.equal(longExpression.answer, undefined);

  const deepParentheses = solve(`Evaluate ${"(".repeat(80)}1${")".repeat(80)}`);
  assert.equal(deepParentheses.ok, false);
  assert.equal(deepParentheses.answer, undefined);

  const hugeDataset = solve(`Find the mean of ${new Array(1100).fill("1").join(", ")}`);
  assert.equal(hugeDataset.ok, false);
  assert.equal(hugeDataset.status, "invalid");
  assert.equal(hugeDataset.answer, undefined);

  const deepLatex = solve(String.raw`\frac{1}{` + "{".repeat(20) + "1" + "}".repeat(20) + "}");
  assert.equal(deepLatex.ok, false);
  assert.equal(deepLatex.status, "unsupported");
  assert.equal(deepLatex.intent.intentId, "uqs.intent.notation-unsupported");
  assert.equal(deepLatex.answer, undefined);

  const nullByte = solve("Calculate 2 + 2\u0000");
  assert.equal(nullByte.ok, false);
  assert.equal(nullByte.status, "unsupported");
  assert.equal(nullByte.unsupported.code, "unsafe-input");
});

test("UQS-24 malicious and non-executable input is rejected before any engine classification or execution", () => {
  const malicious = [
    "eval('1+1')",
    "new Function('return 1')()",
    "__proto__['x']=1",
    "process.exit()",
    "document.cookie",
    "window.location",
    "require('fs')",
    "${7*7}",
    String.raw`\input{secret}`,
    "<script>alert(1)</script>",
    "javascript:alert(1)",
    "while(true){}",
  ];
  for (const question of malicious) {
    const result = solve(question);
    assert.equal(result.ok, false, question);
    assert.equal(result.status, "unsupported", question);
    assert.equal(result.unsupported.code, "unsafe-input", question);
    assert.equal(result.intent.intentId, "uqs.intent.input-safety-boundary", question);
    assert.equal(result.answer, undefined, question);
  }
});

test("Priority D preservation baseline: 47 keypad identities and 67 formulas / 128 reference vectors remain intact", () => {
  const allKeys = [...CALCULATOR_KEYPAD, ...CALCULATOR_CONTROL_KEYS];
  assert.equal(allKeys.length, 47);
  assert.equal(new Set(allKeys.map((key) => key.id)).size, 47);
  assert.ok(CALCULATOR_KEYPAD.some((key) => key.id === "sin" && key.shift?.label === "sin⁻¹"));
  assert.ok(CALCULATOR_KEYPAD.some((key) => key.id === "calc" && key.shift?.operation.kind === "open-workbench"));
  assert.equal(FORMULAS.length, 67);
  assert.equal(FORMULAS.reduce((count, formula) => count + formula.referenceVectors.length, 0), 128);
});
