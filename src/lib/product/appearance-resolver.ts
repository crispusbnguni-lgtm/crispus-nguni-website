import {
  SAFE_SYSTEM_APPEARANCE,
  validateAppearanceConfiguration,
  type AppearanceLayerInput,
  type AppearanceLayerSource,
  type ResolvedAppearanceConfiguration,
  type ValidationIssue,
} from "./appearance-contract.ts";
import { resolveAppearanceEffects, type PerformanceProfile } from "./appearance.ts";

export type AppearanceResolutionOptions = {
  accessibility?: { reducedMotion?: boolean; reducedTransparency?: boolean; highContrast?: boolean };
  capability?: { supportsOpticalRendering?: boolean; performanceFallback?: boolean };
  performanceProfile?: PerformanceProfile;
};

export type AppearanceResolution = {
  configuration: ResolvedAppearanceConfiguration;
  metadata: {
  sourceByField: Record<string, AppearanceLayerSource | "system-fallback" | "accessibility" | "capability" | "performance">;
    fallbackApplied: boolean;
    issues: Array<ValidationIssue & { source: AppearanceLayerSource }>;
    unsupportedVersions: number[];
    adaptations: string[];
  };
};

const order: Record<AppearanceLayerSource, number> = { system: 0, global: 1, preset: 2, account: 3, context: 4, preview: 5 };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function mergeLayer(target: ResolvedAppearanceConfiguration, value: Record<string, unknown>, source: AppearanceLayerSource, sourceByField: Record<string, AppearanceLayerSource | "system-fallback" | "accessibility" | "capability" | "performance">) {
  for (const [key, incoming] of Object.entries(value)) {
    if (key === "version") continue;
    if (["surface", "optics", "geometry", "motion", "rendering", "compatibility"].includes(key) && isRecord(incoming)) {
      const group = key as "surface" | "optics" | "geometry" | "motion" | "rendering" | "compatibility";
      const current = target[group] as Record<string, unknown>;
      for (const [childKey, childValue] of Object.entries(incoming)) {
        if (group === "compatibility" && childKey === "legacy" && isRecord(childValue)) {
          target.compatibility.legacy = { ...target.compatibility.legacy, ...childValue };
          for (const field of Object.keys(childValue)) sourceByField[`compatibility.legacy.${field}`] = source;
        } else if (group === "compatibility" && childKey === "legacy") {
          continue;
        } else {
          Object.assign(current, { [childKey]: childValue });
          sourceByField[`${key}.${childKey}`] = source;
        }
      }
    } else {
      Object.assign(target, { [key]: incoming });
      sourceByField[key] = source;
    }
  }
}

