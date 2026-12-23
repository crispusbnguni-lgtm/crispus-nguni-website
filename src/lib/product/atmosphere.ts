export type AtmosphereScene = "aurora" | "ocean" | "studio" | "none";
export type AtmosphereSettings = { scene: AtmosphereScene; intensity: number };

export const DEFAULT_ATMOSPHERE: AtmosphereSettings = { scene: "aurora", intensity: 0.55 };

export function sanitizeAtmosphere(value: unknown): AtmosphereSettings {
  const input = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const scenes: readonly string[] = ["aurora", "ocean", "studio", "none"];
  return {
    scene: typeof input.scene === "string" && scenes.includes(input.scene)
      ? input.scene as AtmosphereScene : DEFAULT_ATMOSPHERE.scene,
    intensity: typeof input.intensity === "number" && Number.isFinite(input.intensity)
      ? Math.min(1, Math.max(0, input.intensity)) : DEFAULT_ATMOSPHERE.intensity,
  };
}
