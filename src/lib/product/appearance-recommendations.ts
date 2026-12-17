import type { PerformanceProfile } from "./appearance";

export type AppearanceRecommendationInput = { currentPresetId: string; currentPresetName: string; performanceProfile: PerformanceProfile; reducedMotion: boolean; reducedTransparency: boolean; highContrast: boolean };
export type AppearanceRecommendation = { id: string; reason: string; evidence: string[]; proposedChange: { presetId: string; performanceProfile: PerformanceProfile }; preview: string; kind: "deterministic" };

export function recommendAppearance(input: AppearanceRecommendationInput): AppearanceRecommendation | null {
  if (!input.currentPresetId || !input.currentPresetName) return null;
  const profile: PerformanceProfile = input.highContrast || input.reducedTransparency ? "essential" : input.reducedMotion && input.performanceProfile === "ultra" ? "efficient" : input.performanceProfile;
  if (profile === input.performanceProfile) return null;
  return {
    id: `appearance.profile.${profile}`,
    reason: input.highContrast ? "Essential mode removes decorative blur and reflections for your high-contrast preference." : input.reducedTransparency ? "Essential mode removes decorative blur and reflections for your reduced-transparency preference." : "Efficient mode reduces decorative effects while honoring your reduced-motion preference.",
    evidence: [
      `Current profile: ${input.performanceProfile}`,
      `Reduced motion: ${input.reducedMotion}`,
      `Reduced transparency: ${input.reducedTransparency}`,
      `High contrast: ${input.highContrast}`,
      `Proposed rendering profile: ${profile}`,
    ],
    proposedChange: { presetId: input.currentPresetId, performanceProfile: profile },
    preview: `${input.currentPresetName} with ${profile} rendering`,
    kind: "deterministic",
  };
}

export type RecommendationDecision = "pending" | "applied" | "rejected";
export function decideAppearanceRecommendation(state: RecommendationDecision, action: "apply" | "reject"): RecommendationDecision {
  if (state !== "pending") throw new Error("Only a pending recommendation can receive a decision.");
  return action === "apply" ? "applied" : "rejected";
}
