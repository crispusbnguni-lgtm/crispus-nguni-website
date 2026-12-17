export type ProfessionalInterpretation = {
  expression: string;
  method: string;
  assumptions: string[];
  unit?: string;
} | { clarification: string };

// Explicit quantities only. These formulas assume the units stated below.
// Expressions are passed to the existing bounded scientific engine.
export function interpretProfessionalQuestion(text: string): ProfessionalInterpretation | null {
  const number = "(-?(?:\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+))";
  const read = (pattern: string): number | null => {
    const match = new RegExp(pattern + "\\s*(?:[:=]|\\b(?:of|is)\\b)?\\s*[$£€]?\\s*" + number, "i").exec(text);
    if (!match) return null;
    const value = Number(match[1].replace(/,/g, ""));
    return Number.isFinite(value) ? value : null;
  };
  const readUnit = (unit: string, label: string): number | null => {
    const match = new RegExp(number + "\\s*" + unit + "\\s+(?:" + label + ")", "i").exec(text);
    return match ? Number(match[1].replace(/,/g, "")) : null;
  };
  const result = (expression: string, method: string, assumption: string, unit?: string): ProfessionalInterpretation =>
    ({ expression, method, assumptions: [assumption], ...(unit ? { unit } : {}) });
  const missing = (message: string): ProfessionalInterpretation => ({ clarification: message });

  if (/\bMakeham.?s formula\b/i.test(text) && /\bbond\b/i.test(text))
    return missing("Specify the bond cash-flow schedule and the meaning of K to price it without assuming a maturity.");
  if (/\bforward rate\b/i.test(text) && /\bspot rate\b/i.test(text)) {
    const first = read("s[₁1]"), second = read("s[₂2]");
    if (first === null || second === null || first <= -100 || second <= -100) return null;
    return result(`100*((1+${second}/100)^2/(1+${first}/100)-1)`, "One-year forward rate = (1+s₂)²/(1+s₁) − 1.",
      "The spot rates are annual effective rates for one and two years.", "%");
  }
  if (/\b(?:equivalent uniform annual cost|EUAC)\b/i.test(text)) {
    const cost = /[$£€]\s*([\d,]+(?:\.\d+)?)/.exec(text);
    const factor = /\bA\s*\/\s*P\b[^=]*=\s*(\d+(?:\.\d+)?)/i.exec(text);
    if (!cost || !factor) return null;
    return result(`${Number(cost[1].replace(/,/g, ""))}*${factor[1]}`, "Equivalent annual cost = present cost × capital recovery factor.",
      "The supplied A/P factor applies to the cost; no salvage value or additional operating costs are included.", "per year");
  }
  if (/\barea moment of inertia\b/i.test(text) && /\brectangular\b/i.test(text) && /\bcentroidal\b/i.test(text)) {
    const width = read("(?:width(?: of)?|\\bb)"), height = read("(?:height(?: of)?|\\bh)");
    if (width === null || height === null || width <= 0 || height <= 0 || !/\bmm\b/i.test(text)) return null;
    return result(`${width}*${height}^3/12`, "Centroidal rectangular area moment Iₓ = bh³/12.",
      "Width and height are in millimetres; the axis is parallel to the width.", "mm⁴");
  }
  if (/\brotational kinetic energy\b/i.test(text) && /\bsolid disk\b/i.test(text)) {
    const mass = read("\\bm"), radius = read("\\br"), omega = read("(?:ω|angular speed)");
    if (mass === null || radius === null || omega === null || mass < 0 || radius < 0 ||
        !/\bkg\b/i.test(text) || !/rad\s*\/\s*s/i.test(text)) return null;
    return result(`(${mass}*${radius}^2*${omega}^2)/4`, "Rotational energy = ½Iω², with I = ½mr² for a solid disk.",
      "Rotation is about the disk's central symmetry axis; inputs use kg, m and rad/s.", "J");
  }
  if (/\b(?:Akaike information criterion|AIC)\b/i.test(text)) {
    const before = /(\d+)\s+parameters?\b/i.exec(text);
    const k = before ? Number(before[1]) : read("parameters");
    const logLikelihood = read("ln\\s*L") ?? read("log.likelihood");
    if (k === null || logLikelihood === null || !Number.isInteger(k) || k < 0)
      return null;
    return result(`2*${k}-2*(${logLikelihood})`, "AIC = 2k − 2 ln L.",
      "L is the maximized likelihood and k is the number of fitted parameters.");
  }
  if (/\bmodified duration\b/i.test(text) && /\bMacaulay\b/i.test(text)) {
    const duration = read("Macaulay duration(?: of)?"), rate = read("\\bi");
    if (duration === null || rate === null || duration < 0 || rate <= -100) return null;
    return result(`${duration}/(1+${rate}/100)`, "Modified duration = Macaulay duration / (1+i).",
      "The yield is effective per period and duration uses matching periods.", "years");
  }
  if (/\b(?:percentage overshoot|percent overshoot)\b/i.test(text)) {
    const zeta = read("(?:ζ|damping ratio)");
    if (zeta === null || zeta < 0 || zeta >= 1) return null;
    return result(`100*exp(-${zeta}*pi/sqrt(1-${zeta}^2))`, "Percent overshoot = 100 exp(−ζπ/√(1−ζ²)).",
      "The standard underdamped second-order step response is assumed.", "%");
  }

  if (/\bperpetuity\b/i.test(text) && /\b(?:increases? by|growing|growth)\b/i.test(text)) {
    const payment = read("first payment(?: of)?");
    const growth = read("(?:increases? by|growth(?: rate)?)");
    const rate = read("\\bi");
    if (payment === null || growth === null || rate === null || payment < 0 || rate <= growth || growth <= -100)
      return missing("Supply the first period-end payment, growth rate and interest rate as percentages, with interest above growth.");
    return result(`${payment}/((${rate}-${growth})/100)`, "Growing perpetuity: PV = P₁/(i−g).",
      "Payments occur at period end; rates are effective per payment period and i > g.");
  }
  if (/\bcoinsurance\b/i.test(text) && /\b(?:payment|pay|insurer)\b/i.test(text)) {
    const alpha = read("(?:α|coinsurance(?: rate)?)");
    const loss = read("(?:loss|X)");
    if (!/\bno deductible\b/i.test(text) || alpha === null || loss === null || loss < 0 || alpha < 0 || alpha > 100)
      return missing("Specify the loss, coinsurance fraction and deductible terms.");
    const fraction = alpha > 1 ? alpha / 100 : alpha;
    return result(`${fraction}*${loss}`, "Insurer payment = coinsurance fraction × loss.",
      "No deductible or other policy limit applies; the fraction is the insurer's share.");
  }
  if (/\b(?:tail value.at.risk|TVaR)\b/i.test(text) && /\bexponential\b/i.test(text)) {
    const mean = read("mean"), varValue = read("(?:VaR(?:_\\{[^}]+\\}|_\\([^)]*\\))?|value.at.risk)");
    if (mean === null || varValue === null) return null;
    if (mean <= 0 || varValue < 0) return missing("Supply a positive exponential mean and nonnegative value-at-risk threshold.");
    return result(`${varValue}+${mean}`, "Exponential tail expectation = VaR + mean.",
      "The loss is exponential and TVaR is the conditional mean above the quantile.");
  }
  if (/\b(?:value.at.risk|VaR)\b/i.test(text) && /\bexponential\b/i.test(text)) {
    const lambda = read("(?:λ|lambda)"), mean = read("mean");
    const confidence = /([\d.]+)\s*%/.exec(text);
    if (!confidence) return null;
    const p = confidence ? Number(confidence[1]) / 100 : NaN;
    const rate = lambda ?? (mean && mean > 0 ? 1 / mean : null);
    if (rate === null || rate <= 0 || !(p > 0 && p < 1)) return missing("Supply a positive exponential rate and a confidence percentage between 0 and 100.");
    return result(`-ln(1-${p})/${rate}`, "Exponential quantile = −ln(1−p)/λ.",
      "Value-at-risk is the loss distribution's stated quantile.");
  }
  if (/\bput.call parity\b/i.test(text) && /\b(?:put price|price of (?:a |the )?(?:european )?put)\b/i.test(text)) {
    const c = read("(?:Call(?: C)?|C)"), s = read("(?:Stock(?: S[₀0]?)?|S[₀0]?)");
    const k = read("(?:Strike(?: K)?|K)"), r = read("(?:r|rate)"), t = read("(?:T|time)");
    if ([c, s, k, r, t].some((v) => v === null) || !/\bcontinuous(?:ly)?\b/i.test(text))
      return missing("Supply call price, spot, strike, continuous rate and time in matching periods.");
    if (c! < 0 || s! < 0 || k! < 0 || t! < 0) return missing("Prices and time must be nonnegative.");
    return result(`${c}-${s}+${k}*exp(-${r}/100*${t})`, "European put–call parity: P = C−S+K exp(−rT).",
      "No dividends; the interest rate is continuously compounded.");
  }
  if (/\b(?:buoyant|buoyancy)\b/i.test(text) && /\bforce\b/i.test(text)) {
    const volume = read("volume(?: of)?"), density = read("(?:ρ|density)"), gravity = read("(?:g|gravity)");
    if (volume === null || density === null || gravity === null || volume < 0 || density < 0 || gravity < 0 ||
        !/\bm(?:\^?3|³)\b/i.test(text) || !/kg\s*\/\s*m(?:\^?3|³)/i.test(text))
      return missing("Supply displaced volume in m³, fluid density in kg/m³ and gravity in m/s².");
    return result(`${volume}*${density}*${gravity}`, "Archimedes' principle: F = ρgV.",
      "The supplied volume is displaced fluid in m³, density is in kg/m³ and g in m/s²; force is in N.", "N");
  }
  if (/\bhydraulic radius\b/i.test(text) && /\brectangular\b/i.test(text)) {
    const width = read("width(?: of)?"), depth = read("(?:water )?depth(?: of)?");
    if (width === null || depth === null || width <= 0 || depth <= 0 || !/\b(?:m|metres?|meters?)\b/i.test(text))
      return missing("Supply positive channel width and water depth in metres.");
    return result(`${width}*${depth}/(${width}+2*${depth})`, "Hydraulic radius = wetted area / wetted perimeter.",
      "The rectangular channel is open at the top; dimensions and result are in metres.", "m");
  }
  if (/\bthree.phase\b/i.test(text) && /\b(?:power|watts)\b/i.test(text)) {
    const current = read("(?:line current|current)") ?? readUnit("A", "(?:line )?current");
    const voltage = read("(?:line.to.line voltage|voltage)") ?? readUnit("V", "(?:line.to.line )?voltage");
    const pf = read("(?:pf|power factor)");
    if (current === null || voltage === null || pf === null || current < 0 || voltage < 0 || pf < 0 || pf > 1 ||
        !/\bbalanced\b/i.test(text) || !/\bline.to.line\b/i.test(text))
      return missing("Supply balanced three-phase line current in A, line-to-line voltage in V and power factor.");
    return result(`sqrt(3)*${voltage}*${current}*${pf}`, "Balanced three-phase real power = √3 V_LL I_L pf.",
      "Voltage is line-to-line in V, current in A and power in W.", "W");
  }
  return null;
}
