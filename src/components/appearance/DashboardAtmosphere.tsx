"use client";

import type { CSSProperties } from "react";
import { usePersonalAppearanceScope } from "./PersonalAppearanceProvider";
import { DEFAULT_ATMOSPHERE } from "@/lib/product/atmosphere";
import styles from "./DashboardAtmosphere.module.css";

export function DashboardAtmosphere({ imageBackground = false }: { imageBackground?: boolean }) {
  const appearance = usePersonalAppearanceScope();
  const { scene, intensity } = appearance?.atmosphere ?? DEFAULT_ATMOSPHERE;
  const reduced = Boolean(appearance?.reduceTransparency || appearance?.highContrast);
  const motion = Boolean(appearance?.atmosphereMotion && !reduced);
  return (
    <div aria-hidden="true" className={styles.atmosphere}
      data-scene={reduced ? "none" : scene} data-motion={String(motion)}
      style={{ "--atmosphere-intensity": intensity } as CSSProperties}>
      <div className={styles.lights} />
      <div className={styles.vignette} />
      {imageBackground && <div className={styles.imageShade} />}
    </div>
  );
}
