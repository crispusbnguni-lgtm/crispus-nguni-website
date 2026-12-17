export type ProbabilityInterpretation = { expression: string; method: string; assumptions: string[] } | { clarification: string };

// Restrict event algebra to explicitly supplied probabilities and relationships.
export function interpretEventProbability(text: string): ProbabilityInterpretation | null {
  const target = /\b(?:find|calculate|compute|evaluate)\s+P\(\s*([A-Z])\s*(intersect|∩|union|∪|\|)\s*([A-Z])\s*\)/i.exec(text);
  if (!target) return null;
  const known = new Map<string, number>();
  for (const match of text.matchAll(/P\(\s*([A-Z])\s*(?:([|∩∪])\s*([A-Z]))?\s*\)\s*=\s*(\d*\.?\d+)\s*(%)?/gi)) {
    const key = match[2] ? match[1].toUpperCase() + match[2] + match[3].toUpperCase() : match[1].toUpperCase();
    const value = Number(match[4]) / (match[5] ? 100 : 1);
    if (value < 0 || value > 1) return { clarification: "Event probabilities must lie between 0 and 1." };
    known.set(key, value);
  }
  const a = target[1].toUpperCase(), b = target[3].toUpperCase(), relation = target[2].toLowerCase();
  const pa = known.get(a), pb = known.get(b);
  const joint = known.get(a + "∩" + b) ?? known.get(b + "∩" + a);
  if (relation === "|" && joint !== undefined && pb !== undefined && pb > 0 && joint <= pb)
    return { expression: joint + "/" + pb, method: "Conditional probability is P(A∩B)/P(B).", assumptions: ["The conditioning event has positive probability."] };
  // Let the existing Bayes profile handle conditional inputs and complements.
  if (relation === "|") return null;
  const conditional = known.get(a + "|" + b);
  const independent = /\bindependent\b/i.test(text) && !/\b(?:not|never)\s+independent\b/i.test(text);
  const intersection = joint ?? (conditional !== undefined && pb !== undefined ? conditional * pb :
    independent && pa !== undefined && pb !== undefined ? pa * pb : undefined);
  const intersectionExpression = joint !== undefined ? String(joint) :
    conditional !== undefined && pb !== undefined ? "(" + conditional + "*" + pb + ")" :
    "(" + pa + "*" + pb + ")";
  if ((relation === "intersect" || relation === "∩" || relation === "union" || relation === "∪") && intersection !== undefined) {
    if (pa !== undefined && pb !== undefined && (intersection > Math.min(pa, pb) + 1e-12 || intersection < Math.max(0, pa + pb - 1) - 1e-12))
      return { clarification: "The supplied probabilities are inconsistent with the event intersection." };
    if (relation === "intersect" || relation === "∩") return {
      expression: intersectionExpression, method: independent && joint === undefined && conditional === undefined ? "Independent events: P(A)P(B)." : "Use the supplied joint or conditional probability.",
      assumptions: independent ? ["Independence is explicitly stated."] : [],
    };
    if (pa !== undefined && pb !== undefined) return {
      expression: "(" + pa + "+" + pb + "-" + intersectionExpression + ")", method: "Inclusion-exclusion: P(A∪B)=P(A)+P(B)-P(A∩B).",
      assumptions: independent ? ["Independence is explicitly stated."] : [],
    };
  }
  return { clarification: "Provide the joint probability or an applicable conditional probability and marginal; independence must be stated explicitly." };
}
