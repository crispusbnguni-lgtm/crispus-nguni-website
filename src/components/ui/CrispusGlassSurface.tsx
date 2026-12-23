"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { Glass } from "@samasante/liquid-glass";
import type { ResolvedAppearanceConfiguration } from "@/lib/product/appearance-contract";
import { mapAppearanceToLiquidGlass } from "@/lib/product/appearance-glass-adapter";

type CrispusGlassSurfaceProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
  appearance: ResolvedAppearanceConfiguration;
};

/** CRISPUS-owned mapping boundary for the installed Liquid Glass surface. */
export function CrispusGlassSurface({ appearance, children, className = "", style, ...props }: CrispusGlassSurfaceProps) {
  const mapped = mapAppearanceToLiquidGlass(appearance);
  const surfaceStyle = {
    position: "relative" as const,
    display: "block",
    width: "100%",
    ...style,
    ...mapped.style,
    borderRadius: `${mapped.radiusPx}px`,
  };
  const dataProps = {
    ...props,
    "data-crispus-glass-mode": mapped.mode,
    "data-crispus-glass-fallback": String(mapped.fallback),
  };
  if (mapped.fallback) {
    return <div {...dataProps} className={className} style={{ ...surfaceStyle, background: "var(--surface-solid, #141e2d)", backdropFilter: "none", WebkitBackdropFilter: "none" }}>{children}</div>;
  }
  return <Glass {...dataProps} className={className} optics={mapped.optics} radius={mapped.radiusPx} style={surfaceStyle}>{children}</Glass>;
}
