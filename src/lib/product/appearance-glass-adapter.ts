import type { CSSProperties } from "react";
import type { GlassOptics } from "@samasante/liquid-glass";
import type { ResolvedAppearanceConfiguration } from "./appearance-contract.ts";

export type LiquidGlassAdapterResult = {
  fallback: boolean;
  radiusPx: number;
  optics?: Partial<GlassOptics>;
  style: CSSProperties;
  mode: "legacy-compatibility" | "version2-reference";
};

/** The established v1 mapping, reused only when a user explicitly enables refraction in v2. */
export function legacyRefractionStrength(glassLevel: number): number {
  return 0.07 + Math.min(1, Math.max(0, glassLevel)) * 0.15;
}

/** Maps CRISPUS tokens to installed Glass props; opacity is a surface CSS token, never refraction. */
export function mapAppearanceToLiquidGlass(configuration: ResolvedAppearanceConfiguration): LiquidGlassAdapterResult {
  const fallback = configuration.rendering.forceFallback || !configuration.rendering.supportsOpticalRendering;
  const radiusPx = configuration.compatibility.mode === "legacy"
    ? configuration.compatibility.legacy.radiusPx
    : configuration.geometry.radiusPx;

  if (configuration.compatibility.mode === "legacy") {
    const legacy = configuration.compatibility.legacy;
    const reduceReflection = fallback ? 0 : 1;
    const optics: Partial<GlassOptics> = {
      strength: legacyRefractionStrength(legacy.glassLevel),
      depth: 0.3 + legacy.depth * 0.7,
      curvature: 0.25 + legacy.depth * 0.3,
      dispersion: (0.015 + legacy.reflectionLevel * 0.06) * reduceReflection,
      bend: 0.18 + legacy.depth * 0.3,
      frost: fallback ? 0 : legacy.frostLevel * 5,
      specular: (0.2 + legacy.reflectionLevel * 0.65) * reduceReflection,
      sheen: (0.1 + legacy.reflectionLevel * 0.45) * reduceReflection,
      sheenWidth: 2.5,
      sheenFalloff: 1.5,
    };
    return { fallback, radiusPx, optics: fallback ? undefined : optics, style: {}, mode: "legacy-compatibility" };
  }

  const optical = configuration.optics;
  const optics: Partial<GlassOptics> = {};
  const propertyMap: Array<[keyof typeof optical, keyof GlassOptics]> = [
    ["refractionStrength", "strength"], ["depth", "depth"], ["curvature", "curvature"],
    ["dispersion", "dispersion"], ["bend", "bend"], ["bendWidth", "bendWidth"],
    ["specular", "specular"], ["sheen", "sheen"], ["sheenWidth", "sheenWidth"],
    ["sheenFalloff", "sheenFalloff"], ["sheenAngle", "sheenAngle"], ["frost", "frost"],
    ["brightness", "brightness"], ["glow", "glow"], ["glowSpread", "glowSpread"], ["glowFalloff", "glowFalloff"],
  ];
  for (const [source, destination] of propertyMap) {
    const value = optical[source];
    if (typeof value === "number") Object.assign(optics, { [destination]: value });
  }

  const style: CSSProperties = {};
  if (configuration.surface.opacity !== undefined) {
    const tint = configuration.surface.tint ?? "var(--surface, white)";
    style.background = `color-mix(in srgb, ${tint} ${configuration.surface.opacity * 100}%, transparent)`;
  }
  if (configuration.surface.blurPx !== undefined || configuration.surface.saturationPct !== undefined) {
    style.backdropFilter = `blur(${configuration.surface.blurPx ?? 0}px) saturate(${configuration.surface.saturationPct ?? 100}%)`;
    style.WebkitBackdropFilter = style.backdropFilter;
  }
  if (configuration.surface.borderOpacity !== undefined) style.borderColor = `color-mix(in srgb, var(--text, white) ${configuration.surface.borderOpacity * 100}%, transparent)`;
  if (configuration.surface.highlightOpacity !== undefined) style.boxShadow = `inset 0 1px 0 color-mix(in srgb, white ${configuration.surface.highlightOpacity * 100}%, transparent)`;
  return { fallback, radiusPx, optics: fallback ? undefined : optics, style, mode: "version2-reference" };
}
