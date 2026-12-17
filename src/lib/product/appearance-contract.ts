import { APPEARANCE_PRESETS, type AppearancePresetId } from "./appearance.ts";

export const APPEARANCE_CONFIG_VERSION = 2 as const;

export type AppearanceLayerSource =
  | "system"
  | "global"
  | "preset"
  | "account"
  | "context"
  | "preview";
export type AppearanceScopeId = "dashboard" | "portfolio" | "public" | "preview";
export type AppearanceSurfaceVariant = "subtle" | "medium" | "strong";

export type LegacyGlassValues = {
  glassLevel?: number;
  frostLevel?: number;
  transparency?: number;
  reflectionLevel?: number;
  depth?: number;
  radiusPx?: number;
};

export type AppearanceConfigurationV2 = {
  version: typeof APPEARANCE_CONFIG_VERSION;
  presetId?: AppearancePresetId;
  scope?: AppearanceScopeId;
  compatibility?: { mode?: "legacy" | "version2"; legacy?: LegacyGlassValues };
  surface?: {
    opacity?: number;
    transparency?: number;
    blurPx?: number;
    tint?: string;
    saturationPct?: number;
    borderOpacity?: number;
    highlightOpacity?: number;
  };
  optics?: {
    refractionStrength?: number;
    depth?: number;
    curvature?: number;
    dispersion?: number;
    bend?: number;
    bendWidth?: number;
    specular?: number;
    sheen?: number;
    sheenWidth?: number;
    sheenFalloff?: number;
    sheenAngle?: number;
    frost?: number;
    brightness?: number;
    glow?: number;
    glowSpread?: number;
    glowFalloff?: number;
  };
  geometry?: {
    radiusPx?: number;
    spacingPx?: number;
    variant?: AppearanceSurfaceVariant;
  };
  motion?: { enabled?: boolean; reducedMotion?: boolean };
  rendering?: { supportsOpticalRendering?: boolean; forceFallback?: boolean };
};

export type AppearanceLayerInput = {
  source: AppearanceLayerSource;
  value: unknown;
};

export type ResolvedAppearanceConfiguration = {
  version: typeof APPEARANCE_CONFIG_VERSION;
  presetId: AppearancePresetId;
  scope?: AppearanceScopeId;
  compatibility: { mode: "legacy" | "version2"; legacy: Required<LegacyGlassValues> };
  surface: Required<NonNullable<AppearanceConfigurationV2["surface"]>>;
  optics: Omit<Required<NonNullable<AppearanceConfigurationV2["optics"]>>, "refractionStrength"> & { refractionStrength?: number };
  geometry: { radiusPx: number; spacingPx: number; variant: AppearanceSurfaceVariant };
  motion: { enabled: boolean; reducedMotion: boolean };
  rendering: { supportsOpticalRendering: boolean; forceFallback: boolean };
};

export type ValidationIssue = { field: string; reason: "invalid" | "unsupported" };
export type ValidatedAppearanceLayer = {
  ok: boolean;
  value: AppearanceConfigurationV2 | null;
  issues: ValidationIssue[];
  unsupportedVersion: number | null;
};

const presetIds = new Set<string>(APPEARANCE_PRESETS.map((preset) => preset.id));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const own = (value: Record<string, unknown>, key: string) =>
  Object.prototype.hasOwnProperty.call(value, key);

const numericRanges: Record<string, [number, number]> = {
  "surface.opacity": [0, 1],
  "surface.transparency": [0, 1],
  "surface.blurPx": [0, 28],
  "surface.saturationPct": [0, 250],
  "surface.borderOpacity": [0, 1],
  "surface.highlightOpacity": [0, 1],
  "optics.refractionStrength": [0, 1],
  "optics.depth": [0, 1],
  "optics.curvature": [0, 1],
  "optics.dispersion": [0, 1],
  "optics.bend": [0, 1],
  "optics.bendWidth": [0, 1],
  "optics.specular": [0, 2],
  "optics.sheen": [0, 2],
  "optics.sheenWidth": [0, 10],
  "optics.sheenFalloff": [0, 10],
  "optics.sheenAngle": [0, 360],
  "optics.frost": [0, 5],
  "optics.brightness": [0, 2],
  "optics.glow": [0, 2],
  "optics.glowSpread": [0, 5],
  "optics.glowFalloff": [0, 5],
  "compatibility.legacy.glassLevel": [0, 1],
  "compatibility.legacy.frostLevel": [0, 1],
  "compatibility.legacy.transparency": [0, 1],
  "compatibility.legacy.reflectionLevel": [0, 1],
  "compatibility.legacy.depth": [0, 1],
  "compatibility.legacy.radiusPx": [0, 64],
  "geometry.radiusPx": [0, 64],
  "geometry.spacingPx": [0, 64],
};

