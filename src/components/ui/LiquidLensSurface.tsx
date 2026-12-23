
"use client";

import {
  useEffect,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { Glass } from "@samasante/liquid-glass";
import { usePersonalAppearanceScope } from "@/components/appearance/PersonalAppearanceProvider";
import { CrispusGlassSurface } from "@/components/ui/CrispusGlassSurface";

type LiquidLensSurfaceProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "children"
> & {
  children: ReactNode;
  radius?: number;
  intensity?: "subtle" | "medium" | "strong";
};

type GlassSettings = {
  glass: number;
  frost: number;
  transparency: number;
  reflection: number;
  depth: number;
};

type GlassIntensity = NonNullable<LiquidLensSurfaceProps["intensity"]>;

const DEFAULT_SETTINGS: GlassSettings = {
  glass: 0.72,
  frost: 0,
  transparency: 0.72,
  reflection: 0.65,
  depth: 0.65,
};

const INTENSITY_OPACITY: Record<GlassIntensity, number> = {
  subtle: 0.65,
  medium: 0.85,
  strong: 1,
};

const clamp = (value: number): number =>
  Math.min(1, Math.max(0, value));

function readGlassSettings(): GlassSettings {
  const styles = getComputedStyle(document.documentElement);

  const read = (name: string, fallback: number): number => {
    const value = Number.parseFloat(styles.getPropertyValue(name));

    return Number.isFinite(value) ? clamp(value) : fallback;
  };

  return {
    glass: read("--site-glass-level", DEFAULT_SETTINGS.glass),
    frost: read("--site-glass-frost", DEFAULT_SETTINGS.frost),
    transparency: read(
      "--site-glass-transparency",
      DEFAULT_SETTINGS.transparency,
    ),
    reflection: read(
      "--site-glass-reflection",
      DEFAULT_SETTINGS.reflection,
    ),
    depth: read("--site-glass-depth", DEFAULT_SETTINGS.depth),
  };
}

function readReducedTransparency(): boolean {
  return (
    document.documentElement.dataset.reduceTransparency === "true"
  );
}

export function LiquidLensSurface({
  children,
  className = "",
  style,
  radius,
  intensity = "medium",
  ...props
}: LiquidLensSurfaceProps) {
  const appearanceScope = usePersonalAppearanceScope();
  const [settings, setSettings] =
    useState<GlassSettings>(DEFAULT_SETTINGS);

  const [reducedTransparency, setReducedTransparency] =
    useState(false);

  useEffect(() => {
    const root = document.documentElement;

    const updateSettings = () => {
      setSettings(readGlassSettings());
      setReducedTransparency(readReducedTransparency());
    };

    updateSettings();

    const observer = new MutationObserver(updateSettings);

    observer.observe(root, {
      attributes: true,
      attributeFilter: [
        "style",
        "class",
        "data-reduce-transparency",
      ],
    });

    return () => observer.disconnect();
  }, []);

  const activeSettings = appearanceScope?.glass ?? settings;
  const activeReducedTransparency = appearanceScope?.reduceTransparency ?? reducedTransparency;
  const intensityOpacity = INTENSITY_OPACITY[intensity];

  const transparencyFactor = activeReducedTransparency ? 0.25 : 1;
  const reflectionFactor = activeReducedTransparency ? 0.3 : 1;

  const optics = {
    strength:
      (0.04 + activeSettings.glass * 0.18) *
      intensityOpacity *
      transparencyFactor,

    depth: 0.3 + activeSettings.depth * 0.7,

    curvature: 0.35 + activeSettings.depth * 0.3,

    dispersion:
      (0.03 + activeSettings.reflection * 0.12) *
      intensityOpacity *
      reflectionFactor,

    bend: 0.2 + activeSettings.depth * 0.35,

    bendWidth: 0.04 + activeSettings.reflection * 0.05,

    specular:
      (0.25 + activeSettings.reflection * 0.95) *
      intensityOpacity *
      reflectionFactor,

    sheen:
      (0.15 + activeSettings.reflection * 0.75) *
      intensityOpacity *
      reflectionFactor,

    sheenWidth: 2.5,

    sheenFalloff: 1.5,

    sheenAngle: 45,

    frost: activeReducedTransparency ? 0 : activeSettings.frost * 0.8,

    brightness: 0,

    glow:
      (0.03 + activeSettings.reflection * 0.1) *
      intensityOpacity *
      reflectionFactor,

    glowSpread: 1,

    glowFalloff: 0.8,
  };

  const surfaceStyle: CSSProperties = {
    position: "relative",
    display: "block",
    width: "100%",
    borderRadius: `${Math.max(0, radius ?? appearanceScope?.radius ?? 24)}px`,
    ...style,
  };

  // Scoped surfaces share the resolved Display Studio settings as the preview.
  if (appearanceScope) {
    const resolved = appearanceScope.resolvedAppearance;
    const scopedRadius = Math.min(64, Math.max(0, radius ?? appearanceScope.radius ?? resolved.geometry.radiusPx));
    const factor = INTENSITY_OPACITY[intensity];
    const scoped = {
      ...resolved,
      geometry: { ...resolved.geometry, radiusPx: scopedRadius },
      compatibility: { ...resolved.compatibility, legacy: { ...resolved.compatibility.legacy, radiusPx: scopedRadius, glassLevel: resolved.compatibility.legacy.glassLevel * factor } },
      optics: { ...resolved.optics, ...(resolved.optics.refractionStrength !== undefined ? { refractionStrength: resolved.optics.refractionStrength * factor } : {}) },
    };
    return <CrispusGlassSurface {...props} appearance={scoped} data-crispus-liquid-lens="true" data-glass-intensity={intensity}
      className={"crispus-live-liquid-surface " + className} style={surfaceStyle}>{children}</CrispusGlassSurface>;
  }

  if (activeReducedTransparency) {
    return <div {...props} data-crispus-liquid-lens="fallback" data-glass-intensity={intensity} data-reduce-transparency="true" className={`crispus-live-liquid-surface ${className}`.trim()} style={surfaceStyle}>{children}</div>;
  }

  return (
    <Glass
      {...props}
      data-crispus-liquid-lens="true"
      data-glass-intensity={intensity}
      data-reduce-transparency={
        activeReducedTransparency ? "true" : undefined
      }
      className={`crispus-live-liquid-surface ${className}`.trim()}
      optics={optics}
      style={surfaceStyle}
    >
      {children}
    </Glass>
  );
}
