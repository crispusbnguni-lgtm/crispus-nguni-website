import {
  ExactRationalLimitError,
  UnsupportedExactRationalError,
  addExactRational,
  divideExactRational,
  exactRationalFromText,
  exactRationalToNumber,
  formatExactRationalImproper,
  makeExactRational,
  multiplyExactRational,
  subtractExactRational,
  type ExactRational,
} from "./exact-rational.ts";
import { normalizeStructuredMathText } from "./equation-solver.ts";
import type { Verification } from "./linear-algebra.ts";

export type ScientificConstant = {
  id: string;
  symbol: string;
  name: string;
  valueExpression: string;
  displayValue: string;
  unit: string;
  exact: boolean;
  category: "defined-si" | "derived-si" | "measured-codata" | "mathematical";
  source: string;
  note: string;
};

export const SCIENTIFIC_CONSTANTS: readonly ScientificConstant[] = [
  { id: "speed-of-light", symbol: "c₀", name: "Speed of light in vacuum", valueExpression: "299792458", displayValue: "299 792 458", unit: "m/s", exact: true, category: "defined-si", source: "SI defining constant (BIPM SI Brochure, 9th ed.)", note: "Exact by definition." },
  { id: "planck", symbol: "h", name: "Planck constant", valueExpression: "6.62607015e-34", displayValue: "6.626 070 15 × 10⁻³⁴", unit: "J·s", exact: true, category: "defined-si", source: "SI defining constant (BIPM SI Brochure, 9th ed.)", note: "Exact by definition." },
  { id: "elementary-charge", symbol: "e", name: "Elementary charge", valueExpression: "1.602176634e-19", displayValue: "1.602 176 634 × 10⁻¹⁹", unit: "C", exact: true, category: "defined-si", source: "SI defining constant (BIPM SI Brochure, 9th ed.)", note: "Exact by definition." },
  { id: "boltzmann", symbol: "k_B", name: "Boltzmann constant", valueExpression: "1.380649e-23", displayValue: "1.380 649 × 10⁻²³", unit: "J/K", exact: true, category: "defined-si", source: "SI defining constant (BIPM SI Brochure, 9th ed.)", note: "Exact by definition." },
  { id: "avogadro", symbol: "N_A", name: "Avogadro constant", valueExpression: "6.02214076e23", displayValue: "6.022 140 76 × 10²³", unit: "1/mol", exact: true, category: "defined-si", source: "SI defining constant (BIPM SI Brochure, 9th ed.)", note: "Exact by definition." },
  { id: "molar-gas", symbol: "R", name: "Molar gas constant", valueExpression: "8.31446261815324", displayValue: "8.314 462 618 153 24", unit: "J/(mol·K)", exact: true, category: "derived-si", source: "Derived exactly as N_A × k_B (BIPM SI Brochure, 9th ed.)", note: "Exact product of two exact defining constants." },
  { id: "faraday", symbol: "F", name: "Faraday constant", valueExpression: "96485.3321233100184", displayValue: "96 485.332 123 310 018 4", unit: "C/mol", exact: true, category: "derived-si", source: "Derived exactly as N_A × e (BIPM SI Brochure, 9th ed.)", note: "Exact product of two exact defining constants." },
  { id: "standard-gravity", symbol: "g₀", name: "Standard acceleration of gravity", valueExpression: "9.80665", displayValue: "9.806 65", unit: "m/s²", exact: true, category: "defined-si", source: "Conventional standard gravity value (BIPM / NIST)", note: "Exact conventional value." },
  { id: "standard-atmosphere", symbol: "atm", name: "Standard atmosphere", valueExpression: "101325", displayValue: "101 325", unit: "Pa", exact: true, category: "defined-si", source: "Conventional standard atmosphere (NIST)", note: "Exact conventional value." },
  { id: "atomic-mass", symbol: "u", name: "Atomic mass constant", valueExpression: "1.66053906660e-27", displayValue: "1.660 539 066 60 × 10⁻²⁷", unit: "kg", exact: false, category: "measured-codata", source: "CODATA 2018 recommended value (NIST CODATA)", note: "Measured value; rounded decimal approximation." },
  { id: "gravitational", symbol: "G", name: "Newtonian constant of gravitation", valueExpression: "6.67430e-11", displayValue: "6.674 30 × 10⁻¹¹", unit: "m³/(kg·s²)", exact: false, category: "measured-codata", source: "CODATA 2018 recommended value (NIST CODATA)", note: "Measured value; rounded decimal approximation." },
  { id: "electron-mass", symbol: "m_e", name: "Electron mass", valueExpression: "9.1093837015e-31", displayValue: "9.109 383 701 5 × 10⁻³¹", unit: "kg", exact: false, category: "measured-codata", source: "CODATA 2018 recommended value (NIST CODATA)", note: "Measured value; rounded decimal approximation." },
  { id: "proton-mass", symbol: "m_p", name: "Proton mass", valueExpression: "1.67262192369e-27", displayValue: "1.672 621 923 69 × 10⁻²⁷", unit: "kg", exact: false, category: "measured-codata", source: "CODATA 2018 recommended value (NIST CODATA)", note: "Measured value; rounded decimal approximation." },
  { id: "vacuum-permittivity", symbol: "ε₀", name: "Vacuum electric permittivity", valueExpression: "8.8541878128e-12", displayValue: "8.854 187 812 8 × 10⁻¹²", unit: "F/m", exact: false, category: "measured-codata", source: "CODATA 2018 recommended value (NIST CODATA)", note: "Measured value after the 2019 SI redefinition; rounded decimal approximation." },
  { id: "vacuum-permeability", symbol: "μ₀", name: "Vacuum magnetic permeability", valueExpression: "1.25663706212e-6", displayValue: "1.256 637 062 12 × 10⁻⁶", unit: "N/A²", exact: false, category: "measured-codata", source: "CODATA 2018 recommended value (NIST CODATA)", note: "Measured value after the 2019 SI redefinition; rounded decimal approximation." },
  { id: "pi", symbol: "π", name: "Pi (circle ratio)", valueExpression: "pi", displayValue: "3.141 592 653 589 79…", unit: "dimensionless", exact: false, category: "mathematical", source: "Mathematical definition; evaluated with ECMAScript Math.PI", note: "Transcendental; never exact in a finite decimal or rational representation." },
  { id: "euler-e", symbol: "e", name: "Euler's number", valueExpression: "e", displayValue: "2.718 281 828 459 05…", unit: "dimensionless", exact: false, category: "mathematical", source: "Mathematical definition; evaluated with ECMAScript Math.E", note: "Transcendental; never exact in a finite decimal or rational representation." },
];