function sanitizeGroup(
  input: unknown,
  group: string,
  fields: readonly string[],
  issues: ValidationIssue[],
): Record<string, unknown> | undefined {
  if (!isRecord(input)) {
    issues.push({ field: group, reason: "invalid" });
    return undefined;
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const field = `${group}.${key}`;
    if (!fields.includes(key)) {
      issues.push({ field, reason: "unsupported" });
      continue;
    }
    if (group === "compatibility.legacy") {
      const range = numericRanges[field];
      if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1]) {
        issues.push({ field, reason: "invalid" });
      } else result[key] = value;
      continue;
    }
    const range = numericRanges[field];
    if (range) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1]) {
        issues.push({ field, reason: "invalid" });
      } else result[key] = value;
    } else if (["enabled", "reducedMotion", "supportsOpticalRendering", "forceFallback"].includes(key)) {
      if (typeof value === "boolean") result[key] = value;
      else issues.push({ field, reason: "invalid" });
    } else if (key === "tint") {
      if (typeof value === "string" && value.length <= 128 && !/[;{}]|url\s*\(/i.test(value)) result[key] = value;
      else issues.push({ field, reason: "invalid" });
    } else if (key === "variant") {
      if (value === "subtle" || value === "medium" || value === "strong") result[key] = value;
      else issues.push({ field, reason: "invalid" });
    } else issues.push({ field, reason: "unsupported" });
  }
  return result;
}

/** Validates a v2 config without coercing missing values, zero, or false. */
export function validateAppearanceConfiguration(value: unknown): ValidatedAppearanceLayer {
  if (!isRecord(value) || typeof value.version !== "number") {
    return { ok: false, value: null, issues: [{ field: "version", reason: "invalid" }], unsupportedVersion: null };
  }
  if (value.version !== APPEARANCE_CONFIG_VERSION) {
    return { ok: false, value: null, issues: [{ field: "version", reason: "unsupported" }], unsupportedVersion: value.version };
  }
  const issues: ValidationIssue[] = [];
  const result: Record<string, unknown> = { version: APPEARANCE_CONFIG_VERSION };
  const top = ["version", "presetId", "scope", "compatibility", "surface", "optics", "geometry", "motion", "rendering"];
  for (const key of Object.keys(value)) if (!top.includes(key)) issues.push({ field: key, reason: "unsupported" });
  if (own(value, "presetId")) {
    if (typeof value.presetId === "string" && presetIds.has(value.presetId)) result.presetId = value.presetId;
    else issues.push({ field: "presetId", reason: "invalid" });
  }
  if (own(value, "scope")) {
    if (["dashboard", "portfolio", "public", "preview"].includes(String(value.scope))) result.scope = value.scope;
    else issues.push({ field: "scope", reason: "invalid" });
  }
  if (own(value, "compatibility")) {
    if (!isRecord(value.compatibility)) issues.push({ field: "compatibility", reason: "invalid" });
    else {
      const compatibility: Record<string, unknown> = {};
      for (const key of Object.keys(value.compatibility)) if (!["mode", "legacy"].includes(key)) issues.push({ field: `compatibility.${key}`, reason: "unsupported" });
      if (own(value.compatibility, "mode")) {
        if (value.compatibility.mode === "legacy" || value.compatibility.mode === "version2") compatibility.mode = value.compatibility.mode;
        else issues.push({ field: "compatibility.mode", reason: "invalid" });
      }
      if (own(value.compatibility, "legacy")) compatibility.legacy = sanitizeGroup(value.compatibility.legacy, "compatibility.legacy", ["glassLevel", "frostLevel", "transparency", "reflectionLevel", "depth", "radiusPx"], issues);
      result.compatibility = compatibility;
    }
  }
  const groups: Array<[string, readonly string[]]> = [
    ["surface", ["opacity", "transparency", "blurPx", "tint", "saturationPct", "borderOpacity", "highlightOpacity"]],
    ["optics", ["refractionStrength", "depth", "curvature", "dispersion", "bend", "bendWidth", "specular", "sheen", "sheenWidth", "sheenFalloff", "sheenAngle", "frost", "brightness", "glow", "glowSpread", "glowFalloff"]],
    ["geometry", ["radiusPx", "spacingPx", "variant"]],
    ["motion", ["enabled", "reducedMotion"]],
    ["rendering", ["supportsOpticalRendering", "forceFallback"]],
  ];
  for (const [group, fields] of groups) if (own(value, group)) result[group] = sanitizeGroup(value[group], group, fields, issues);
  return { ok: !issues.some((issue) => issue.reason === "invalid"), value: result as AppearanceConfigurationV2, issues, unsupportedVersion: null };
}

