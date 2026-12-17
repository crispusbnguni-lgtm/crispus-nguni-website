import test from 'node:test';
import assert from 'node:assert/strict';
import { runUniversalQuestion } from '../src/lib/product/question-solver/solver.ts';

const solve = (question) => runUniversalQuestion({ question });

test('sequence interpretation evaluates arithmetic and convergent geometric series', () => {
  for (const [q, value] of [['Find the 10th term of the sequence 4, 9, 14, 19', 49], ['Find the sum to infinity of the series 12 + 6 + 3 + 1.5', 24]]) {
    assert.equal(solve(q).answer?.numericValue, value, q);
  }
});

test('explicit event relationships and weighted means use their own methods', () => {
  for (const [q, value] of [['Find P(A intersect B) given P(A) = 0.4, P(B) = 0.5, and A and B are independent', 0.2], ['Find the weighted mean of values 80, 90 with weights 30, 70', 87]]) {
    const answer = solve(q).answer;
    assert.ok(Math.abs((answer?.numericValue ?? Number(answer?.text)) - value) < 1e-10, q);
  }
});

test('quadratic vertex and scientific quantities retain units and exponents', () => {
  assert.match(solve('Find the vertex of y = x^2 - 4x + 7').answer?.text ?? '', /2.*3/);
  for (const [q, value] of [['Find density given mass 300 g and volume 120 cm^3', 2500], ['Calculate execution time for 10^6 instructions at 2 GHz with CPI 1.5', 0.75]]) {
    assert.ok(Math.abs(solve(q).answer?.numericValue - value) < 1e-10, q);
  }
});

test('LaTeX matrix and bounded calculus notation reach existing engines', () => {
  for (const [q, value] of [['Find the determinant of \\begin{pmatrix}1 & 2 \\\\ 3 & 4\\end{pmatrix}', -2], ['Evaluate \\int_0^3 2x dx', 9], ['Find \\lim_{x \\to 2} x^2', 4]]) {
    const answer = solve(q).answer;
    assert.ok(Math.abs((answer?.numericValue ?? Number(answer?.text)) - value) < 1e-10, q);
  }
});

test('finite aggregates, factorials and rational limits at infinity', () => {
  for (const [q, value] of [
    ['Evaluate the sum from k=1 to 4 of k^2', 30],
    ['Evaluate the product from k=1 to 4 of k', 24],
    ['Evaluate 5!', 120], ['Evaluate 8!/6!', 56],
  ]) {
    const answer = solve(q).answer;
    assert.ok(Math.abs((answer?.numericValue ?? Number(answer?.text)) - value) < 1e-10, q);
  }
  assert.equal(solve('Find the limit of (3x^2+5)/(2x^2-1) as x approaches infinity').answer?.text, '3/2');
});

test('applied formulas retain their stated models and reject incomplete inputs', () => {
  for (const [q, value] of [
    ['Find the present value of a perpetuity-immediate where the first payment is $100 and each subsequent payment increases by 3%, given i = 8%.', 2000],
    ['A policy includes 80% coinsurance (α = 0.8) and no deductible. If a loss is X = 1,500, find the insurer\'s payment.', 1200],
    ['A block of volume 0.05 m^3 is submerged. Calculate the buoyant force (ρ = 1000 kg/m^3, g = 9.81 m/s^2).', 490.5],
    ['Calculate the hydraulic radius of a rectangular open channel of width 4 m with water depth 1.5 m.', 6 / 7],
    ['A balanced three-phase load draws 10 A line current at 400 V line-to-line voltage with pf = 0.85. Find total three-phase power.', Math.sqrt(3)*400*10*0.85],
    ['Find the area moment of inertia about the centroidal axis for a rectangular cross-section of width b = 100 mm and height h = 300 mm.', 225000000],
    ['Calculate the rotational kinetic energy of a solid disk (m = 10 kg, r = 0.4 m) spinning at ω = 25 rad/s.', 250],
    ['A 1-year spot rate is s₁ = 4% and a 2-year spot rate is s₂ = 5%. Find the 1-year forward rate.', 6.00961538461539],
    ['Calculate the Equivalent Uniform Annual Cost (EUAC) of a $10,000 machine (A/P, 10%, 5 = 0.2638).', 2638],
  ]) {
    const answer = solve(q).answer;
    assert.ok(Math.abs((answer?.numericValue ?? Number(answer?.text)) - value) < 1e-8, q);
  }
  assert.equal(solve('Find the present value of a growing perpetuity with first payment of 100, growth rate 8% and i = 5%.').answer, undefined);
});

test('financial parameter assignments do not become the requested answer', () => {
  for (const [q, value] of [
    ['Calculate the present value of a 5-year annuity-immediate paying $100 annually at i = 5%.', 432.947667],
    ['Calculate the modified duration of a bond with Macaulay duration of 4.2 years at an effective yield of i = 5%.', 4],
    ['Calculate the Akaike Information Criterion (AIC) for a model with 3 parameters and maximized log-likelihood ln L = -45.', 96],
    ['Calculate the percentage overshoot for a second-order system with damping ratio ζ = 0.5.', 16.3033534822],
  ]) {
    const answer = solve(q).answer;
    assert.ok(Math.abs((answer?.numericValue ?? NaN) - value) < 1e-4, q);
  }
});
