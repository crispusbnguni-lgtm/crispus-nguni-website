import test from "node:test";
import assert from "node:assert/strict";
import {
  SCIENTIFIC_CONSTANTS,
  UNIT_CATALOG,
  convertUnits,
  getScientificConstant,
  listUnitCategories,
  listUnitsByCategory,
  scientificConstantExact,
  scientificConstantNumeric,
  searchScientificConstants,
} from "../src/lib/product/scientific-catalog.ts";

test("scientific constants are sourced, uniquely identified and exact/approximate flags are truthful", () => {
  assert.ok(SCIENTIFIC_CONSTANTS.length >= 15);
  assert.equal(new Set(SCIENTIFIC_CONSTANTS.map((constant) => constant.id)).size, SCIENTIFIC_CONSTANTS.length);
  for (const constant of SCIENTIFIC_CONSTANTS) {
    assert.ok(constant.source.trim(), `missing source for ${constant.id}`);
    assert.ok(constant.unit.trim(), `missing unit for ${constant.id}`);
    if (constant.exact) assert.ok(scientificConstantExact(constant), `exact constant ${constant.id} must have a rational value`);
    if (!constant.exact) assert.equal(scientificConstantExact(constant), null, `approximate constant ${constant.id} must not claim exactness`);
  }
  const speedOfLight = getScientificConstant("speed-of-light");
  assert.equal(speedOfLight.symbol, "c₀");
  assert.equal(scientificConstantExact(speedOfLight).numerator, "299792458");
  const planck = scientificConstantExact(getScientificConstant("planck"));
  const planckValue = Number(planck.numerator) / Number(planck.denominator);
  assert.ok(Math.abs(planckValue - 6.62607015e-34) / 6.62607015e-34 < 1e-12);
  assert.ok(Math.abs(scientificConstantNumeric(getScientificConstant("molar-gas")) - 8.31446261815324) < 1e-14);
  assert.ok(Math.abs(scientificConstantNumeric(getScientificConstant("pi")) - Math.PI) < 1e-15);
  assert.equal(getScientificConstant("unknown"), null);
  assert.ok(searchScientificConstants("planck").some((constant) => constant.id === "planck"));
  assert.ok(searchScientificConstants("gas").some((constant) => constant.id === "molar-gas"));
  assert.equal(searchScientificConstants("").length, SCIENTIFIC_CONSTANTS.length);
});

test("unit catalog has stable unique ids, complete categories and sourced definitions", () => {
  assert.equal(new Set(UNIT_CATALOG.map((unit) => unit.id)).size, UNIT_CATALOG.length);
  const categories = listUnitCategories();
  for (const category of ["length", "mass", "temperature", "volume", "speed", "pressure", "energy", "angle", "time", "area", "force"]) {
    assert.ok(categories.includes(category), `missing category ${category}`);
    assert.ok(listUnitsByCategory(category).length >= 2, `category ${category} needs at least two units`);
  }
  for (const unit of UNIT_CATALOG) {
    assert.ok(unit.source.trim(), `missing source for ${unit.id}`);
    if (unit.exact) assert.ok(unit.exactScale && unit.exactOffset, `exact unit ${unit.id} needs exact factors`);
  }
});

test("exact unit conversions preserve rationals and verify by inverse conversion", () => {
  const inchToCm = convertUnits("1", "in", "cm");
  assert.equal(inchToCm.ok, true);
  assert.equal(inchToCm.valueText, "127/50");
  assert.equal(inchToCm.approximateText, "2.54");
  assert.equal(inchToCm.representation, "exact-rational");
  assert.equal(inchToCm.verification.verified, true);

  const boiling = convertUnits("100", "degC", "degF");
  assert.equal(boiling.ok, true);
  assert.equal(boiling.valueText, "212");
  assert.equal(boiling.verification.verified, true);

  const freezing = convertUnits("32", "degF", "degC");
  assert.equal(freezing.ok, true);
  assert.equal(freezing.valueText, "0");

  const mileToKm = convertUnits("1", "mi", "km");
  assert.equal(mileToKm.valueText, "25146/15625");
  assert.equal(mileToKm.approximateText, "1.609344");

  const atmosphere = convertUnits("1", "atm", "Pa");
  assert.equal(atmosphere.valueText, "101325");

  const fraction = convertUnits("1/3", "h", "min");
  assert.equal(fraction.ok, true);
  assert.equal(fraction.valueText, "20");

  const grad = convertUnits("1", "deg", "grad");
  assert.equal(grad.valueText, "10/9");
});

test("π-dependent and non-rational conversions are disclosed as numerical approximations", () => {
  const radians = convertUnits("180", "deg", "rad");
  assert.equal(radians.ok, true);
  assert.equal(radians.representation, "numerical-approximation");
  assert.equal(radians.exact, null);
  assert.ok(Math.abs(radians.value - Math.PI) < 1e-12);
  assert.equal(radians.verification.verified, true);
  const psi = convertUnits("1", "psi", "Pa");
  assert.equal(psi.ok, true);
  assert.equal(psi.representation, "exact-rational");
  assert.ok(Math.abs(psi.value - 6894.757293168361) < 1e-9);
});

test("invalid, empty, unknown and cross-quantity conversions fail explicitly", () => {
  assert.equal(convertUnits("", "m", "cm").code, "empty");
  assert.equal(convertUnits("1", "m", "kg").code, "dimension");
  assert.equal(convertUnits("1", "m", "unknown").code, "unknown-unit");
  assert.equal(convertUnits("abc", "m", "cm").code, "syntax");
  assert.match(convertUnits("2", "m", "kg").message, /different quantities/);
});