export const SAFE_SYSTEM_APPEARANCE: ResolvedAppearanceConfiguration = {
  version: APPEARANCE_CONFIG_VERSION,
  presetId: "crispus",
  compatibility: { mode: "legacy", legacy: { glassLevel: 0.72, frostLevel: 0, transparency: 0.72, reflectionLevel: 0.65, depth: 0.65, radiusPx: 24 } },
  surface: { opacity: 1, transparency: 0.72, blurPx: 0, tint: "transparent", saturationPct: 100, borderOpacity: 0, highlightOpacity: 0 },
  optics: { depth: 0.65, curvature: 0, dispersion: 0, bend: 0, bendWidth: 0, specular: 0, sheen: 0, sheenWidth: 0, sheenFalloff: 0, sheenAngle: 0, frost: 0, brightness: 0, glow: 0, glowSpread: 0, glowFalloff: 0 },
  geometry: { radiusPx: 24, spacingPx: 16, variant: "medium" },
  motion: { enabled: false, reducedMotion: true },
  rendering: { supportsOpticalRendering: false, forceFallback: true },
};

/** Explicit v2 Ocean Glass target; refraction is intentionally unspecified. */
export const OCEAN_GLASS_REFERENCE_V2 = Object.freeze({
  version: APPEARANCE_CONFIG_VERSION,
  presetId: "ocean-glass",
  compatibility: { mode: "version2" },
  surface: { opacity: 0.45 },
  geometry: { radiusPx: 26 },
} as const satisfies AppearanceConfigurationV2);

export function createLegacyAppearanceLayer(input: {
  source: AppearanceLayerSource;
  scope?: AppearanceScopeId;
  glassLevel: number;
  frostLevel: number;
  transparency: number;
  reflectionLevel: number;
  depth: number;
  radiusPx: number;
  presetId?: AppearancePresetId;
  reducedMotion?: boolean;
}): AppearanceLayerInput {
  return {
    source: input.source,
    value: {
      version: APPEARANCE_CONFIG_VERSION,
      ...(input.scope ? { scope: input.scope } : {}),
      ...(input.presetId ? { presetId: input.presetId } : {}),
      compatibility: { mode: "legacy", legacy: { glassLevel: input.glassLevel, frostLevel: input.frostLevel, transparency: input.transparency, reflectionLevel: input.reflectionLevel, depth: input.depth, radiusPx: input.radiusPx } },
      surface: { transparency: input.transparency },
      geometry: { radiusPx: input.radiusPx },
      motion: { reducedMotion: input.reducedMotion ?? false },
      rendering: { supportsOpticalRendering: true, forceFallback: false },
    } satisfies AppearanceConfigurationV2,
  };
}

/** Converts existing v1 account data for read/preview only. It never writes storage. */
export function adaptLegacyAccountAppearance(value: unknown, scope: "dashboard" | "portfolio") {
  if (!isRecord(value)) return { status: "invalid" as const, layer: null };
  if (value.version !== 1) return { status: "unsupported" as const, layer: null };
  const account = value[scope];
  if (!isRecord(account)) return { status: "invalid" as const, layer: null };
  if (account.mode !== "inherit" && account.mode !== "override") return { status: "invalid" as const, layer: null };
  const presetId = typeof account.presetId === "string" && presetIds.has(account.presetId) ? account.presetId as AppearancePresetId : "crispus";
  if (account.mode === "inherit") return { status: "supported" as const, layer: { source: "account" as const, value: { version: 2, scope, presetId, compatibility: { mode: "legacy" } } } };
  const profile = account.performanceProfile;
  const glassRaw = typeof account.glassIntensity === "number" && Number.isFinite(account.glassIntensity) ? Math.min(100, Math.max(0, account.glassIntensity)) / 100 : SAFE_SYSTEM_APPEARANCE.compatibility.legacy.glassLevel;
  const glassLevel = profile === "ultra" ? Math.max(glassRaw, 0.9) : profile === "efficient" ? glassRaw * 0.7 : profile === "essential" ? glassRaw * 0.25 : glassRaw;
  const legacy: LegacyGlassValues = {
    glassLevel,
    frostLevel: 0,
    transparency: SAFE_SYSTEM_APPEARANCE.surface.transparency,
    reflectionLevel: SAFE_SYSTEM_APPEARANCE.compatibility.legacy.reflectionLevel,
    depth: SAFE_SYSTEM_APPEARANCE.compatibility.legacy.depth,
    radiusPx: typeof account.radius === "number" && Number.isFinite(account.radius) ? Math.min(64, Math.max(0, account.radius)) : 24,
  };
  return { status: "supported" as const, layer: { source: "account" as const, value: { version: 2, scope, presetId, compatibility: { mode: "legacy", legacy }, geometry: { radiusPx: legacy.radiusPx }, motion: { reducedMotion: account.reduceMotion === true } } } };
}
