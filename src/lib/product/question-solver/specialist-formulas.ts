import type { EngineId, FormulaValueMap, SubjectId } from "./contracts.ts";
import type { KnowledgeFormula, KnowledgeFormulaFixture, KnowledgeVariable } from "./formula-knowledge.ts";

type SpecialistSpec = {
  formulaId: string;
  subject: SubjectId;
  topic: string;
  objective: string;
  expression: string;
  alternativeExpressions?: readonly string[];
  requiredVariables: readonly KnowledgeVariable[];
  optionalVariables?: readonly KnowledgeVariable[];
  supportedUnknowns: readonly string[];
  unitDefinitions: readonly string[];
  assumptions: readonly string[];
  validityConditions: readonly string[];
  precisionRequirements: string;
  sources: readonly string[];
  compatibleEngines?: readonly EngineId[];
  verificationMethods: readonly string[];
  exampleFixtures: readonly KnowledgeFormulaFixture[];
  limitations: readonly string[];
  outputUnit: string;
  calculate: (inputs: FormulaValueMap) => number;
};

const SOURCE_DOSSIER = "ICSE-R04A Chat 1 specialist formula dossier (independently verified reference vectors).";

function specialist(spec: SpecialistSpec): KnowledgeFormula {
  return {
    ...spec,
    alternativeExpressions: spec.alternativeExpressions ?? [],
    optionalVariables: spec.optionalVariables ?? [],
    compatibleEngines: spec.compatibleEngines ?? ["knowledge-formula"],
    versionHistory: [{ version: 1, note: "Admitted Round 04B specialist formula integration from the Chat 1 independently validated dossier." }],
  };
}

function numberInput(inputs: FormulaValueMap, key: string): number {
  const value = inputs[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`A finite numeric input is required for ${key}.`);
  return value;
}

function listInput(inputs: FormulaValueMap, key: string, minLength: number): number[] {
  const value = inputs[key];
  if (!Array.isArray(value) || value.length < minLength || value.some((item) => typeof item !== "number" || !Number.isFinite(item))) {
    throw new TypeError(`${key} must contain at least ${minLength} finite numeric values.`);
  }
  return value as number[];
}

function logGamma(value: number): number {
  const coefficients = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (value < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * value)) - logGamma(1 - value);
  const x = value - 1;
  let sum = coefficients[0];
  for (let index = 1; index < coefficients.length; index += 1) sum += coefficients[index] / (x + index);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}