export function getScientificConstant(id: string): ScientificConstant | null {
  return SCIENTIFIC_CONSTANTS.find((constant) => constant.id === id) ?? null;
}

export function searchScientificConstants(query: string): ScientificConstant[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...SCIENTIFIC_CONSTANTS];
  return SCIENTIFIC_CONSTANTS.filter((constant) => [constant.symbol, constant.name, constant.id, constant.unit, constant.category].some((field) => field.toLowerCase().includes(normalized)));
}

export function scientificConstantExact(constant: ScientificConstant): ExactRational | null {
  if (constant.id === "pi" || constant.id === "euler-e") return null;
  try {
    const exact = exactRationalFromText(constant.valueExpression);
    return constant.exact ? exact : null;
  } catch {
    return null;
  }
}

export function scientificConstantNumeric(constant: ScientificConstant): number {
  if (constant.id === "pi") return Math.PI;
  if (constant.id === "euler-e") return Math.E;
  return exactRationalToNumber(exactRationalFromText(constant.valueExpression));
}

export type ConversionCategory = "length" | "mass" | "temperature" | "volume" | "speed" | "pressure" | "energy" | "angle" | "time" | "area" | "force";

export type UnitDefinition = {
  id: string;
  label: string;
  symbol: string;
  category: ConversionCategory;
  scale: number;
  offset: number;
  exactScale: ExactRational | null;
  exactOffset: ExactRational | null;
  exact: boolean;
  source: string;
};

function exactUnit(id: string, label: string, symbol: string, category: ConversionCategory, scaleText: string, offsetText: string, source: string): UnitDefinition {
  const exactScale = exactRationalFromText(scaleText);
  const exactOffset = offsetText === "0" ? makeExactRational(0n) : exactRationalFromText(offsetText);
  return { id, label, symbol, category, scale: exactRationalToNumber(exactScale), offset: exactRationalToNumber(exactOffset), exactScale, exactOffset, exact: true, source };
}

function approximateUnit(id: string, label: string, symbol: string, category: ConversionCategory, scale: number, offset: number, source: string): UnitDefinition {
  return { id, label, symbol, category, scale, offset, exactScale: null, exactOffset: null, exact: false, source };
}

const SI_SOURCE = "Exact SI/conventional definition";
const NIST_SOURCE = "NIST Handbook 44 / international yard and pound agreement definitions";

