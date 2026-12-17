"use client";

import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { APPEARANCE_PRESETS } from "@/lib/product/appearance";
import { CrispusGlassSurface } from "@/components/ui/CrispusGlassSurface";
import { PersonalAppearanceProvider, usePersonalAppearanceScope } from "@/components/appearance/PersonalAppearanceProvider";
import styles from "./AcademicAppearanceProvider.module.css";

type SurfaceProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
};

/** Reuses the account's dashboard appearance context; it adds no storage of its own. */
export function AcademicAppearanceProvider({ accountId, children }: { accountId: string; children: ReactNode }) {
  return <PersonalAppearanceProvider accountId={accountId} scope="dashboard">{children}</PersonalAppearanceProvider>;
}

/** Glass is reserved for summaries and charts; dense result data should use the solid surface. */
export function AcademicAppearanceSurface({ children, className = "", style, ...props }: SurfaceProps) {
  const appearance = usePersonalAppearanceScope();
  if (!appearance) return <div {...props} className={`${styles.glassFallback} ${className}`} style={style}>{children}</div>;

  return (
    <CrispusGlassSurface
      {...props}
      appearance={appearance.resolvedAppearance}
      className={`${styles.glassSurface} ${className}`}
      style={{ ...style, "--academic-content-spacing": `${appearance.resolvedAppearance.geometry.spacingPx}px` } as CSSProperties}
    >
      {children}
    </CrispusGlassSurface>
  );
}

/** Opaque themed surface for results tables, grade entry and other dense content. */
export function AcademicAppearanceSolidSurface({ children, className = "", style, ...props }: SurfaceProps) {
  const appearance = usePersonalAppearanceScope();
  const resolved = appearance?.resolvedAppearance;
  const spacing = resolved?.geometry.spacingPx ?? 16;
  const radius = resolved?.compatibility.mode === "legacy" ? resolved.compatibility.legacy.radiusPx : resolved?.geometry.radiusPx ?? 24;
  const preset = APPEARANCE_PRESETS.find((item) => item.id === resolved?.presetId) ?? APPEARANCE_PRESETS[0];
  return (
    <div
      {...props}
      className={`${styles.solidSurface} ${className}`}
      style={{ ...style, "--academic-content-spacing": `${spacing}px`, "--academic-radius": `${radius}px`, "--academic-solid-bg": preset.colors.primary, "--academic-solid-ink": preset.colors.foreground } as CSSProperties}
      data-appearance-contrast="opaque"
    >
      {children}
    </div>
  );
}