export const SPECIALIST_FORMULAS: readonly KnowledgeFormula[] = [
  specialist({
    formulaId: "actuarial.effective-annual-rate",
    subject: "actuarial",
    topic: "Effective annual interest rate",
    objective: "Convert a nominal annual rate compounded m times per year to an effective annual rate.",
    expression: "i = (1 + i^(m)/m)^m - 1",
    alternativeExpressions: ["i_eff = (1 + nominalRatePercent / (100 * m))^m - 1"],
    requiredVariables: [
      { key: "nominalRatePercent", label: "Nominal annual rate", unit: "% per year", description: "Nominal annual rate i^(m) expressed as a percent." },
      { key: "compoundsPerYear", label: "Compounding frequency", unit: "count/year", min: 1, integer: true, description: "Positive integer m conversions per year." },
    ],
    supportedUnknowns: ["effective annual rate (decimal)"],
    unitDefinitions: ["nominalRatePercent: percent per year", "compoundsPerYear: count per year", "output: effective annual rate as a decimal"],
    assumptions: ["Interest is convertible m times per year with no fees or taxes.", "The quoted nominal rate is a nominal annual rate, not an effective rate."],
    validityConditions: ["compoundsPerYear is a positive integer", "nominalRatePercent > -100 × compoundsPerYear so 1 + i^(m)/m > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with bounded exponent m.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Equivalent nominal-rate round trip: ((1 + i_eff)^(1/m) - 1) × m reproduces the nominal rate."],
    exampleFixtures: [
      { inputs: { nominalRatePercent: 8, compoundsPerYear: 2 }, expected: 0.0816 },
      { inputs: { nominalRatePercent: 6, compoundsPerYear: 12 }, expected: 0.0616778118644996 },
    ],
    limitations: ["Requires a nominal annual rate and positive integer frequency; continuous compounding is not part of this relation."],
    outputUnit: "decimal",
    calculate(inputs) {
      const nominalRatePercent = numberInput(inputs, "nominalRatePercent");
      const compoundsPerYear = numberInput(inputs, "compoundsPerYear");
      if (!Number.isInteger(compoundsPerYear) || compoundsPerYear < 1) throw new RangeError("compoundsPerYear must be a positive integer.");
      const base = 1 + nominalRatePercent / (100 * compoundsPerYear);
      if (base <= 0) throw new RangeError("The nominal rate and frequency make 1 + i^(m)/m non-positive.");
      return base ** compoundsPerYear - 1;
    },
  }),
  specialist({
    formulaId: "actuarial.annuity-due-pv",
    subject: "actuarial",
    topic: "Annuity-due present value",
    objective: "Compute the present value of n level payments made at the start of each period.",
    expression: "a_due_n = P × (1 - v^n) / d, where v = 1/(1+i) and d = i/(1+i)",
    alternativeExpressions: ["a_due_n = P × (1 + i) × (1 - (1+i)^(-n)) / i", "When i = 0, a_due_n = nP."],
    requiredVariables: [
      { key: "payment", label: "Payment per period", unit: "currency", min: 0, description: "Level payment made at the beginning of each period." },
      { key: "effectiveRatePercent", label: "Effective rate per period", unit: "%", min: -100, exclusiveMin: true, description: "Effective rate per payment period in percent." },
      { key: "periods", label: "Payment count", unit: "count", min: 1, integer: true, description: "Number of payments n." },
    ],
    supportedUnknowns: ["present value"],
    unitDefinitions: ["payment: currency per period", "effectiveRatePercent: percent per period", "periods: count", "output: currency"],
    assumptions: ["Payments are certain and level; first payment is at time 0.", "Rate and payment frequency have the same period."],
    validityConditions: ["payment ≥ 0", "effectiveRatePercent > -100", "periods is an integer ≥ 1"],
    precisionRequirements: "IEEE-754 double arithmetic; the zero-rate limit is handled explicitly.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Independent payment inverse check: recovered payment from the annuity-due present-value relation equals the supplied payment."],
    exampleFixtures: [
      { inputs: { payment: 1000, effectiveRatePercent: 5, periods: 5 }, expected: 4545.95050416236 },
      { inputs: { payment: 500, effectiveRatePercent: 4, periods: 10 }, expected: 4217.66580526461 },
    ],
    limitations: ["Level certain payments only; payments beginning at time 0 with matching rate and payment period. Taxes, fees and uncertain mortality are excluded."],
    outputUnit: "currency",
    calculate(inputs) {
      const payment = numberInput(inputs, "payment");
      const rate = numberInput(inputs, "effectiveRatePercent") / 100;
      const periods = numberInput(inputs, "periods");
      if (!Number.isInteger(periods) || periods < 1) throw new RangeError("periods must be a positive integer.");
      if (rate === 0) return payment * periods;
      const discount = 1 / (1 + rate);
      const d = rate / (1 + rate);
      return payment * (1 - discount ** periods) / d;
    },
  }),
  specialist({
    formulaId: "actuarial.perpetuity-due-pv",
    subject: "actuarial",
    topic: "Perpetuity-due present value",
    objective: "Compute the present value of a level perpetuity paid at the start of each period forever.",
    expression: "PV_due = P / d = P × (1+i) / i",
    alternativeExpressions: ["PV_due = P + P/i"],
    requiredVariables: [
      { key: "payment", label: "Payment per period", unit: "currency", min: 0, description: "Level payment at the beginning of each period." },
      { key: "effectiveRatePercent", label: "Effective rate per period", unit: "%", min: 0, exclusiveMin: true, description: "Positive effective rate per period in percent." },
    ],
    supportedUnknowns: ["present value"],
    unitDefinitions: ["payment: currency per period", "effectiveRatePercent: percent per period", "output: currency"],
    assumptions: ["Payments are certain, level and begin at time 0.", "Interest rate is constant and positive."],
    validityConditions: ["effectiveRatePercent > 0", "payment ≥ 0"],
    precisionRequirements: "IEEE-754 double arithmetic.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Discount-factor inverse check: PV_due × i / (1+i) recovers the supplied payment."],
    exampleFixtures: [
      { inputs: { payment: 240, effectiveRatePercent: 6 }, expected: 4240 },
      { inputs: { payment: 50, effectiveRatePercent: 5 }, expected: 1050 },
    ],
    limitations: ["Perpetual level certain payments beginning at time 0; no growth, fees, taxes or uncertainty."],
    outputUnit: "currency",
    calculate(inputs) {
      const payment = numberInput(inputs, "payment");
      const rate = numberInput(inputs, "effectiveRatePercent") / 100;
      if (rate <= 0) throw new RangeError("The effective rate must be positive for a finite perpetuity present value.");
      return payment * (1 + rate) / rate;
    },
  }),
  specialist({
    formulaId: "actuarial.term-life-net-single-premium",
    subject: "actuarial",
    topic: "Term life net single premium",
    objective: "Compute the net single premium for an n-year term benefit payable at the end of the year of death.",
    expression: "NSP = B × sum_{k=0}^{n-1} v^{k+1} × prod_{j=0}^{k-1}(1-q_{x+j}) × q_{x+k}",
    alternativeExpressions: ["Present value of end-of-year death benefit weighted by annual mortality probabilities."],
    requiredVariables: [
      { key: "benefit", label: "Death benefit", unit: "currency", min: 0, exclusiveMin: true, description: "Benefit payable at end of year of death." },
      { key: "effectiveRatePercent", label: "Valuation rate", unit: "% per year", min: -100, exclusiveMin: true, description: "Effective annual valuation rate." },
      { key: "annualMortalityRates", label: "Annual mortality rates", unit: "probability list", kind: "number-list", description: "q_x, q_{x+1}, ... each in [0,1]." },
    ],
    supportedUnknowns: ["net single premium"],
    unitDefinitions: ["benefit: currency", "effectiveRatePercent: percent per year", "annualMortalityRates: probabilities", "output: currency"],
    assumptions: ["Benefit is payable at the end of the policy year of death.", "Mortality rates are independent conditional annual rates for a single life; benefit is paid only if death occurs in the term."],
    validityConditions: ["benefit > 0", "effectiveRatePercent > -100", "annualMortalityRates non-empty with each q in [0,1]"],
    precisionRequirements: "IEEE-754 double arithmetic; conditional survival is accumulated year by year.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Recursive forward present-value accumulation check matches the closed survival-product sum."],
    exampleFixtures: [
      { inputs: { benefit: 100000, effectiveRatePercent: 5, annualMortalityRates: [0.01, 0.02] }, expected: 2748.29931972789 },
      { inputs: { benefit: 250000, effectiveRatePercent: 4, annualMortalityRates: [0.005, 0.006, 0.007] }, expected: 4120.50034493059 },
    ],
    limitations: ["Single-life, annual, end-of-year term benefit only; no loading, expenses, fractional-year death benefits or lapses."],
    outputUnit: "currency",
    calculate(inputs) {
      const benefit = numberInput(inputs, "benefit");
      const rate = numberInput(inputs, "effectiveRatePercent") / 100;
      const rates = listInput(inputs, "annualMortalityRates", 1);
      if (rates.some((q) => q < 0 || q > 1)) throw new RangeError("Each annual mortality rate must lie in [0,1].");
      const discount = 1 / (1 + rate);
      let survival = 1;
      let total = 0;
      for (let year = 0; year < rates.length; year += 1) {
        total += benefit * discount ** (year + 1) * survival * rates[year];
        survival *= 1 - rates[year];
      }
      return total;
    },
  }),
  specialist({
    formulaId: "actuarial.exponential-limited-expected-value",
    subject: "actuarial",
    topic: "Exponential limited expected value",
    objective: "Compute E[min(X, d)] for an exponential loss with mean theta.",
    expression: "E[min(X,d)] = theta × (1 - exp(-d/theta))",
    alternativeExpressions: ["Limited expected value of an exponential ground-up loss."],
    requiredVariables: [
      { key: "meanLoss", label: "Mean loss", unit: "currency", min: 0, exclusiveMin: true, description: "Exponential mean theta > 0." },
      { key: "limit", label: "Limit", unit: "currency", min: 0, description: "Policy limit d ≥ 0." },
    ],
    supportedUnknowns: ["limited expected value"],
    unitDefinitions: ["meanLoss: currency", "limit: currency", "output: currency"],
    assumptions: ["Ground-up loss follows an exponential distribution with mean theta.", "No deductible or limit other than the stated limit d."],
    validityConditions: ["meanLoss > 0", "limit ≥ 0"],
    precisionRequirements: "IEEE-754 double arithmetic using Math.exp.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Limit inverse check: -theta × ln(1 - result/theta) recovers the supplied limit for result < theta."],
    exampleFixtures: [
      { inputs: { meanLoss: 1000, limit: 500 }, expected: 393.469340287367 },
      { inputs: { meanLoss: 250, limit: 100 }, expected: 82.4199884910902 },
    ],
    limitations: ["Single exponential ground-up loss without deductible; limit must be nonnegative. At limit → ∞ the value approaches theta; the finite exponential form is used."],
    outputUnit: "currency",
    calculate(inputs) {
      const meanLoss = numberInput(inputs, "meanLoss");
      const limit = numberInput(inputs, "limit");
      if (meanLoss <= 0 || limit < 0) throw new RangeError("meanLoss must be positive and limit must be nonnegative.");
      return meanLoss * (1 - Math.exp(-limit / meanLoss));
    },
  }),
  specialist({
    formulaId: "actuarial.buhlmann-credibility-premium",
    subject: "actuarial",
    topic: "Bühlmann credibility premium",
    objective: "Combine observed and prior premiums using the Bühlmann credibility factor Z = n/(n+K).",
    expression: "P_c = Z × X_bar + (1 - Z) × mu, Z = n/(n+K)",
    alternativeExpressions: ["Credibility-weighted premium between observed and prior mean."],
    requiredVariables: [
      { key: "observations", label: "Observation count", unit: "count", min: 0, description: "Number of observations n ≥ 0." },
      { key: "credibilityK", label: "Credibility parameter K", unit: "count", min: 0, exclusiveMin: true, description: "Positive credibility parameter K > 0." },
      { key: "observedPremium", label: "Observed mean premium", unit: "currency", description: "Observed mean X_bar." },
      { key: "priorPremium", label: "Prior mean premium", unit: "currency", description: "Prior mean mu." },
    ],
    supportedUnknowns: ["credibility premium"],
    unitDefinitions: ["observations: count", "credibilityK: count", "observedPremium and priorPremium: currency", "output: currency"],
    assumptions: ["Bühlmann model assumptions: iid observations conditional on risk parameter with linear credibility estimator.", "K is supplied rather than estimated from EPV and between-risk variance."],
    validityConditions: ["observations ≥ 0", "credibilityK > 0"],
    precisionRequirements: "IEEE-754 double arithmetic.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Credibility-weight inverse check: recovered observed mean from the premium and Z matches the supplied observedPremium."],
    exampleFixtures: [
      { inputs: { observations: 4, credibilityK: 6, observedPremium: 120, priorPremium: 100 }, expected: 108 },
      { inputs: { observations: 90, credibilityK: 10, observedPremium: 450, priorPremium: 420 }, expected: 447 },
    ],
    limitations: ["K must be supplied; the formula does not estimate EPV or variance components and supports only the linear Bühlmann premium."],
    outputUnit: "currency",
    calculate(inputs) {
      const observations = numberInput(inputs, "observations");
      const credibilityK = numberInput(inputs, "credibilityK");
      const observedPremium = numberInput(inputs, "observedPremium");
      const priorPremium = numberInput(inputs, "priorPremium");
      if (observations < 0 || credibilityK <= 0) throw new RangeError("observations must be nonnegative and credibilityK must be positive.");
      const z = observations / (observations + credibilityK);
      return z * observedPremium + (1 - z) * priorPremium;
    },
  }),
  specialist({
    formulaId: "stats.binomial-pmf",
    subject: "statistics",
    topic: "Binomial probability mass",
    objective: "Compute P(X = k) for X ~ Binomial(n, p).",
    expression: "P(X=k) = C(n,k) × p^k × (1-p)^(n-k)",
    alternativeExpressions: ["Probability of exactly k successes in n independent Bernoulli trials."],
    requiredVariables: [
      { key: "trials", label: "Trials", unit: "count", min: 0, max: 10000, integer: true, description: "Nonnegative integer n." },
      { key: "successes", label: "Successes", unit: "count", min: 0, max: 10000, integer: true, description: "Integer k with 0 ≤ k ≤ n." },
      { key: "successProbability", label: "Success probability", unit: "probability", min: 0, max: 1, description: "p in [0,1]." },
    ],
    supportedUnknowns: ["probability mass at k"],
    unitDefinitions: ["trials and successes: counts", "successProbability: probability", "output: probability"],
    assumptions: ["Trials are independent with identical success probability p.", "Exactly k successes are counted."],
    validityConditions: ["trials is a nonnegative integer", "0 ≤ successes ≤ trials", "0 ≤ successProbability ≤ 1"],
    precisionRequirements: "IEEE-754 double arithmetic in log space for stability; boundary p = 0 or 1 handled exactly.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Independent factorial/combination direct check at boundary cases and log-gamma probability recomputation."],
    exampleFixtures: [
      { inputs: { trials: 10, successes: 3, successProbability: 0.2 }, expected: 0.201326592 },
      { inputs: { trials: 5, successes: 2, successProbability: 0.5 }, expected: 0.3125 },
    ],
    limitations: ["Independent identically distributed Bernoulli trials only; p must be in [0,1] and k between 0 and n."],
    outputUnit: "probability",
    calculate(inputs) {
      const trials = numberInput(inputs, "trials");
      const successes = numberInput(inputs, "successes");
      const p = numberInput(inputs, "successProbability");
      if (!Number.isInteger(trials) || !Number.isInteger(successes) || successes > trials) throw new RangeError("trials and successes must be integers with 0 ≤ successes ≤ trials.");
      if (p < 0 || p > 1) throw new RangeError("successProbability must lie in [0,1].");
      if (p === 0) return successes === 0 ? 1 : 0;
      if (p === 1) return successes === trials ? 1 : 0;
      if (successes === 0 || successes === trials) return p === 0 ? 1 : Math.exp(logGamma(trials + 1) - logGamma(successes + 1) - logGamma(trials - successes + 1) + successes * Math.log(p) + (trials - successes) * Math.log(1 - p));
      return Math.exp(logGamma(trials + 1) - logGamma(successes + 1) - logGamma(trials - successes + 1) + successes * Math.log(p) + (trials - successes) * Math.log(1 - p));
    },
  }),
  specialist({
    formulaId: "stats.normal-confidence-margin",
    subject: "statistics",
    topic: "Normal confidence interval margin",
    objective: "Compute the margin of error z* × sigma / sqrt(n) for a normal-theory mean interval with known standard deviation.",
    expression: "E = z × sigma / sqrt(n)",
    alternativeExpressions: ["Half-width of a normal-theory mean confidence interval when z and sigma are supplied."],
    requiredVariables: [
      { key: "criticalValue", label: "Critical value z", unit: "dimensionless", min: 0, exclusiveMin: true, description: "z critical value for the desired confidence level." },
      { key: "standardDeviation", label: "Population standard deviation", unit: "same as variable", min: 0, exclusiveMin: true, description: "Population sigma > 0." },
      { key: "sampleSize", label: "Sample size", unit: "count", min: 0, exclusiveMin: true, integer: true, description: "n > 0." },
    ],
    supportedUnknowns: ["margin of error"],
    unitDefinitions: ["criticalValue: dimensionless", "standardDeviation: same unit as the variable", "sampleSize: count", "output: same unit as the variable"],
    assumptions: ["Sample mean is approximately normally distributed or population is normal with known sigma.", "The z critical value is supplied; no distribution quantile approximation is hidden."],
    validityConditions: ["criticalValue > 0", "standardDeviation > 0", "sampleSize is a positive integer"],
    precisionRequirements: "IEEE-754 double arithmetic; no automatic rounding.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Margin inverse check: result × sqrt(n) / z recovers sigma."],
    exampleFixtures: [
      { inputs: { criticalValue: 1.96, standardDeviation: 12, sampleSize: 36 }, expected: 3.92 },
      { inputs: { criticalValue: 2.576, standardDeviation: 8, sampleSize: 64 }, expected: 2.576 },
    ],
    limitations: ["Requires supplied z value and known population sigma; does not compute Student-t quantiles."],
    outputUnit: "",
    calculate(inputs) {
      const z = numberInput(inputs, "criticalValue");
      const sigma = numberInput(inputs, "standardDeviation");
      const n = numberInput(inputs, "sampleSize");
      if (z <= 0 || sigma <= 0 || n <= 0 || !Number.isInteger(n)) throw new RangeError("z, sigma and sampleSize must be positive with integer sampleSize.");
      return z * sigma / Math.sqrt(n);
    },
  }),
  specialist({
    formulaId: "finance.net-present-value",
    subject: "finance",
    topic: "Net present value",
    objective: "Discount a series of period-end cash flows at a constant rate and subtract initial outlay.",
    expression: "NPV = -C0 + sum_{t=1}^{n} CF_t / (1+r)^t",
    alternativeExpressions: ["Net present value of end-of-period cash flows at constant discount rate."],
    requiredVariables: [
      { key: "initialOutlay", label: "Initial outlay", unit: "currency", min: 0, description: "Initial cash outflow C0 ≥ 0." },
      { key: "discountRatePercent", label: "Discount rate", unit: "% per period", min: -100, exclusiveMin: true, description: "Constant discount rate r per period." },
      { key: "cashFlows", label: "Cash flows", unit: "currency list", kind: "number-list", description: "CF_1 ... CF_n at period ends." },
    ],
    supportedUnknowns: ["net present value"],
    unitDefinitions: ["initialOutlay and cashFlows: currency", "discountRatePercent: percent per period", "output: currency"],
    assumptions: ["Constant discount rate per period and cash flows at period ends.", "No taxes, inflation adjustments or financing effects unless included in the supplied cash flows."],
    validityConditions: ["initialOutlay ≥ 0", "discountRatePercent > -100", "cashFlows is a non-empty finite list"],
    precisionRequirements: "IEEE-754 double arithmetic; no automatic display rounding of the stored value.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Recursive discount-factor accumulation check reproduces the present value from sequential multiplication."],
    exampleFixtures: [
      { inputs: { initialOutlay: 1000, discountRatePercent: 10, cashFlows: [400, 500, 600] }, expected: 227.648384673178 },
      { inputs: { initialOutlay: 5000, discountRatePercent: 8, cashFlows: [1500, 1500, 1500, 1500] }, expected: -31.8097399335016 },
    ],
    limitations: ["Constant discount rate and period-end cash flows only; no variable rates, mid-period timing or taxes."],
    outputUnit: "currency",
    calculate(inputs) {
      const outlay = numberInput(inputs, "initialOutlay");
      const rate = numberInput(inputs, "discountRatePercent") / 100;
      const flows = listInput(inputs, "cashFlows", 1);
      if (rate <= -1) throw new RangeError("discountRatePercent must be greater than -100.");
      let presentValue = 0;
      for (let index = 0; index < flows.length; index += 1) presentValue += flows[index] / (1 + rate) ** (index + 1);
      return presentValue - outlay;
    },
  }),
  specialist({
    formulaId: "engineering.axial-stress",
    subject: "engineering",
    topic: "Axial normal stress",
    objective: "Compute uniform axial normal stress in a prismatic member.",
    expression: "sigma = F / A",
    alternativeExpressions: ["Normal stress equals axial force divided by cross-sectional area."],
    requiredVariables: [
      { key: "force", label: "Axial force", unit: "N", description: "Axial force F; positive denotes tension." },
      { key: "area", label: "Cross-sectional area", unit: "m²", min: 0, exclusiveMin: true, description: "Cross-sectional area A > 0." },
    ],
    supportedUnknowns: ["axial stress"],
    unitDefinitions: ["force: N", "area: m²", "output: Pa (N/m²)"],
    assumptions: ["Force acts through the centroid; cross-section is uniform and material remains linear elastic if used with strain.", "Positive sign convention denotes tension."],
    validityConditions: ["area > 0", "force any finite real number"],
    precisionRequirements: "IEEE-754 double arithmetic; output in pascal.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Stress-area recomposition: stress × area equals the supplied axial force."],
    exampleFixtures: [
      { inputs: { force: 15000, area: 0.0025 }, expected: 6000000 },
      { inputs: { force: -8000, area: 0.0004 }, expected: -20000000 },
    ],
    limitations: ["Uniform centroidal axial stress only; ignores stress concentrations, buckling and bending."],
    outputUnit: "Pa",
    calculate(inputs) {
      const force = numberInput(inputs, "force");
      const area = numberInput(inputs, "area");
      if (area <= 0) throw new RangeError("Cross-sectional area must be positive.");
      return force / area;
    },
  }),
  specialist({
    formulaId: "electrical.parallel-resistance-two",
    subject: "engineering",
    topic: "Parallel resistance of two resistors",
    objective: "Compute equivalent resistance of two resistors in parallel.",
    expression: "R_eq = R1 × R2 / (R1 + R2)",
    alternativeExpressions: ["1/R_eq = 1/R1 + 1/R2"],
    requiredVariables: [
      { key: "resistance1", label: "First resistance", unit: "ohm", min: 0, exclusiveMin: true, description: "R1 > 0." },
      { key: "resistance2", label: "Second resistance", unit: "ohm", min: 0, exclusiveMin: true, description: "R2 > 0." },
    ],
    supportedUnknowns: ["equivalent resistance"],
    unitDefinitions: ["resistance1 and resistance2: ohms", "output: ohms"],
    assumptions: ["Ideal resistors at constant temperature with exactly two resistors in parallel.", "Equivalent resistance is smaller than the smaller branch resistance."],
    validityConditions: ["resistance1 > 0", "resistance2 > 0"],
    precisionRequirements: "IEEE-754 double arithmetic.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Reciprocal-sum check: 1/result equals 1/R1 + 1/R2."],
    exampleFixtures: [
      { inputs: { resistance1: 100, resistance2: 100 }, expected: 50 },
      { inputs: { resistance1: 6, resistance2: 3 }, expected: 2 },
    ],
    limitations: ["Exactly two ideal positive resistors in parallel; no tolerance, temperature drift or AC reactance."],
    outputUnit: "ohm",
    calculate(inputs) {
      const resistance1 = numberInput(inputs, "resistance1");
      const resistance2 = numberInput(inputs, "resistance2");
      if (resistance1 <= 0 || resistance2 <= 0) throw new RangeError("Resistances must be positive.");
      return resistance1 * resistance2 / (resistance1 + resistance2);
    },
  }),
  specialist({
    formulaId: "electrical.resonant-frequency",
    subject: "engineering",
    topic: "LC resonant frequency",
    objective: "Compute the ideal LC series or parallel resonant frequency.",
    expression: "f_0 = 1 / (2 × pi × sqrt(L × C))",
    alternativeExpressions: ["omega_0 = 1 / sqrt(L × C) = 2 × pi × f_0"],
    requiredVariables: [
      { key: "inductance", label: "Inductance", unit: "H", min: 0, exclusiveMin: true, description: "Inductance L > 0 in henry." },
      { key: "capacitance", label: "Capacitance", unit: "F", min: 0, exclusiveMin: true, description: "Capacitance C > 0 in farad." },
    ],
    supportedUnknowns: ["resonant frequency"],
    unitDefinitions: ["inductance: henry (H)", "capacitance: farad (F)", "output: hertz (Hz)"],
    assumptions: ["Ideal lossless inductor and capacitor with no parasitic resistance or loading.", "Angular frequency omega_0 equals 2 × pi × f_0."],
    validityConditions: ["inductance > 0", "capacitance > 0"],
    precisionRequirements: "IEEE-754 double arithmetic; output in hertz.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Reactance balance check: (2 × pi × f_0)^2 × L × C equals 1."],
    exampleFixtures: [
      { inputs: { inductance: 0.01, capacitance: 0.000001 }, expected: 1591.54943091895 },
      { inputs: { inductance: 0.002, capacitance: 1e-7 }, expected: 11253.9539519638 },
    ],
    limitations: ["Ideal lossless LC circuit only; ignores ESR, parasitic capacitance and loading."],
    outputUnit: "Hz",
    calculate(inputs) {
      const inductance = numberInput(inputs, "inductance");
      const capacitance = numberInput(inputs, "capacitance");
      if (inductance <= 0 || capacitance <= 0) throw new RangeError("Inductance and capacitance must be positive.");
      return 1 / (2 * Math.PI * Math.sqrt(inductance * capacitance));
    },
  }),
  specialist({
    formulaId: "numerical.trapezoidal-rule",
    subject: "mathematics",
    topic: "Composite trapezoidal integration",
    objective: "Approximate a definite integral from equally spaced function values using the composite trapezoidal rule.",
    expression: "I ≈ h × [f_0/2 + f_1 + ... + f_{n-1} + f_n/2]",
    alternativeExpressions: ["Composite trapezoidal rule for equally spaced samples."],
    requiredVariables: [
      { key: "spacing", label: "Sample spacing h", unit: "same as x", min: 0, exclusiveMin: true, description: "Positive spacing h > 0." },
      { key: "functionValues", label: "Function values", unit: "same as f", kind: "number-list", description: "At least two finite function values in increasing x order." },
    ],
    supportedUnknowns: ["integral approximation"],
    unitDefinitions: ["spacing: same unit as x", "functionValues: same unit as f", "output: f unit × x unit"],
    assumptions: ["Sample points are equally spaced and in increasing order.", "Trapezoidal rule is an approximation; error depends on smoothness and h²."],
    validityConditions: ["spacing > 0", "functionValues has at least 2 finite values"],
    precisionRequirements: "IEEE-754 double arithmetic; approximation class reported explicitly.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Independent piecewise-trapezoid accumulation over consecutive intervals reproduces the weighted sum."],
    exampleFixtures: [
      { inputs: { spacing: 0.5, functionValues: [0, 1, 4, 9] }, expected: 4.75 },
      { inputs: { spacing: 0.25, functionValues: [1, 2, 3, 4, 5] }, expected: 3 },
    ],
    limitations: ["Composite trapezoidal approximation from supplied samples only; no adaptive error estimate, extrapolation or nonuniform spacing."],
    outputUnit: "function × spacing",
    calculate(inputs) {
      const spacing = numberInput(inputs, "spacing");
      const values = listInput(inputs, "functionValues", 2);
      if (spacing <= 0) throw new RangeError("spacing must be positive.");
      let weighted = values[0] / 2 + values[values.length - 1] / 2;
      for (let index = 1; index < values.length - 1; index += 1) weighted += values[index];
      return spacing * weighted;
    },
  }),
  specialist({
    formulaId: "numerical.newton-raphson-step",
    subject: "mathematics",
    topic: "Newton-Raphson iteration step",
    objective: "Compute one Newton-Raphson update from x0, f(x0) and f'(x0).",
    expression: "x_1 = x_0 - f(x_0) / f'(x_0)",
    alternativeExpressions: ["One Newton iteration for a differentiable function with nonzero derivative at x0."],
    requiredVariables: [
      { key: "x0", label: "Current estimate x0", unit: "variable unit", description: "Current estimate." },
      { key: "functionValue", label: "Function value f(x0)", unit: "f unit", description: "Function value at x0." },
      { key: "derivativeValue", label: "Derivative value f'(x0)", unit: "f unit / x unit", nonZero: true, description: "Derivative at x0, nonzero." },
    ],
    supportedUnknowns: ["next iterate x1"],
    unitDefinitions: ["x0: x units", "functionValue: f units", "derivativeValue: f units per x unit", "output: x units"],
    assumptions: ["f is differentiable at x0 and f'(x0) is nonzero.", "One iteration only; convergence is not guaranteed and must be checked."],
    validityConditions: ["derivativeValue ≠ 0"],
    precisionRequirements: "IEEE-754 double arithmetic; one step only.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Step inverse check: f'(x0) × (x0 - x1) equals f(x0)."],
    exampleFixtures: [
      { inputs: { x0: 1, functionValue: -1, derivativeValue: 2 }, expected: 1.5 },
      { inputs: { x0: 2, functionValue: 2, derivativeValue: 4 }, expected: 1.5 },
    ],
    limitations: ["Single Newton step from supplied f(x0) and f'(x0); does not differentiate f, iterate to convergence or guarantee convergence."],
    outputUnit: "",
    calculate(inputs) {
      const x0 = numberInput(inputs, "x0");
      const functionValue = numberInput(inputs, "functionValue");
      const derivativeValue = numberInput(inputs, "derivativeValue");
      if (derivativeValue === 0) throw new RangeError("derivativeValue must be nonzero for a Newton step.");
      return x0 - functionValue / derivativeValue;
    },
  }),
  specialist({
    formulaId: "computer-science.amdahl-speedup",
    subject: "computer-science",
    topic: "Amdahl speedup",
    objective: "Compute theoretical program speedup when a fraction p is parallelized across k processors.",
    expression: "S = 1 / ((1 - p) + p / k)",
    alternativeExpressions: ["Amdahl's law fixed-problem-size speedup."],
    requiredVariables: [
      { key: "parallelFraction", label: "Parallelizable fraction", unit: "fraction", min: 0, max: 1, description: "Fraction p of execution time parallelizable." },
      { key: "processors", label: "Processors", unit: "count", min: 1, integer: true, description: "Processor count k ≥ 1." },
    ],
    supportedUnknowns: ["theoretical speedup"],
    unitDefinitions: ["parallelFraction: dimensionless fraction in [0,1]", "processors: count", "output: dimensionless speedup"],
    assumptions: ["Fixed problem size, serial fraction unaffected and ideal parallel overhead ignored.", "Speedup is relative to single-processor execution."],
    validityConditions: ["0 ≤ parallelFraction ≤ 1", "processors is an integer ≥ 1"],
    precisionRequirements: "IEEE-754 double arithmetic.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Amdahl inverse check: 1/result equals (1 - p) + p/k."],
    exampleFixtures: [
      { inputs: { parallelFraction: 0.8, processors: 4 }, expected: 2.5 },
      { inputs: { parallelFraction: 0.95, processors: 20 }, expected: 10.2564102564103 },
    ],
    limitations: ["Idealized fixed-workload bound; ignores communication, synchronization and memory bandwidth limits."],
    outputUnit: "",
    calculate(inputs) {
      const parallelFraction = numberInput(inputs, "parallelFraction");
      const processors = numberInput(inputs, "processors");
      if (parallelFraction < 0 || parallelFraction > 1 || processors < 1 || !Number.isInteger(processors)) throw new RangeError("parallelFraction must lie in [0,1] and processors must be an integer ≥ 1.");
      return 1 / ((1 - parallelFraction) + parallelFraction / processors);
    },
  }),
  specialist({
    formulaId: "computer-science.amat",
    subject: "computer-science",
    topic: "Average memory access time",
    objective: "Compute average memory access time from cache hit rate and hit/miss latencies.",
    expression: "AMAT = hitRate × T_hit + (1 - hitRate) × T_miss",
    alternativeExpressions: ["T_hit + missRate × missPenalty when T_miss is the effective miss time."],
    requiredVariables: [
      { key: "hitRate", label: "Cache hit rate", unit: "fraction", min: 0, max: 1, description: "Cache hit rate in [0,1]." },
      { key: "hitTime", label: "Hit time", unit: "time", min: 0, description: "T_hit ≥ 0 in the supplied time unit." },
      { key: "missTime", label: "Miss time", unit: "time", min: 0, description: "T_miss ≥ 0 in the same time unit." },
    ],
    supportedUnknowns: ["average memory access time"],
    unitDefinitions: ["hitRate: dimensionless fraction in [0,1]", "hitTime and missTime: same time unit", "output: same time unit as latencies"],
    assumptions: ["Single-level cache model with supplied effective miss time.", "No overlap or out-of-order effects unless encoded in inputs."],
    validityConditions: ["0 ≤ hitRate ≤ 1", "hitTime ≥ 0", "missTime ≥ 0"],
    precisionRequirements: "IEEE-754 double arithmetic; output uses the supplied time unit.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Miss-time inverse check: (result - hitTime) / (1 - hitRate) + hitTime recovers missTime when hitRate < 1."],
    exampleFixtures: [
      { inputs: { hitRate: 0.9, hitTime: 1, missTime: 100 }, expected: 10.9 },
      { inputs: { hitRate: 0.75, hitTime: 2, missTime: 20 }, expected: 6.5 },
    ],
    limitations: ["Single-level cache with supplied effective miss time; multi-level caches must be reduced explicitly to effective inputs."],
    outputUnit: "",
    calculate(inputs) {
      const hitRate = numberInput(inputs, "hitRate");
      const hitTime = numberInput(inputs, "hitTime");
      const missTime = numberInput(inputs, "missTime");
      if (hitRate < 0 || hitRate > 1 || hitTime < 0 || missTime < 0) throw new RangeError("hitRate must lie in [0,1] and latencies must be nonnegative.");
      return hitRate * hitTime + (1 - hitRate) * missTime;
    },
  }),
  specialist({
    formulaId: "computer-science.binary-search-worst-comparisons",
    subject: "computer-science",
    topic: "Binary search worst-case comparisons",
    objective: "Compute the worst-case number of key comparisons for binary search in a sorted array of n elements.",
    expression: "C_worst(n) = floor(log2(n)) + 1",
    alternativeExpressions: ["Worst-case comparison count under standard binary-search halving."],
    requiredVariables: [
      { key: "elements", label: "Array elements", unit: "count", min: 1, max: 1000000000000, integer: true, description: "Integer array size n ≥ 1." },
    ],
    supportedUnknowns: ["worst-case comparison count"],
    unitDefinitions: ["elements: count", "output: comparisons (integer)"],
    assumptions: ["Sorted array with uniform binary-search splitting and one key comparison per probed element.", "Counts comparisons on the worst successful search path under the standard halving convention."],
    validityConditions: ["elements is an integer ≥ 1"],
    precisionRequirements: "IEEE-754 double arithmetic via Math.floor(Math.log2(n)) + 1 for n up to 10^12.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Power-of-two bracket check: 2^(C-1) ≤ n < 2^C."],
    exampleFixtures: [
      { inputs: { elements: 1000 }, expected: 10 },
      { inputs: { elements: 1024 }, expected: 11 },
    ],
    limitations: ["Standard binary search on a sorted array only; does not model interpolation search or unsuccessful-search variant."],
    outputUnit: "comparisons",
    calculate(inputs) {
      const elements = numberInput(inputs, "elements");
      if (!Number.isInteger(elements) || elements < 1) throw new RangeError("elements must be an integer ≥ 1.");
      return Math.floor(Math.log2(elements)) + 1;
    },
  }),
  specialist({
    formulaId: "computer-science.shannon-entropy-bits",
    subject: "computer-science",
    topic: "Shannon entropy",
    objective: "Compute Shannon entropy of a discrete probability distribution in bits.",
    expression: "H = -sum_i p_i × log2(p_i)",
    alternativeExpressions: ["Entropy in bits for a finite probability distribution summing to 1."],
    requiredVariables: [
      { key: "probabilities", label: "Probabilities", unit: "probability list", kind: "number-list", description: "Positive probabilities summing to 1." },
    ],
    supportedUnknowns: ["Shannon entropy in bits"],
    unitDefinitions: ["probabilities: dimensionless probabilities summing to 1", "output: bits"],
    assumptions: ["Discrete finite probability distribution with probabilities summing to 1 within numeric tolerance.", "Log base 2 gives bits; zero-probability outcomes are omitted."],
    validityConditions: ["all probabilities > 0", "sum(probabilities) equals 1 within 1e-9"],
    precisionRequirements: "IEEE-754 double arithmetic using log base 2; sum validation tolerance 1e-9.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Uniform-distribution and normalization checks: probabilities sum to 1 and uniform distribution of m outcomes yields log2(m) bits."],
    exampleFixtures: [
      { inputs: { probabilities: [0.5, 0.25, 0.25] }, expected: 1.5 },
      { inputs: { probabilities: [0.5, 0.5] }, expected: 1 },
    ],
    limitations: ["Finite discrete distributions only; zero probabilities must be omitted and the supplied list must sum to 1 within tolerance."],
    outputUnit: "bits",
    calculate(inputs) {
      const probabilities = listInput(inputs, "probabilities", 1);
      if (probabilities.some((p) => p <= 0 || p > 1)) throw new RangeError("All probabilities must lie in (0,1].");
      const sum = probabilities.reduce((total, p) => total + p, 0);
      if (Math.abs(sum - 1) > 1e-9) throw new RangeError("Probabilities must sum to 1 within 1e-9.");
      return -probabilities.reduce((total, p) => total + p * Math.log2(p), 0);
    },
  }),
  // Remaining 28 independently validated Round 04A dossier formulas integrated under Round 04 authorization.
  specialist({
    formulaId: "actuarial.nominal-rate",
    subject: "actuarial",
    topic: "nominal annual interest rate",
    objective: "Convert an effective annual rate to an equivalent nominal annual rate convertible m times per year.",
    expression: "i^(m) = m[(1 + i)^(1/m) - 1]",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per year", min: -100, exclusiveMin: true, description: "effective annual rate i expressed as a percent" },
      { key: "compoundsPerYear", label: "Compounds Per Year", unit: "count/year", min: 1, integer: true, description: "positive integer m" },
    ],
    supportedUnknowns: ["nominal annual interest rate"],
    unitDefinitions: ["effectiveRatePercent: percent per year", "compoundsPerYear: count/year", "output: decimal"],
    assumptions: ["Equivalent accumulation over one year: (1 + i^(m)/m)^m = 1 + i.","No fees, taxes or day-count complications."],
    validityConditions: ["effectiveRatePercent > -100","compoundsPerYear is a positive integer"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Substitution back into (1+i^(m)/m)^m reproduces 1+i; high-precision Decimal evaluation."],
    exampleFixtures: [
      { inputs: {"effectiveRatePercent":5,"compoundsPerYear":2}, expected: 0.0493901531919197 },
      { inputs: {"effectiveRatePercent":10,"compoundsPerYear":4}, expected: 0.0964547563377805 },
    ],
    limitations: ["Bounded nominal annual interest rate model: Equivalent accumulation over one year: (1 + i^(m)/m)^m = 1 + i."],
    outputUnit: "decimal",
    calculate(inputs) {
      const effectiveRatePercent = numberInput(inputs, "effectiveRatePercent"); const m = numberInput(inputs, "compoundsPerYear"); if (!Number.isInteger(m) || m < 1) throw new RangeError("compoundsPerYear must be a positive integer."); const base = 1 + effectiveRatePercent / 100; if (base <= 0) throw new RangeError("effectiveRatePercent must be greater than -100."); return m * (base ** (1 / m) - 1);
    },
  }),
  specialist({
    formulaId: "actuarial.discount-factor",
    subject: "actuarial",
    topic: "discount factor",
    objective: "Compute the present value of 1 due one year hence at effective annual rate i.",
    expression: "v = 1/(1+i)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per year", min: -100, exclusiveMin: true, description: "effective annual rate i as a percent" },
    ],
    supportedUnknowns: ["discount factor"],
    unitDefinitions: ["effectiveRatePercent: percent per year", "output: decimal"],
    assumptions: ["Single unit cash flow one year in arrears.","No default, taxes or inflation adjustment."],
    validityConditions: ["effectiveRatePercent > -100"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Direct division and recomposition (1+i)v = 1."],
    exampleFixtures: [
      { inputs: {"effectiveRatePercent":5}, expected: 0.952380952380952 },
      { inputs: {"effectiveRatePercent":8}, expected: 0.925925925925926 },
    ],
    limitations: ["Bounded discount factor model: Single unit cash flow one year in arrears."],
    outputUnit: "decimal",
    calculate(inputs) {
      const rate = numberInput(inputs, "effectiveRatePercent") / 100; if (rate <= -1) throw new RangeError("effectiveRatePercent must be greater than -100."); return 1 / (1 + rate);
    },
  }),
  specialist({
    formulaId: "actuarial.force-of-interest",
    subject: "actuarial",
    topic: "force of interest",
    objective: "Compute the constant force of interest equivalent to an effective annual rate.",
    expression: "delta = ln(1+i)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per year", min: -100, exclusiveMin: true, description: "effective annual rate i as a percent" },
    ],
    supportedUnknowns: ["force of interest"],
    unitDefinitions: ["effectiveRatePercent: percent per year", "output: per year"],
    assumptions: ["Constant force applies over the period; 1+i = exp(delta)."],
    validityConditions: ["effectiveRatePercent > -100"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Inverse exponential check using high-precision Decimal exp/ln."],
    exampleFixtures: [
      { inputs: {"effectiveRatePercent":6}, expected: 0.0582689081239758 },
      { inputs: {"effectiveRatePercent":10}, expected: 0.0953101798043249 },
    ],
    limitations: ["Bounded force of interest model: Constant force applies over the period; 1+i = exp(delta)."],
    outputUnit: "per year",
    calculate(inputs) {
      const rate = numberInput(inputs, "effectiveRatePercent") / 100; if (rate <= -1) throw new RangeError("effectiveRatePercent must be greater than -100."); return Math.log(1 + rate);
    },
  }),
  specialist({
    formulaId: "actuarial.perpetuity-immediate-pv",
    subject: "actuarial",
    topic: "perpetuity-immediate present value",
    objective: "Compute the present value of a level perpetuity paid at the end of each period forever.",
    expression: "PV = P / i",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "payment", label: "Payment", unit: "currency per period", min: 0, description: "level payment made at period end" },
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per period", min: 0, exclusiveMin: true, description: "effective rate per period" },
    ],
    supportedUnknowns: ["perpetuity-immediate present value"],
    unitDefinitions: ["payment: currency per period", "effectiveRatePercent: percent per period", "output: currency"],
    assumptions: ["Payments continue forever and are certain.","Interest rate is constant and positive."],
    validityConditions: ["effectiveRatePercent > 0","payment >= 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Direct limit of ordinary annuity PV as n -> infinity and multiplication check."],
    exampleFixtures: [
      { inputs: {"payment":240,"effectiveRatePercent":6}, expected: 4000 },
      { inputs: {"payment":75,"effectiveRatePercent":2.5}, expected: 3000 },
    ],
    limitations: ["Bounded perpetuity-immediate present value model: Payments continue forever and are certain."],
    outputUnit: "currency",
    calculate(inputs) {
      const payment = numberInput(inputs, "payment"); const rate = numberInput(inputs, "effectiveRatePercent") / 100; if (rate <= 0) throw new RangeError("effectiveRatePercent must be positive."); if (payment < 0) throw new RangeError("payment must be nonnegative."); return payment / rate;
    },
  }),
  specialist({
    formulaId: "actuarial.increasing-annuity-immediate-pv",
    subject: "actuarial",
    topic: "increasing annuity-immediate present value",
    objective: "Compute the present value of payments C, 2C, ..., nC made at the end of each period.",
    expression: "(Ia)_n = C * [a_due_n - n v^n] / i",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "basePayment", label: "Base Payment", unit: "currency", min: 0, description: "first payment C; payment k is kC" },
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per period", min: 0, exclusiveMin: true, description: "effective rate per period" },
      { key: "periods", label: "Periods", unit: "count", min: 1, integer: true, description: "positive integer n" },
    ],
    supportedUnknowns: ["increasing annuity-immediate present value"],
    unitDefinitions: ["basePayment: currency", "effectiveRatePercent: percent per period", "periods: count", "output: currency"],
    assumptions: ["Payments increase linearly by C each period and are certain.","First payment occurs at time 1."],
    validityConditions: ["effectiveRatePercent > 0","periods >= 1","basePayment >= 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Cross-check by direct summation of k*C*v^k for k = 1..n."],
    exampleFixtures: [
      { inputs: {"basePayment":100,"effectiveRatePercent":5,"periods":5}, expected: 1256.63934364013 },
      { inputs: {"basePayment":10,"effectiveRatePercent":4,"periods":3}, expected: 54.7763996358671 },
    ],
    limitations: ["Bounded increasing annuity-immediate present value model: Payments increase linearly by C each period and are certain."],
    outputUnit: "currency",
    calculate(inputs) {
      const basePayment = numberInput(inputs, "basePayment"); const rate = numberInput(inputs, "effectiveRatePercent") / 100; const n = numberInput(inputs, "periods"); if (rate <= 0 || basePayment < 0 || !Number.isInteger(n) || n < 1) throw new RangeError("Requires effectiveRatePercent > 0, basePayment >= 0 and positive integer periods."); let total = 0; for (let k = 1; k <= n; k += 1) total += k * basePayment / (1 + rate) ** k; return total;
    },
  }),
  specialist({
    formulaId: "actuarial.constant-force-survival",
    subject: "actuarial",
    topic: "constant-force survival probability",
    objective: "Compute the probability of survival for t years under a constant force of mortality.",
    expression: "p_t = exp(-mu * t)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "forceOfMortality", label: "Force Of Mortality", unit: "per year", min: 0, exclusiveMin: true, description: "constant hazard mu > 0" },
      { key: "years", label: "Years", unit: "years", min: 0, description: "non-negative horizon t" },
    ],
    supportedUnknowns: ["constant-force survival probability"],
    unitDefinitions: ["forceOfMortality: per year", "years: years", "output: probability"],
    assumptions: ["Force of mortality is constant over the horizon (exponential lifetime)."],
    validityConditions: ["forceOfMortality > 0","years >= 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Check p + (1-p) = 1 and compare with exponential CDF 1-exp(-mu t)."],
    exampleFixtures: [
      { inputs: {"forceOfMortality":0.02,"years":10}, expected: 0.818730753077982 },
      { inputs: {"forceOfMortality":0.005,"years":65}, expected: 0.722527353642072 },
    ],
    limitations: ["Bounded constant-force survival probability model: Force of mortality is constant over the horizon (exponential lifetime)."],
    outputUnit: "probability",
    calculate(inputs) {
      const mu = numberInput(inputs, "forceOfMortality"); const years = numberInput(inputs, "years"); if (mu <= 0 || years < 0) throw new RangeError("forceOfMortality must be positive and years nonnegative."); return Math.exp(-mu * years);
    },
  }),
  specialist({
    formulaId: "actuarial.table-survival-probability",
    subject: "actuarial",
    topic: "survival probability from a life table",
    objective: "Compute the probability that a life aged x survives to age x+t from life-table lives.",
    expression: "t p_x = l_{x+t} / l_x",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "livesAtAgeX", label: "Lives At Age X", unit: "count", min: 0, exclusiveMin: true, description: "life-table radix or lives at age x" },
      { key: "livesAtAgeXPlusT", label: "Lives At Age X Plus T", unit: "count", min: 0, description: "lives at age x+t, same table and radix" },
    ],
    supportedUnknowns: ["survival probability from a life table"],
    unitDefinitions: ["livesAtAgeX: count", "livesAtAgeXPlusT: count", "output: probability"],
    assumptions: ["Both values come from the same life table and same radix; t >= 0.","No selection effects unless the supplied table is select."],
    validityConditions: ["livesAtAgeX > 0","0 <= livesAtAgeXPlusT <= livesAtAgeX"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Exact rational ratio; complementary mortality check 10q40 = 1 - 0.94 = 0.06."],
    exampleFixtures: [
      { inputs: {"livesAtAgeX":100000,"livesAtAgeXPlusT":94000}, expected: 0.94 },
      { inputs: {"livesAtAgeX":96500,"livesAtAgeXPlusT":95535}, expected: 0.99 },
    ],
    limitations: ["Bounded survival probability from a life table model: Both values come from the same life table and same radix; t >= 0."],
    outputUnit: "probability",
    calculate(inputs) {
      const lx = numberInput(inputs, "livesAtAgeX"); const lxt = numberInput(inputs, "livesAtAgeXPlusT"); if (lx <= 0 || lxt < 0 || lxt > lx) throw new RangeError("Life-table counts require l_x > 0 and 0 <= l_{x+t} <= l_x."); return lxt / lx;
    },
  }),
  specialist({
    formulaId: "actuarial.conditional-survival-probability",
    subject: "actuarial",
    topic: "conditional survival probability",
    objective: "Compute t-year survival for a candidate alive at x from survival-function values.",
    expression: "t p_x = S(x+t) / S(x)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "survivalAtAgeX", label: "Survival At Age X", unit: "probability", min: 0, max: 1, exclusiveMin: true, description: "S(x), probability of surviving from birth to x" },
      { key: "survivalAtAgeXPlusT", label: "Survival At Age X Plus T", unit: "probability", min: 0, max: 1, description: "S(x+t), probability of surviving from birth to x+t" },
    ],
    supportedUnknowns: ["conditional survival probability"],
    unitDefinitions: ["survivalAtAgeX: probability", "survivalAtAgeXPlusT: probability", "output: probability"],
    assumptions: ["S is a valid survival function from the same underlying distribution.","S(x) > 0."],
    validityConditions: ["0 < survivalAtAgeX <= 1","0 <= survivalAtAgeXPlusT <= survivalAtAgeX"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Exact ratio and check S(30)*10p30 = S(40)."],
    exampleFixtures: [
      { inputs: {"survivalAtAgeX":0.97,"survivalAtAgeXPlusT":0.94}, expected: 0.969072164948454 },
      { inputs: {"survivalAtAgeX":0.98,"survivalAtAgeXPlusT":0.9}, expected: 0.918367346938776 },
    ],
    limitations: ["Bounded conditional survival probability model: S is a valid survival function from the same underlying distribution."],
    outputUnit: "probability",
    calculate(inputs) {
      const sx = numberInput(inputs, "survivalAtAgeX"); const sxt = numberInput(inputs, "survivalAtAgeXPlusT"); if (sx <= 0 || sx > 1 || sxt < 0 || sxt > sx) throw new RangeError("Survival values require 0 < S(x) <= 1 and 0 <= S(x+t) <= S(x)."); return sxt / sx;
    },
  }),
  specialist({
    formulaId: "actuarial.whole-life-apv-constant-force",
    subject: "actuarial",
    topic: "whole-life insurance APV under constant force",
    objective: "Compute the actuarial present value per unit of a continuous whole-life benefit under constant force of mortality.",
    expression: "A_x = mu / (mu + delta), with delta = ln(1+i)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "forceOfMortality", label: "Force Of Mortality", unit: "per year", min: 0, exclusiveMin: true, description: "constant hazard mu > 0" },
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per year", min: -100, exclusiveMin: true, description: "effective annual interest rate i" },
    ],
    supportedUnknowns: ["whole-life insurance APV under constant force"],
    unitDefinitions: ["forceOfMortality: per year", "effectiveRatePercent: percent per year", "output: dimensionless"],
    assumptions: ["Continuous whole-life benefit payable at the moment of death.","Constant force of mortality and constant force of interest."],
    validityConditions: ["forceOfMortality > 0","effectiveRatePercent > -100","mu + delta > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Closed-form integral of exp(-(mu+delta)t) mu dt from 0 to infinity."],
    exampleFixtures: [
      { inputs: {"forceOfMortality":0.02,"effectiveRatePercent":5}, expected: 0.290739239271758 },
      { inputs: {"forceOfMortality":0.01,"effectiveRatePercent":4}, expected: 0.203166499616907 },
    ],
    limitations: ["Bounded whole-life insurance APV under constant force model: Continuous whole-life benefit payable at the moment of death."],
    outputUnit: "",
    calculate(inputs) {
      const mu = numberInput(inputs, "forceOfMortality"); const rate = numberInput(inputs, "effectiveRatePercent") / 100; if (mu <= 0 || rate <= -1) throw new RangeError("Requires forceOfMortality > 0 and effectiveRatePercent > -100."); const delta = Math.log(1 + rate); if (mu + delta <= 0) throw new RangeError("mu + delta must be positive."); return mu / (mu + delta);
    },
  }),
  specialist({
    formulaId: "actuarial.term-life-apv-constant-force",
    subject: "actuarial",
    topic: "term-life insurance APV under constant force",
    objective: "Compute the APV per unit of a continuous n-year term-life benefit under constant force.",
    expression: "A^1_{x:n} = mu/(mu+delta) * (1 - exp(-(mu+delta)n))",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "forceOfMortality", label: "Force Of Mortality", unit: "per year", min: 0, exclusiveMin: true, description: "constant hazard mu > 0" },
      { key: "effectiveRatePercent", label: "Effective Rate Percent", unit: "percent per year", min: -100, exclusiveMin: true, description: "effective annual interest rate" },
      { key: "termYears", label: "Term Years", unit: "years", min: 0, exclusiveMin: true, description: "term n > 0" },
    ],
    supportedUnknowns: ["term-life insurance APV under constant force"],
    unitDefinitions: ["forceOfMortality: per year", "effectiveRatePercent: percent per year", "termYears: years", "output: dimensionless"],
    assumptions: ["Benefit payable at moment of death only if death occurs within n years.","Constant forces of mortality and interest."],
    validityConditions: ["forceOfMortality > 0","termYears > 0","effectiveRatePercent > -100"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Integrate mu exp(-(mu+delta)t) from 0 to n; check limit n->infinity recovers whole-life APV."],
    exampleFixtures: [
      { inputs: {"forceOfMortality":0.02,"effectiveRatePercent":5,"termYears":10}, expected: 0.144605074172809 },
      { inputs: {"forceOfMortality":0.01,"effectiveRatePercent":4,"termYears":20}, expected: 0.12725170598222 },
    ],
    limitations: ["Bounded term-life insurance APV under constant force model: Benefit payable at moment of death only if death occurs within n years."],
    outputUnit: "",
    calculate(inputs) {
      const mu = numberInput(inputs, "forceOfMortality"); const rate = numberInput(inputs, "effectiveRatePercent") / 100; const n = numberInput(inputs, "termYears"); if (mu <= 0 || rate <= -1 || n <= 0) throw new RangeError("Requires positive mu, termYears and effectiveRatePercent > -100."); const delta = Math.log(1 + rate); if (mu + delta <= 0) throw new RangeError("mu + delta must be positive."); const sum = mu + delta; return mu / sum * (1 - Math.exp(-sum * n));
    },
  }),
  specialist({
    formulaId: "actuarial.level-net-premium",
    subject: "actuarial",
    topic: "level net premium",
    objective: "Determine the level annual net premium from a net single premium and an annuity-due factor.",
    expression: "P = NSP / a_due",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "netSinglePremium", label: "Net Single Premium", unit: "currency", min: 0, description: "APV of future benefits" },
      { key: "annuityDueFactor", label: "Annuity Due Factor", unit: "dimensionless", min: 0, exclusiveMin: true, description: "APV factor per unit of annual premium paid while alive (annuity-due)" },
    ],
    supportedUnknowns: ["level net premium"],
    unitDefinitions: ["netSinglePremium: currency", "annuityDueFactor: dimensionless", "output: currency"],
    assumptions: ["Equivalence principle: APV(premiums) = APV(benefits) at issue.","No expense loading or lapses in this net-premium identity."],
    validityConditions: ["netSinglePremium >= 0","annuityDueFactor > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Equivalence-principle recomposition P*a_due = NSP."],
    exampleFixtures: [
      { inputs: {"netSinglePremium":600,"annuityDueFactor":12}, expected: 50 },
      { inputs: {"netSinglePremium":2748.297520661157,"annuityDueFactor":1.9523809523809523}, expected: 1407.66458375328 },
    ],
    limitations: ["Bounded level net premium model: Equivalence principle: APV(premiums) = APV(benefits) at issue."],
    outputUnit: "currency",
    calculate(inputs) {
      const nsp = numberInput(inputs, "netSinglePremium"); const aDue = numberInput(inputs, "annuityDueFactor"); if (nsp < 0 || aDue <= 0) throw new RangeError("netSinglePremium must be nonnegative and annuityDueFactor positive."); return nsp / aDue;
    },
  }),
  specialist({
    formulaId: "actuarial.gross-premium-loading",
    subject: "actuarial",
    topic: "gross premium with expense loading",
    objective: "Gross up a net premium for expenses charged as a fraction of gross premium.",
    expression: "G = P / (1 - e)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "netPremium", label: "Net Premium", unit: "currency", min: 0, description: "net premium P" },
      { key: "expenseLoadingRatio", label: "Expense Loading Ratio", unit: "dimensionless", min: 0, max: 1, exclusiveMax: true, description: "expense fraction e of gross premium" },
    ],
    supportedUnknowns: ["gross premium with expense loading"],
    unitDefinitions: ["netPremium: currency", "expenseLoadingRatio: dimensionless", "output: currency"],
    assumptions: ["Expenses are a constant fraction e of each gross premium.","Net premium is determined by the equivalence principle separately."],
    validityConditions: ["netPremium >= 0","0 <= expenseLoadingRatio < 1"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Recomposition G(1-e) = P."],
    exampleFixtures: [
      { inputs: {"netPremium":400,"expenseLoadingRatio":0.2}, expected: 500 },
      { inputs: {"netPremium":90,"expenseLoadingRatio":0.1}, expected: 100 },
    ],
    limitations: ["Bounded gross premium with expense loading model: Expenses are a constant fraction e of each gross premium."],
    outputUnit: "currency",
    calculate(inputs) {
      const net = numberInput(inputs, "netPremium"); const e = numberInput(inputs, "expenseLoadingRatio"); if (net < 0 || e < 0 || e >= 1) throw new RangeError("Requires netPremium >= 0 and 0 <= expenseLoadingRatio < 1."); return net / (1 - e);
    },
  }),
  specialist({
    formulaId: "actuarial.prospective-net-premium-reserve",
    subject: "actuarial",
    topic: "prospective net-premium reserve",
    objective: "Compute the prospective net-premium reserve at a duration from future benefit APV and future premium annuity factor.",
    expression: "V_t = APV_t(future benefits) - P * a_due_t(future premiums)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "apvFutureBenefits", label: "Apv Future Benefits", unit: "currency", min: 0, description: "APV at valuation time of remaining benefits" },
      { key: "annualNetPremium", label: "Annual Net Premium", unit: "currency per year", min: 0, description: "level net premium P" },
      { key: "annuityDueFutureFactor", label: "Annuity Due Future Factor", unit: "dimensionless", min: 0, description: "future annuity-due factor for premiums" },
    ],
    supportedUnknowns: ["prospective net-premium reserve"],
    unitDefinitions: ["apvFutureBenefits: currency", "annualNetPremium: currency per year", "annuityDueFutureFactor: dimensionless", "output: currency"],
    assumptions: ["Prospective reserve basis matches the premium basis.","No expenses, lapses or surrender benefits unless included in inputs."],
    validityConditions: ["apvFutureBenefits >= 0","annualNetPremium >= 0","annuityDueFutureFactor >= 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Prospective balance check P*a_due + V = APV_future."],
    exampleFixtures: [
      { inputs: {"apvFutureBenefits":800,"annualNetPremium":50,"annuityDueFutureFactor":12}, expected: 200 },
      { inputs: {"apvFutureBenefits":1200,"annualNetPremium":75,"annuityDueFutureFactor":9.5}, expected: 487.5 },
    ],
    limitations: ["Bounded prospective net-premium reserve model: Prospective reserve basis matches the premium basis."],
    outputUnit: "currency",
    calculate(inputs) {
      const apv = numberInput(inputs, "apvFutureBenefits"); const premium = numberInput(inputs, "annualNetPremium"); const factor = numberInput(inputs, "annuityDueFutureFactor"); if (apv < 0 || premium < 0 || factor < 0) throw new RangeError("Reserve inputs must be nonnegative."); return apv - premium * factor;
    },
  }),
  specialist({
    formulaId: "actuarial.exponential-var",
    subject: "actuarial",
    topic: "exponential Value at Risk",
    objective: "Compute the VaR at probability p for an exponential loss with mean theta.",
    expression: "VaR_p = -theta * ln(1-p)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "meanLoss", label: "Mean Loss", unit: "currency", min: 0, exclusiveMin: true, description: "exponential mean theta > 0" },
      { key: "confidenceLevel", label: "Confidence Level", unit: "probability", min: 0, max: 1, exclusiveMin: true, exclusiveMax: true, description: "p in (0,1)" },
    ],
    supportedUnknowns: ["exponential Value at Risk"],
    unitDefinitions: ["meanLoss: currency", "confidenceLevel: probability", "output: currency"],
    assumptions: ["Loss follows the exponential distribution with survival P(X>x)=exp(-x/theta).","VaR is a quantile, not a coherent risk measure by itself."],
    validityConditions: ["meanLoss > 0","0 < confidenceLevel < 1"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Solve exp(-VaR/theta) = 1-p, then check CDF 1-exp(-VaR/theta)=p."],
    exampleFixtures: [
      { inputs: {"meanLoss":1000,"confidenceLevel":0.95}, expected: 2995.73227355399 },
      { inputs: {"meanLoss":2500,"confidenceLevel":0.99}, expected: 11512.9254649702 },
    ],
    limitations: ["Bounded exponential Value at Risk model: Loss follows the exponential distribution with survival P(X>x)=exp(-x/theta)."],
    outputUnit: "currency",
    calculate(inputs) {
      const theta = numberInput(inputs, "meanLoss"); const p = numberInput(inputs, "confidenceLevel"); if (theta <= 0 || p <= 0 || p >= 1) throw new RangeError("Requires meanLoss > 0 and 0 < confidenceLevel < 1."); return -theta * Math.log(1 - p);
    },
  }),
  specialist({
    formulaId: "actuarial.exponential-tvar",
    subject: "actuarial",
    topic: "exponential Tail Value at Risk",
    objective: "Compute the Tail Value at Risk (expected shortfall) for an exponential loss.",
    expression: "TVaR_p = VaR_p + theta = -theta ln(1-p) + theta",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "meanLoss", label: "Mean Loss", unit: "currency", min: 0, exclusiveMin: true, description: "exponential mean theta > 0" },
      { key: "confidenceLevel", label: "Confidence Level", unit: "probability", min: 0, max: 1, exclusiveMin: true, exclusiveMax: true, description: "p in (0,1)" },
    ],
    supportedUnknowns: ["exponential Tail Value at Risk"],
    unitDefinitions: ["meanLoss: currency", "confidenceLevel: probability", "output: currency"],
    assumptions: ["Loss follows exponential distribution with mean theta.","TVaR is the average of losses above the p-quantile."],
    validityConditions: ["meanLoss > 0","0 < confidenceLevel < 1"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Memoryless property E[X - d | X > d] = theta gives TVaR = VaR + theta."],
    exampleFixtures: [
      { inputs: {"meanLoss":1000,"confidenceLevel":0.95}, expected: 3995.73227355399 },
      { inputs: {"meanLoss":2500,"confidenceLevel":0.99}, expected: 14012.9254649702 },
    ],
    limitations: ["Bounded exponential Tail Value at Risk model: Loss follows exponential distribution with mean theta."],
    outputUnit: "currency",
    calculate(inputs) {
      const theta = numberInput(inputs, "meanLoss"); const p = numberInput(inputs, "confidenceLevel"); if (theta <= 0 || p <= 0 || p >= 1) throw new RangeError("Requires meanLoss > 0 and 0 < confidenceLevel < 1."); return theta * (1 - Math.log(1 - p));
    },
  }),
  specialist({
    formulaId: "actuarial.aggregate-expected-loss",
    subject: "actuarial",
    topic: "aggregate expected loss",
    objective: "Compute expected aggregate loss from expected claim count and expected severity.",
    expression: "E[S] = E[N] * E[X]",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "expectedFrequency", label: "Expected Frequency", unit: "claims per period", min: 0, description: "expected claim count E[N]" },
      { key: "expectedSeverity", label: "Expected Severity", unit: "currency per claim", min: 0, description: "expected severity E[X]" },
    ],
    supportedUnknowns: ["aggregate expected loss"],
    unitDefinitions: ["expectedFrequency: claims per period", "expectedSeverity: currency per claim", "output: currency"],
    assumptions: ["Frequency and severity relation uses the law of total expectation; independence is not strictly required for the mean if severity mean is conditional-mean averaged correctly.","No aggregate limit or deductible unless reflected in severity."],
    validityConditions: ["expectedFrequency >= 0","expectedSeverity >= 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Direct product and dimensional check (claims * currency/claim)."],
    exampleFixtures: [
      { inputs: {"expectedFrequency":12,"expectedSeverity":750}, expected: 9000 },
      { inputs: {"expectedFrequency":3.5,"expectedSeverity":4200}, expected: 14700 },
    ],
    limitations: ["Bounded aggregate expected loss model: Frequency and severity relation uses the law of total expectation; independence is not strictly required for the mean if severity mean is conditional-mean averaged correctly."],
    outputUnit: "currency",
    calculate(inputs) {
      const frequency = numberInput(inputs, "expectedFrequency"); const severity = numberInput(inputs, "expectedSeverity"); if (frequency < 0 || severity < 0) throw new RangeError("Frequency and severity expectations must be nonnegative."); return frequency * severity;
    },
  }),
  specialist({
    formulaId: "stats.poisson-pmf",
    subject: "statistics",
    topic: "Poisson probability mass function",
    objective: "Compute P(X = k) for X ~ Poisson(lambda).",
    expression: "P(X=k) = exp(-lambda) * lambda^k / k!",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "meanRate", label: "Mean Rate", unit: "events per interval", min: 0, exclusiveMin: true, description: "lambda > 0" },
      { key: "events", label: "Events", unit: "count", min: 0, integer: true, description: "non-negative integer k" },
    ],
    supportedUnknowns: ["Poisson probability mass function"],
    unitDefinitions: ["meanRate: events per interval", "events: count", "output: probability"],
    assumptions: ["Events occur independently at a constant average rate over a fixed interval.","The Poisson mean equals lambda."],
    validityConditions: ["meanRate > 0","events >= 0 integer"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["High-precision evaluation and recurrence check P(k)/P(k-1)=lambda/k."],
    exampleFixtures: [
      { inputs: {"meanRate":2.5,"events":3}, expected: 0.213763017249736 },
      { inputs: {"meanRate":1.2,"events":0}, expected: 0.301194211912202 },
    ],
    limitations: ["Bounded Poisson probability mass function model: Events occur independently at a constant average rate over a fixed interval."],
    outputUnit: "probability",
    calculate(inputs) {
      const lambda = numberInput(inputs, "meanRate"); const k = numberInput(inputs, "events"); if (lambda <= 0 || !Number.isInteger(k) || k < 0) throw new RangeError("Requires meanRate > 0 and nonnegative integer events."); if (lambda > 700 && k > 700) return Math.exp(-lambda + k * Math.log(lambda) - logGamma(k + 1)); return Math.exp(-lambda) * lambda ** k / Math.exp(logGamma(k + 1));
    },
  }),
  specialist({
    formulaId: "stats.sample-size-for-mean",
    subject: "statistics",
    topic: "required sample size for a mean interval",
    objective: "Compute the continuous sample size required for a normal-theory margin of error.",
    expression: "n = (z * sigma / E)^2",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "criticalValue", label: "Critical Value", unit: "dimensionless", min: 0, exclusiveMin: true, description: "z critical value" },
      { key: "standardDeviation", label: "Standard Deviation", unit: "same as variable", min: 0, exclusiveMin: true, description: "sigma > 0" },
      { key: "marginOfError", label: "Margin Of Error", unit: "same as variable", min: 0, exclusiveMin: true, description: "E > 0" },
    ],
    supportedUnknowns: ["required sample size for a mean interval"],
    unitDefinitions: ["criticalValue: dimensionless", "standardDeviation: same as variable", "marginOfError: same as variable", "output: count"],
    assumptions: ["Simple random sample with normal-theory interval and known sigma.","Reported n is continuous; the implemented solver should explicitly disclose any ceiling operation."],
    validityConditions: ["criticalValue > 0","standardDeviation > 0","marginOfError > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Square-root reverse check E = z*sigma/sqrt(n)."],
    exampleFixtures: [
      { inputs: {"criticalValue":1.96,"standardDeviation":10,"marginOfError":2}, expected: 96.04 },
      { inputs: {"criticalValue":2.576,"standardDeviation":15,"marginOfError":3}, expected: 165.8944 },
    ],
    limitations: ["Bounded required sample size for a mean interval model: Simple random sample with normal-theory interval and known sigma."],
    outputUnit: "count",
    calculate(inputs) {
      const z = numberInput(inputs, "criticalValue"); const sigma = numberInput(inputs, "standardDeviation"); const margin = numberInput(inputs, "marginOfError"); if (z <= 0 || sigma <= 0 || margin <= 0) throw new RangeError("criticalValue, standardDeviation and marginOfError must be positive."); return (z * sigma / margin) ** 2;
    },
  }),
  specialist({
    formulaId: "stats.pooled-proportion-se",
    subject: "statistics",
    topic: "pooled two-proportion standard error",
    objective: "Compute the pooled standard error for a two-proportion test statistic.",
    expression: "SE_pooled = sqrt(p_pool(1-p_pool)(1/n1 + 1/n2)), p_pool = (x1+x2)/(n1+n2)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "successes1", label: "Successes1", unit: "count", min: 0, integer: true, description: "x1 integer" },
      { key: "sampleSize1", label: "Sample Size1", unit: "count", min: 0, exclusiveMin: true, integer: true, description: "n1 > 0" },
      { key: "successes2", label: "Successes2", unit: "count", min: 0, integer: true, description: "x2 integer" },
      { key: "sampleSize2", label: "Sample Size2", unit: "count", min: 0, exclusiveMin: true, integer: true, description: "n2 > 0" },
    ],
    supportedUnknowns: ["pooled two-proportion standard error"],
    unitDefinitions: ["successes1: count", "sampleSize1: count", "successes2: count", "sampleSize2: count", "output: probability"],
    assumptions: ["Samples are independent.","Pooled proportion is appropriate only under the null hypothesis of equal proportions and when normal approximation conditions are met."],
    validityConditions: ["0 <= successes1 <= sampleSize1","0 <= successes2 <= sampleSize2","sampleSize1 > 0","sampleSize2 > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Direct substitution and squared recomposition SE^2 = p(1-p)(1/n1+1/n2)."],
    exampleFixtures: [
      { inputs: {"successes1":30,"sampleSize1":100,"successes2":40,"sampleSize2":100}, expected: 0.0674536878161602 },
      { inputs: {"successes1":12,"sampleSize1":50,"successes2":18,"sampleSize2":60}, expected: 0.0852802865422442 },
    ],
    limitations: ["Bounded pooled two-proportion standard error model: Samples are independent."],
    outputUnit: "probability",
    calculate(inputs) {
      const x1 = numberInput(inputs, "successes1"); const n1 = numberInput(inputs, "sampleSize1"); const x2 = numberInput(inputs, "successes2"); const n2 = numberInput(inputs, "sampleSize2"); if (!Number.isInteger(x1) || !Number.isInteger(x2) || !Number.isInteger(n1) || !Number.isInteger(n2) || n1 <= 0 || n2 <= 0 || x1 < 0 || x2 < 0 || x1 > n1 || x2 > n2) throw new RangeError("Counts must be integers with 0 <= successes <= sampleSize and positive sample sizes."); const pooled = (x1 + x2) / (n1 + n2); return Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
    },
  }),
  specialist({
    formulaId: "finance.bond-price",
    subject: "finance",
    topic: "fixed-rate bond price",
    objective: "Price an annual-coupon bond at a constant yield to maturity.",
    expression: "P = sum_{t=1}^{n} C/(1+y)^t + F/(1+y)^n, C = F*c",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "faceValue", label: "Face Value", unit: "currency", min: 0, exclusiveMin: true, description: "F > 0" },
      { key: "couponRatePercent", label: "Coupon Rate Percent", unit: "percent per year", min: 0, description: "annual coupon rate c >= 0" },
      { key: "yieldPercent", label: "Yield Percent", unit: "percent per year", min: -100, exclusiveMin: true, description: "annual yield y > -100" },
      { key: "periods", label: "Periods", unit: "years", min: 1, integer: true, description: "integer n >= 1" },
    ],
    supportedUnknowns: ["fixed-rate bond price"],
    unitDefinitions: ["faceValue: currency", "couponRatePercent: percent per year", "yieldPercent: percent per year", "periods: years", "output: currency"],
    assumptions: ["Annual coupon payments; redemption at par at maturity.","No accrued interest, taxes, credit losses or embedded options; yield is constant."],
    validityConditions: ["faceValue > 0","couponRatePercent >= 0","yieldPercent > -100","periods >= 1"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Par identity when c=y; direct discounted cash-flow sum otherwise."],
    exampleFixtures: [
      { inputs: {"faceValue":1000,"couponRatePercent":6,"yieldPercent":6,"periods":3}, expected: 1000 },
      { inputs: {"faceValue":1000,"couponRatePercent":5,"yieldPercent":7,"periods":4}, expected: 932.255774870721 },
    ],
    limitations: ["Bounded fixed-rate bond price model: Annual coupon payments; redemption at par at maturity."],
    outputUnit: "currency",
    calculate(inputs) {
      const face = numberInput(inputs, "faceValue"); const couponPercent = numberInput(inputs, "couponRatePercent"); const yieldPercent = numberInput(inputs, "yieldPercent"); const n = numberInput(inputs, "periods"); if (face <= 0 || couponPercent < 0 || yieldPercent <= -100 || !Number.isInteger(n) || n < 1) throw new RangeError("Requires faceValue > 0, couponRatePercent >= 0, yieldPercent > -100 and integer periods >= 1."); const y = yieldPercent / 100; const coupon = face * couponPercent / 100; let price = 0; for (let t = 1; t <= n; t += 1) price += coupon / (1 + y) ** t; return price + face / (1 + y) ** n;
    },
  }),
  specialist({
    formulaId: "finance.macaulay-duration",
    subject: "finance",
    topic: "Macaulay duration",
    objective: "Compute the present-value-weighted average time to cash flows.",
    expression: "D_Mac = [sum_{t=1}^{n} t * CF_t/(1+y)^t] / [sum_{t=1}^{n} CF_t/(1+y)^t]",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "cashFlows", label: "Cash Flows", unit: "currency list", kind: "number-list", description: "CF_1 ... CF_n period-end cash flows" },
      { key: "yieldPercent", label: "Yield Percent", unit: "percent per period", min: -100, exclusiveMin: true, description: "yield y > -100" },
    ],
    supportedUnknowns: ["Macaulay duration"],
    unitDefinitions: ["cashFlows: currency list", "yieldPercent: percent per period", "output: years"],
    assumptions: ["Fixed cash flows; flat yield curve; annual periods corresponding to each list entry.","Duration is a price-sensitivity approximation, not a precise price change for large yield moves."],
    validityConditions: ["cashFlows non-empty with positive total PV","yieldPercent > -100"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Direct weighted PV sum divided by price; cross-check against finite-difference price sensitivity."],
    exampleFixtures: [
      { inputs: {"cashFlows":[100,100,1100],"yieldPercent":5}, expected: 2.75251853259837 },
      { inputs: {"cashFlows":[50,50,50,1050],"yieldPercent":6}, expected: 3.71772896853021 },
    ],
    limitations: ["Bounded Macaulay duration model: Fixed cash flows; flat yield curve; annual periods corresponding to each list entry."],
    outputUnit: "years",
    calculate(inputs) {
      const flows = listInput(inputs, "cashFlows", 1); const y = numberInput(inputs, "yieldPercent") / 100; if (y <= -1) throw new RangeError("yieldPercent must be greater than -100."); let price = 0; let weighted = 0; for (let index = 0; index < flows.length; index += 1) { const pv = flows[index] / (1 + y) ** (index + 1); price += pv; weighted += (index + 1) * pv; } if (price <= 0) throw new RangeError("Cash flows must have a positive present value."); return weighted / price;
    },
  }),
  specialist({
    formulaId: "finance.modified-duration",
    subject: "finance",
    topic: "modified duration",
    objective: "Convert Macaulay duration to modified duration for yield sensitivity.",
    expression: "D_mod = D_Mac / (1+y)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "macaulayDuration", label: "Macaulay Duration", unit: "periods", min: 0, description: "D_Mac >= 0" },
      { key: "yieldPercent", label: "Yield Percent", unit: "percent per period", min: -100, exclusiveMin: true, description: "y > -100" },
    ],
    supportedUnknowns: ["modified duration"],
    unitDefinitions: ["macaulayDuration: periods", "yieldPercent: percent per period", "output: years"],
    assumptions: ["Annual compounding convention matching the Macaulay duration.","First-order approximation dP/P ~ -D_mod * dy."],
    validityConditions: ["macaulayDuration >= 0","yieldPercent > -100"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Relationship checks with Macaulay duration and finite-difference bond price sensitivity."],
    exampleFixtures: [
      { inputs: {"macaulayDuration":2.75,"yieldPercent":5}, expected: 2.61904761904762 },
      { inputs: {"macaulayDuration":3.6,"yieldPercent":8}, expected: 3.33333333333333 },
    ],
    limitations: ["Bounded modified duration model: Annual compounding convention matching the Macaulay duration."],
    outputUnit: "years",
    calculate(inputs) {
      const mac = numberInput(inputs, "macaulayDuration"); const y = numberInput(inputs, "yieldPercent") / 100; if (mac < 0 || y <= -1) throw new RangeError("Requires macaulayDuration >= 0 and yieldPercent > -100."); return mac / (1 + y);
    },
  }),
  specialist({
    formulaId: "finance.dividend-discount-price",
    subject: "finance",
    topic: "dividend discount model price",
    objective: "Value a share under the constant-growth dividend discount model.",
    expression: "P_0 = D_1 / (r - g)",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "nextDividend", label: "Next Dividend", unit: "currency", min: 0, description: "D1 >= 0" },
      { key: "requiredReturnPercent", label: "Required Return Percent", unit: "percent per period", min: -100, exclusiveMin: true, description: "r > g" },
      { key: "growthRatePercent", label: "Growth Rate Percent", unit: "percent per period", description: "g; constant forever" },
    ],
    supportedUnknowns: ["dividend discount model price"],
    unitDefinitions: ["nextDividend: currency", "requiredReturnPercent: percent per period", "growthRatePercent: percent per period", "output: currency"],
    assumptions: ["Dividends grow at constant g forever; r > g.","Infinite dividend stream; market price equals intrinsic value under model assumptions."],
    validityConditions: ["nextDividend >= 0","requiredReturnPercent > growthRatePercent","requiredReturnPercent > -100"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Reverse check total return = dividend yield + growth = r."],
    exampleFixtures: [
      { inputs: {"nextDividend":2,"requiredReturnPercent":8,"growthRatePercent":3}, expected: 40 },
      { inputs: {"nextDividend":1.5,"requiredReturnPercent":10,"growthRatePercent":4}, expected: 25 },
    ],
    limitations: ["Bounded dividend discount model price model: Dividends grow at constant g forever; r > g."],
    outputUnit: "currency",
    calculate(inputs) {
      const d1 = numberInput(inputs, "nextDividend"); const r = numberInput(inputs, "requiredReturnPercent"); const g = numberInput(inputs, "growthRatePercent"); if (d1 < 0 || r <= -100 || r <= g) throw new RangeError("Requires nextDividend >= 0, requiredReturnPercent > growthRatePercent and > -100."); return d1 / ((r - g) / 100);
    },
  }),
  specialist({
    formulaId: "engineering.axial-strain",
    subject: "engineering",
    topic: "engineering axial strain",
    objective: "Compute engineering normal strain from length change.",
    expression: "epsilon = Delta L / L_0",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "changeInLength", label: "Change In Length", unit: "metre", description: "Delta L" },
      { key: "originalLength", label: "Original Length", unit: "metre", min: 0, exclusiveMin: true, description: "L0 > 0" },
    ],
    supportedUnknowns: ["engineering axial strain"],
    unitDefinitions: ["changeInLength: metre", "originalLength: metre", "output: dimensionless"],
    assumptions: ["Small-strain engineering definition uses original length.","Uniform deformation over the gauge length."],
    validityConditions: ["originalLength > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Inverse check epsilon*L0 = Delta L."],
    exampleFixtures: [
      { inputs: {"changeInLength":0.002,"originalLength":2}, expected: 0.001 },
      { inputs: {"changeInLength":-0.00036,"originalLength":1.5}, expected: -0.00024 },
    ],
    limitations: ["Bounded engineering axial strain model: Small-strain engineering definition uses original length."],
    outputUnit: "",
    calculate(inputs) {
      const change = numberInput(inputs, "changeInLength"); const original = numberInput(inputs, "originalLength"); if (original <= 0) throw new RangeError("originalLength must be positive."); return change / original;
    },
  }),
  specialist({
    formulaId: "engineering.youngs-modulus",
    subject: "engineering",
    topic: "Young's modulus",
    objective: "Compute Young's modulus from uniaxial stress and strain in the linear elastic range.",
    expression: "E = sigma / epsilon",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "stress", label: "Stress", unit: "pascal", min: 0, exclusiveMin: true, description: "sigma > 0 for tension" },
      { key: "strain", label: "Strain", unit: "dimensionless", min: 0, exclusiveMin: true, description: "epsilon > 0" },
    ],
    supportedUnknowns: ["Young's modulus"],
    unitDefinitions: ["stress: pascal", "strain: dimensionless", "output: Pa"],
    assumptions: ["Isotropic linear elastic material under uniaxial stress within proportional limit.","Engineering strain and stress definitions are consistent."],
    validityConditions: ["strain > 0","stress > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Inverse check sigma = E*epsilon."],
    exampleFixtures: [
      { inputs: {"stress":6000000,"strain":0.001}, expected: 6000000000 },
      { inputs: {"stress":240000000,"strain":0.0012}, expected: 200000000000 },
    ],
    limitations: ["Bounded Young's modulus model: Isotropic linear elastic material under uniaxial stress within proportional limit."],
    outputUnit: "Pa",
    calculate(inputs) {
      const stress = numberInput(inputs, "stress"); const strain = numberInput(inputs, "strain"); if (stress <= 0 || strain <= 0) throw new RangeError("stress and strain must be positive for Young's modulus."); return stress / strain;
    },
  }),
  specialist({
    formulaId: "engineering.reynolds-number",
    subject: "engineering",
    topic: "Reynolds number",
    objective: "Compute the dimensionless Reynolds number for internal pipe flow.",
    expression: "Re = rho * v * D / mu",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "density", label: "Density", unit: "kg/m^3", min: 0, exclusiveMin: true, description: "rho > 0" },
      { key: "velocity", label: "Velocity", unit: "m/s", min: 0, description: "mean velocity v >= 0" },
      { key: "diameter", label: "Diameter", unit: "m", min: 0, exclusiveMin: true, description: "D > 0" },
      { key: "dynamicViscosity", label: "Dynamic Viscosity", unit: "Pa*s", min: 0, exclusiveMin: true, description: "mu > 0" },
    ],
    supportedUnknowns: ["Reynolds number"],
    unitDefinitions: ["density: kg/m^3", "velocity: m/s", "diameter: m", "dynamicViscosity: Pa*s", "output: dimensionless"],
    assumptions: ["Newtonian fluid with constant properties; circular pipe internal flow.","Flow-regime thresholds are conventions and must be stated separately; Re itself is dimensionless."],
    validityConditions: ["density > 0","velocity >= 0","diameter > 0","dynamicViscosity > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Dimensional cancellation and inverse check mu*Re = rho*v*D."],
    exampleFixtures: [
      { inputs: {"density":1000,"velocity":2,"diameter":0.05,"dynamicViscosity":0.001}, expected: 100000 },
      { inputs: {"density":1.2,"velocity":15,"diameter":0.3,"dynamicViscosity":0.000018}, expected: 300000 },
    ],
    limitations: ["Bounded Reynolds number model: Newtonian fluid with constant properties; circular pipe internal flow."],
    outputUnit: "",
    calculate(inputs) {
      const density = numberInput(inputs, "density"); const velocity = numberInput(inputs, "velocity"); const diameter = numberInput(inputs, "diameter"); const viscosity = numberInput(inputs, "dynamicViscosity"); if (density <= 0 || velocity < 0 || diameter <= 0 || viscosity <= 0) throw new RangeError("Requires density > 0, velocity >= 0, diameter > 0 and dynamicViscosity > 0."); return density * velocity * diameter / viscosity;
    },
  }),
  specialist({
    formulaId: "electrical.capacitor-energy",
    subject: "engineering",
    topic: "charged capacitor energy",
    objective: "Compute energy stored in an ideal capacitor.",
    expression: "E = (1/2) C V^2",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "capacitance", label: "Capacitance", unit: "farad", min: 0, description: "C >= 0" },
      { key: "voltage", label: "Voltage", unit: "volt", description: "V any real; energy uses V^2" },
    ],
    supportedUnknowns: ["charged capacitor energy"],
    unitDefinitions: ["capacitance: farad", "voltage: volt", "output: J"],
    assumptions: ["Ideal linear capacitor; energy referenced to uncharged state.","All stored energy is recoverable only under ideal lossless assumptions."],
    validityConditions: ["capacitance >= 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Dimensional check farad*volt^2 = joule and inverse V=sqrt(2E/C)."],
    exampleFixtures: [
      { inputs: {"capacitance":0.0001,"voltage":12}, expected: 0.0072 },
      { inputs: {"capacitance":0.00047,"voltage":24}, expected: 0.13536 },
    ],
    limitations: ["Bounded charged capacitor energy model: Ideal linear capacitor; energy referenced to uncharged state."],
    outputUnit: "J",
    calculate(inputs) {
      const c = numberInput(inputs, "capacitance"); const v = numberInput(inputs, "voltage"); if (c < 0) throw new RangeError("capacitance must be nonnegative."); return 0.5 * c * v * v;
    },
  }),
  specialist({
    formulaId: "computer-science.data-transfer-time",
    subject: "computer-science",
    topic: "data transfer time",
    objective: "Compute ideal transfer time for a data size at a constant bandwidth.",
    expression: "t = bytes / bandwidth",
    alternativeExpressions: [],
    requiredVariables: [
      { key: "dataSizeBytes", label: "Data Size Bytes", unit: "bytes", min: 0, description: ">= 0" },
      { key: "bandwidthBytesPerSecond", label: "Bandwidth Bytes Per Second", unit: "bytes per second", min: 0, exclusiveMin: true, description: "> 0" },
    ],
    supportedUnknowns: ["data transfer time"],
    unitDefinitions: ["dataSizeBytes: bytes", "bandwidthBytesPerSecond: bytes per second", "output: seconds"],
    assumptions: ["Constant effective bandwidth; no protocol overhead, latency or contention.","Unit conversions between bits/bytes must be explicit."],
    validityConditions: ["dataSizeBytes >= 0","bandwidthBytesPerSecond > 0"],
    precisionRequirements: "IEEE-754 double arithmetic with explicit input-domain checks; independent verification recomputes the result from an alternate formulation.",
    sources: [SOURCE_DOSSIER],
    verificationMethods: ["Dimensional check bandwidth*time = bytes."],
    exampleFixtures: [
      { inputs: {"dataSizeBytes":250000000,"bandwidthBytesPerSecond":1250000000}, expected: 0.2 },
      { inputs: {"dataSizeBytes":1250000,"bandwidthBytesPerSecond":125000000}, expected: 0.01 },
    ],
    limitations: ["Bounded data transfer time model: Constant effective bandwidth; no protocol overhead, latency or contention."],
    outputUnit: "seconds",
    calculate(inputs) {
      const bytes = numberInput(inputs, "dataSizeBytes"); const bandwidth = numberInput(inputs, "bandwidthBytesPerSecond"); if (bytes < 0 || bandwidth <= 0) throw new RangeError("Requires dataSizeBytes >= 0 and bandwidthBytesPerSecond > 0."); return bytes / bandwidth;
    },
  }),
];

const SPECIALIST_BY_ID = new Map(SPECIALIST_FORMULAS.map((record) => [record.formulaId, record]));

export function getSpecialistKnowledgeFormula(formulaId: string): KnowledgeFormula | null {
  return SPECIALIST_BY_ID.get(formulaId) ?? null;
}

export function specialistRegistrySummary() {
  return {
    totalRecords: SPECIALIST_FORMULAS.length,
    formulaIds: SPECIALIST_FORMULAS.map((record) => record.formulaId),
    totalFixtures: SPECIALIST_FORMULAS.reduce((count, record) => count + record.exampleFixtures.length, 0),
  };
}