export const UNIT_CATALOG: readonly UnitDefinition[] = [
  exactUnit("m", "metre", "m", "length", "1", "0", SI_SOURCE),
  exactUnit("cm", "centimetre", "cm", "length", "1/100", "0", SI_SOURCE),
  exactUnit("mm", "millimetre", "mm", "length", "1/1000", "0", SI_SOURCE),
  exactUnit("km", "kilometre", "km", "length", "1000", "0", SI_SOURCE),
  exactUnit("in", "inch", "in", "length", "0.0254", "0", NIST_SOURCE),
  exactUnit("ft", "foot", "ft", "length", "0.3048", "0", NIST_SOURCE),
  exactUnit("yd", "yard", "yd", "length", "0.9144", "0", NIST_SOURCE),
  exactUnit("mi", "mile", "mi", "length", "1609.344", "0", NIST_SOURCE),
  exactUnit("nmi", "nautical mile", "nmi", "length", "1852", "0", "Exact international nautical mile definition"),
  exactUnit("kg", "kilogram", "kg", "mass", "1", "0", SI_SOURCE),
  exactUnit("g", "gram", "g", "mass", "1/1000", "0", SI_SOURCE),
  exactUnit("mg", "milligram", "mg", "mass", "1/1000000", "0", SI_SOURCE),
  exactUnit("t", "metric tonne", "t", "mass", "1000", "0", SI_SOURCE),
  exactUnit("lb", "pound", "lb", "mass", "0.45359237", "0", NIST_SOURCE),
  exactUnit("oz", "ounce", "oz", "mass", "0.028349523125", "0", NIST_SOURCE),
  exactUnit("stone", "stone", "st", "mass", "6.35029318", "0", NIST_SOURCE),
  exactUnit("K", "kelvin", "K", "temperature", "1", "0", SI_SOURCE),
  exactUnit("degC", "degree Celsius", "°C", "temperature", "1", "273.15", SI_SOURCE),
  exactUnit("degF", "degree Fahrenheit", "°F", "temperature", "5/9", "45967/180", NIST_SOURCE),
  exactUnit("L", "litre", "L", "volume", "1", "0", SI_SOURCE),
  exactUnit("mL", "millilitre", "mL", "volume", "1/1000", "0", SI_SOURCE),
  exactUnit("m3", "cubic metre", "m³", "volume", "1000", "0", SI_SOURCE),
  exactUnit("cm3", "cubic centimetre", "cm³", "volume", "1/1000", "0", SI_SOURCE),
  exactUnit("galUS", "US liquid gallon", "US gal", "volume", "3.785411784", "0", NIST_SOURCE),
  exactUnit("qtUS", "US liquid quart", "US qt", "volume", "0.946352946", "0", NIST_SOURCE),
  exactUnit("ptUS", "US liquid pint", "US pt", "volume", "0.473176473", "0", NIST_SOURCE),
  exactUnit("cupUS", "US customary cup", "US cup", "volume", "0.2365882365", "0", NIST_SOURCE),
  exactUnit("flozUS", "US fluid ounce", "US fl oz", "volume", "0.0295735295625", "0", NIST_SOURCE),
  exactUnit("galUK", "imperial gallon", "imp gal", "volume", "4.54609", "0", "Exact imperial gallon definition"),
  exactUnit("mps", "metre per second", "m/s", "speed", "1", "0", SI_SOURCE),
  exactUnit("kmh", "kilometre per hour", "km/h", "speed", "5/18", "0", SI_SOURCE),
  exactUnit("mph", "mile per hour", "mph", "speed", "0.44704", "0", NIST_SOURCE),
  exactUnit("fps", "foot per second", "ft/s", "speed", "0.3048", "0", NIST_SOURCE),
  exactUnit("knot", "knot", "kn", "speed", "463/900", "0", "Exact nautical mile per hour definition"),
  exactUnit("Pa", "pascal", "Pa", "pressure", "1", "0", SI_SOURCE),
  exactUnit("kPa", "kilopascal", "kPa", "pressure", "1000", "0", SI_SOURCE),
  exactUnit("bar", "bar", "bar", "pressure", "100000", "0", SI_SOURCE),
  exactUnit("atm", "standard atmosphere", "atm", "pressure", "101325", "0", "Exact conventional standard atmosphere"),
  exactUnit("psi", "pound per square inch", "psi", "pressure", "44482216152605/6451600000", "0", NIST_SOURCE),
  exactUnit("mmHg", "millimetre of mercury", "mmHg", "pressure", "101325/760", "0", "Conventional torr definition"),
  exactUnit("J", "joule", "J", "energy", "1", "0", SI_SOURCE),
  exactUnit("kJ", "kilojoule", "kJ", "energy", "1000", "0", SI_SOURCE),
  exactUnit("cal", "thermochemical calorie", "cal", "energy", "4.184", "0", "Exact thermochemical calorie definition"),
  exactUnit("kcal", "kilocalorie", "kcal", "energy", "4184", "0", "Exact thermochemical kilocalorie definition"),
  exactUnit("Wh", "watt-hour", "Wh", "energy", "3600", "0", SI_SOURCE),
  exactUnit("kWh", "kilowatt-hour", "kWh", "energy", "3600000", "0", SI_SOURCE),
  exactUnit("eV", "electronvolt", "eV", "energy", "1.602176634e-19", "0", SI_SOURCE),
  exactUnit("BTU", "British thermal unit (IT)", "BTU", "energy", "1055.05585262", "0", "Exact IT BTU definition"),
  exactUnit("deg", "degree", "deg", "angle", "1", "0", "Conventional angle subdivision"),
  exactUnit("grad", "gradian", "grad", "angle", "9/10", "0", "Conventional angle subdivision"),
  exactUnit("arcmin", "arcminute", "arcmin", "angle", "1/60", "0", "Conventional angle subdivision"),
  exactUnit("arcsec", "arcsecond", "arcsec", "angle", "1/3600", "0", "Conventional angle subdivision"),
  exactUnit("turn", "turn (revolution)", "turn", "angle", "360", "0", "Conventional angle subdivision"),
  approximateUnit("rad", "radian", "rad", "angle", 180 / Math.PI, 0, "Defined with π; numeric approximation in degree base"),
  exactUnit("s", "second", "s", "time", "1", "0", SI_SOURCE),
  exactUnit("ms", "millisecond", "ms", "time", "1/1000", "0", SI_SOURCE),
  exactUnit("min", "minute", "min", "time", "60", "0", SI_SOURCE),
  exactUnit("h", "hour", "h", "time", "3600", "0", SI_SOURCE),
  exactUnit("day", "day", "d", "time", "86400", "0", SI_SOURCE),
  exactUnit("week", "week", "wk", "time", "604800", "0", SI_SOURCE),
  exactUnit("m2", "square metre", "m²", "area", "1", "0", SI_SOURCE),
  exactUnit("cm2", "square centimetre", "cm²", "area", "1/10000", "0", SI_SOURCE),
  exactUnit("km2", "square kilometre", "km²", "area", "1000000", "0", SI_SOURCE),
  exactUnit("ha", "hectare", "ha", "area", "10000", "0", SI_SOURCE),
  exactUnit("acre", "international acre", "ac", "area", "4046.8564224", "0", NIST_SOURCE),
  exactUnit("ft2", "square foot", "ft²", "area", "0.09290304", "0", NIST_SOURCE),
  exactUnit("in2", "square inch", "in²", "area", "0.00064516", "0", NIST_SOURCE),
  exactUnit("N", "newton", "N", "force", "1", "0", SI_SOURCE),
  exactUnit("kN", "kilonewton", "kN", "force", "1000", "0", SI_SOURCE),
  exactUnit("lbf", "pound-force", "lbf", "force", "4.4482216152605", "0", NIST_SOURCE),
  exactUnit("kgf", "kilogram-force", "kgf", "force", "9.80665", "0", "Exact conventional gravity definition"),
];