/** Pure precedence resolver. Input objects are read-only and are never rewritten. */
export function resolveAppearance(layers: readonly AppearanceLayerInput[], options: AppearanceResolutionOptions = {}): AppearanceResolution {
  const configuration: ResolvedAppearanceConfiguration = {
    ...SAFE_SYSTEM_APPEARANCE,
    compatibility: { ...SAFE_SYSTEM_APPEARANCE.compatibility, legacy: { ...SAFE_SYSTEM_APPEARANCE.compatibility.legacy } },
    surface: { ...SAFE_SYSTEM_APPEARANCE.surface },
    optics: { ...SAFE_SYSTEM_APPEARANCE.optics },
    geometry: { ...SAFE_SYSTEM_APPEARANCE.geometry },
    motion: { ...SAFE_SYSTEM_APPEARANCE.motion },
    rendering: { ...SAFE_SYSTEM_APPEARANCE.rendering },
  };
  const sourceByField: AppearanceResolution["metadata"]["sourceByField"] = {};
  for (const group of ["compatibility", "surface", "optics", "geometry", "motion", "rendering"] as const) {
    const value = configuration[group] as Record<string, unknown>;
    for (const key of Object.keys(value)) sourceByField[`${group}.${key}`] = "system-fallback";
  }
  sourceByField.presetId = "system-fallback";
  const issues: AppearanceResolution["metadata"]["issues"] = [];
  const unsupportedVersions: number[] = [];
  const adaptations: string[] = [];
  let fallbackApplied = layers.length === 0;

  const sorted = [...layers].sort((a, b) => order[a.source] - order[b.source]);
  for (const layer of sorted) {
    const validated = validateAppearanceConfiguration(layer.value);
    if (validated.unsupportedVersion !== null) unsupportedVersions.push(validated.unsupportedVersion);
    for (const issue of validated.issues) issues.push({ ...issue, source: layer.source });
    if (validated.issues.length) fallbackApplied = true;
    if (validated.value) mergeLayer(configuration, validated.value as unknown as Record<string, unknown>, layer.source, sourceByField);
  }

  const accessibility = options.accessibility ?? {};
  if (accessibility.reducedMotion === true) {
    configuration.motion.enabled = false;
    configuration.motion.reducedMotion = true;
    sourceByField["motion.enabled"] = "accessibility";
    sourceByField["motion.reducedMotion"] = "accessibility";
    adaptations.push("reduced-motion");
  }
  if (accessibility.reducedTransparency === true || accessibility.highContrast === true) {
    configuration.surface.opacity = 1;
    configuration.surface.blurPx = 0;
    configuration.optics.refractionStrength = 0;
    configuration.rendering.forceFallback = true;
    sourceByField["surface.opacity"] = "accessibility";
    sourceByField["surface.blurPx"] = "accessibility";
    sourceByField["optics.refractionStrength"] = "accessibility";
    sourceByField["rendering.forceFallback"] = "accessibility";
    adaptations.push(accessibility.highContrast ? "high-contrast-opaque-surface" : "reduced-transparency");
  }
  if (options.capability?.supportsOpticalRendering === false || options.capability?.performanceFallback === true) {
    configuration.rendering.supportsOpticalRendering = options.capability.supportsOpticalRendering ?? false;
    configuration.rendering.forceFallback = true;
    configuration.surface.opacity = 1;
    configuration.surface.blurPx = 0;
    configuration.optics.refractionStrength = 0;
    sourceByField["rendering.supportsOpticalRendering"] = "capability";
    sourceByField["rendering.forceFallback"] = "capability";
    sourceByField["surface.opacity"] = "capability";
    sourceByField["surface.blurPx"] = "capability";
    sourceByField["optics.refractionStrength"] = "capability";
    adaptations.push(options.capability.performanceFallback ? "performance-fallback" : "unsupported-optics-fallback");
  } else if (options.capability?.supportsOpticalRendering === true) {
    configuration.rendering.supportsOpticalRendering = true;
    if (sourceByField["rendering.forceFallback"] === "system-fallback") configuration.rendering.forceFallback = false;
    sourceByField["rendering.supportsOpticalRendering"] = "capability";
    if (sourceByField["rendering.forceFallback"] === "capability") sourceByField["rendering.forceFallback"] = "capability";
  }

  if (options.performanceProfile) {
    const profile = options.performanceProfile;
    const effects = resolveAppearanceEffects(profile, {
      reducedMotion: accessibility.reducedMotion,
      reducedTransparency: accessibility.reducedTransparency,
      highContrast: accessibility.highContrast,
    });
    const previousBlur = configuration.surface.blurPx;
    configuration.surface.blurPx = Math.min(previousBlur, effects.blurPx);
    if (configuration.surface.blurPx !== previousBlur) sourceByField["surface.blurPx"] = "performance";
    if (!effects.reflections) {
      for (const field of ["dispersion", "specular", "sheen", "glow"] as const) {
        configuration.optics[field] = 0;
        sourceByField[`optics.${field}`] = "performance";
      }
    }
    if (profile === "efficient") {
      configuration.optics.refractionStrength = Math.min(configuration.optics.refractionStrength ?? 0, 0.35);
      sourceByField["optics.refractionStrength"] = "performance";
    }
    if (profile === "essential") {
      configuration.optics.refractionStrength = 0;
      configuration.rendering.supportsOpticalRendering = false;
      configuration.rendering.forceFallback = true;
      sourceByField["optics.refractionStrength"] = "performance";
      sourceByField["rendering.supportsOpticalRendering"] = "performance";
      sourceByField["rendering.forceFallback"] = "performance";
    }
    if (!effects.decorativeMotion) {
      configuration.motion.enabled = false;
      sourceByField["motion.enabled"] = "performance";
    }
    adaptations.push(`performance-profile-${profile}`);
  }

  fallbackApplied ||= configuration.rendering.forceFallback || issues.length > 0 || unsupportedVersions.length > 0;
  return { configuration, metadata: { sourceByField, fallbackApplied, issues, unsupportedVersions, adaptations } };
}

/** Public pages receive an explicit published snapshot only; private account layers are not accepted. */
export function resolvePublishedAppearance(snapshot: unknown, options: AppearanceResolutionOptions = {}): AppearanceResolution {
  if (!isRecord(snapshot)) return resolveAppearance([], options);
  return resolveAppearance([{ source: "context", value: snapshot }], options);
}
