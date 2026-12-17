
"use client";

import type { CSSProperties, ReactNode } from "react";
import { Glass, type GlassOptics } from "@samasante/liquid-glass";
import { useReader } from "@/components/ui/ReaderProvider";
import { usePersonalAppearanceScope } from "@/components/appearance/PersonalAppearanceProvider";
import { CrispusGlassSurface } from "@/components/ui/CrispusGlassSurface";
import type { WelcomePageGlassSettings } from "@/lib/welcome-page";

type LensGlassProps = {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  radius?: number | string;
  optics?: Partial<GlassOptics>;
  glassConfig?: WelcomePageGlassSettings;
  /** Optional visual copy to refract behind the crisp child content. */
  refract?: ReactNode;
  /** Solid color sampled beyond a copied refraction surface. */
  behind?: string;
  /** Opt in to the shared v2 adapter when this surface is inside an appearance scope. */
  useResolvedAppearance?: boolean;
};

export const LENS_OPTICS: GlassOptics = {
  mapSize: 256,
  clipToShape: true,
  softEdge: true,
  sheenDark: true,
  splay: 0.02,

  strength: 0.12,
  depth: 0.82,
  curvature: 0.38,
  dispersion: 0.045,
  bend: 0.32,
  bendWidth: 0.055,

  specular: 0.75,
  sheen: 0.28,
  sheenWidth: 2,
  sheenFalloff: 1.5,
  sheenAngle: 45,

  frost: 0,
  brightness: 0,
  glow: 0.035,
  glowSpread: 1,
  glowFalloff: 0.8,
};

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

export function LensGlass({
  children,
  className = "",
  style,
  radius,
  optics,
  glassConfig,
  refract,
  behind,
  useResolvedAppearance = false,
}: LensGlassProps) {
  const { preferences, globalDefaultsConfigured, overriddenPreferenceKeys } = useReader();
  const appearanceScope = usePersonalAppearanceScope();
  const hasReaderSetting = (key: keyof typeof preferences) =>
    globalDefaultsConfigured || overriddenPreferenceKeys.includes(key);

  // Preserve the legacy Welcome Page per-page glass values until global Display
  // Studio defaults exist; explicit reader overrides always take precedence.
  const strengthLevel = clamp(appearanceScope?.glass.glass ?? (hasReaderSetting("glassLevel") ? preferences.glassLevel : glassConfig?.strength ?? preferences.glassLevel));
  const frostLevel = clamp(appearanceScope?.glass.frost ?? (hasReaderSetting("frostLevel") ? preferences.frostLevel : glassConfig?.frost ?? preferences.frostLevel));
  const transparencyLevel = clamp(appearanceScope?.glass.transparency ?? (hasReaderSetting("transparency") ? preferences.transparency : glassConfig?.transparency ?? preferences.transparency));
  const reflectionLevel = clamp(appearanceScope?.glass.reflection ?? (hasReaderSetting("reflectionLevel") ? preferences.reflectionLevel : glassConfig?.reflection ?? preferences.reflectionLevel));
  const depthLevel = clamp(appearanceScope?.glass.depth ?? (hasReaderSetting("glassDepth") ? preferences.glassDepth : glassConfig?.depth ?? preferences.glassDepth));
  const effectiveRadius = appearanceScope?.radius ?? radius ?? 24;

  const dynamicOptics: Partial<GlassOptics> = {
    ...LENS_OPTICS,

    // Liquid lens refraction
    strength: 0.025 + strengthLevel * 0.135,
    depth: 0.2 + depthLevel * 0.8,
    curvature: 0.08 + strengthLevel * 0.42,
    dispersion: 0.005 + strengthLevel * 0.04,
    bend: 0.04 + strengthLevel * 0.42,
    bendWidth: 0.035 + strengthLevel * 0.045,

    // Independent frostiness
    frost: frostLevel * 5,

    // Reflections
    specular: 0.2 + reflectionLevel * 0.8,
    sheen: 0.08 + reflectionLevel * 0.42,

    // Preserve subtle illumination
    brightness: 0,
    glow: 0.01 + reflectionLevel * 0.04,

    // Respect explicit per-component overrides
    ...optics,
  };

  const reduceTransparency = appearanceScope?.reduceTransparency ?? preferences.reduceTransparency;
  const effectiveTransparency = reduceTransparency
    ? Math.min(transparencyLevel, 0.35)
    : transparencyLevel;

  const tintOpacity = 0.025 + (1 - effectiveTransparency) * 0.2;
  const edgeOpacity = 0.1 + reflectionLevel * 0.35;
  const highlightOpacity = 0.06 + reflectionLevel * 0.24;
  const shadowOpacity = 0.04 + depthLevel * 0.12;

  const surfaceStyle: CSSProperties = {
    position: "relative",
    overflow: "hidden",
    borderRadius: effectiveRadius,
    background: reduceTransparency ? "var(--surface, var(--surface-solid))" : `color-mix(in srgb, var(--surface, white) ${Math.round(tintOpacity * 100)}%, transparent)`,
    border: `1px solid rgba(255,255,255,${edgeOpacity})`,
    boxShadow: `inset 0 1px 0 rgba(255,255,255,${highlightOpacity}), 0 12px 36px rgba(0,0,0,${shadowOpacity})`,
    ...style,
  };

  if (
    useResolvedAppearance &&
    appearanceScope?.resolvedAppearance.compatibility.mode === "version2" &&
    glassConfig?.enabled !== false &&
    !refract &&
    !behind &&
    !optics
  ) {
    const configuration = appearanceScope.resolvedAppearance;
    const resolved = radius === undefined
      ? configuration
      : { ...configuration, geometry: { ...configuration.geometry, radiusPx: typeof radius === "number" ? radius : Number.parseFloat(radius) || configuration.geometry.radiusPx } };
    return <CrispusGlassSurface appearance={resolved} className={className} style={surfaceStyle}>{children}</CrispusGlassSurface>;
  }

  const readerGlassOverride = globalDefaultsConfigured ||
    overriddenPreferenceKeys.some((key) => [
      "glassLevel", "frostLevel", "transparency", "reflectionLevel", "glassDepth",
    ].includes(key));

  if (reduceTransparency || (glassConfig?.enabled === false && !readerGlassOverride)) {
    return (
      <div className={className} style={surfaceStyle}>
        {children}
      </div>
    );
  }

  return (
    <Glass
      className={className}
      optics={dynamicOptics}
      refract={refract}
      behind={behind}
      radius={typeof effectiveRadius === "number" ? effectiveRadius : undefined}
      style={surfaceStyle}
    >
      {children}
    </Glass>
  );
}