export function getUnitDefinition(id: string): UnitDefinition | null {
  return UNIT_CATALOG.find((unit) => unit.id === id) ?? null;
}

export function listUnitCategories(): ConversionCategory[] {
  return [...new Set(UNIT_CATALOG.map((unit) => unit.category))];
}

export function listUnitsByCategory(category: ConversionCategory): UnitDefinition[] {
  return UNIT_CATALOG.filter((unit) => unit.category === category);
}

export type UnitConversionResult =
  | {
      ok: true;
      value: number;
      exact: ExactRational | null;
      valueText: string;
      approximateText: string;
      representation: "exact-rational" | "numerical-approximation";
      formula: string;
      steps: string[];
      verification: Verification;
    }
  | { ok: false; code: "empty" | "syntax" | "dimension" | "unknown-unit" | "range"; message: string };

function trimApproximation(value: number) {
  if (!Number.isFinite(value)) return String(value);
  return String(Number(value.toPrecision(12)));
}

export function convertUnits(inputText: string, fromId: string, toId: string): UnitConversionResult {
  const normalized = normalizeStructuredMathText(inputText);
  if (!normalized) return { ok: false, code: "empty", message: "Enter a value to convert." };
  const from = getUnitDefinition(fromId);
  const to = getUnitDefinition(toId);
  if (!from || !to) return { ok: false, code: "unknown-unit", message: "Choose both a source unit and a target unit from the supported catalog." };
  if (from.category !== to.category) {
    return { ok: false, code: "dimension", message: `Conversion from ${from.label} to ${to.label} is unavailable because they measure different quantities (${from.category} vs ${to.category}).` };
  }
  let inputExact: ExactRational | null = null;
  let inputValue: number;
  try {
    inputExact = exactRationalFromText(normalized);
    inputValue = exactRationalToNumber(inputExact);
  } catch (error) {
    if (error instanceof UnsupportedExactRationalError || error instanceof ExactRationalLimitError) {
      return { ok: false, code: error instanceof ExactRationalLimitError ? "range" : "syntax", message: error instanceof ExactRationalLimitError ? error.message : "Enter a finite decimal or simple fraction such as 36.5 or 7/8." };
    }
    return { ok: false, code: "syntax", message: "Enter a finite decimal or simple fraction such as 36.5 or 7/8." };
  }
  if (!Number.isFinite(inputValue)) return { ok: false, code: "range", message: "That value is outside the supported numeric range." };
  const exactPath = from.exact && to.exact && from.exactScale && from.exactOffset && to.exactScale && to.exactOffset && inputExact;
  let resultExact: ExactRational | null = null;
  let resultValue: number;
  try {
    if (exactPath) {
      const base = addExactRational(multiplyExactRational(inputExact!, from.exactScale!), from.exactOffset!);
      resultExact = divideExactRational(subtractExactRational(base, to.exactOffset!), to.exactScale!);
      resultValue = exactRationalToNumber(resultExact);
    } else {
      const base = inputValue * from.scale + from.offset;
      resultValue = (base - to.offset) / to.scale;
    }
  } catch (error) {
    if (error instanceof ExactRationalLimitError) return { ok: false, code: "range", message: error.message };
    return { ok: false, code: "syntax", message: "The conversion could not be completed." };
  }
  if (!Number.isFinite(resultValue)) return { ok: false, code: "range", message: "The converted value is outside the supported numeric range." };
  const valueText = resultExact ? formatExactRationalImproper(resultExact) : trimApproximation(resultValue);
  const approximateText = trimApproximation(resultValue);
  const formula = from.offset === 0 && to.offset === 0
    ? `result = value × (${trimApproximation(from.scale)} / ${trimApproximation(to.scale)})`
    : `base = value × ${trimApproximation(from.scale)} + ${trimApproximation(from.offset)}; result = (base − ${trimApproximation(to.offset)}) / ${trimApproximation(to.scale)}`;
  const steps = [
    `Identified quantity: ${from.category}.`,
    `${trimApproximation(inputValue)} ${from.symbol} converted to base ${from.category} units using ${from.source}.`,
    `Base value converted to ${to.label} (${to.symbol}).`,
    resultExact ? "Both unit definitions are exact rationals, so the result is an exact rational." : "At least one unit definition involves π or a non-rational factor, so the result is a numerical approximation.",
  ];
  let verified = false;
  const details: string[] = [];
  if (exactPath && resultExact) {
    const backBase = addExactRational(multiplyExactRational(resultExact, to.exactScale!), to.exactOffset!);
    const back = divideExactRational(subtractExactRational(backBase, from.exactOffset!), from.exactScale!);
    verified = back.numerator === inputExact!.numerator && back.denominator === inputExact!.denominator;
    details.push(`Inverse conversion returned ${formatExactRationalImproper(back)}.`);
  } else {
    const base = resultValue * to.scale + to.offset;
    const back = (base - from.offset) / from.scale;
    verified = Math.abs(back - inputValue) <= 1e-9 * Math.max(1, Math.abs(inputValue));
    details.push(`Inverse conversion returned ≈ ${trimApproximation(back)}.`);
  }
  return {
    ok: true,
    value: resultValue,
    exact: resultExact,
    valueText,
    approximateText,
    representation: resultExact ? "exact-rational" : "numerical-approximation",
    formula,
    steps,
    verification: { verified, method: exactPath ? "Exact inverse conversion check" : "Numerical inverse conversion tolerance check", details },
  };
}