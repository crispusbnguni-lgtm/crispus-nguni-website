export type AppearancePresetId =
  | "crispus"
  | "crystal"
  | "emerald"
  | "light"
  | "ocean-glass"
  | "midnight-obsidian"
  | "pearl-light"
  | "champagne-elite"
  | "emerald-serenity"
  | "aurora-intelligence";

export type AppearancePreset = {
  id: AppearancePresetId;
  name: string;
  description: string;
  colors: { primary: string; secondary: string; accent: string; background: string; foreground: string };
  glassOpacity: number;
  radius: number;
};

// The first four IDs stay stable for existing stored preferences. New IDs are
// client-side presentation choices until the shared server contract accepts them.
export const APPEARANCE_PRESETS: readonly AppearancePreset[] = [
  { id: "crispus", name: "Crispus", description: "The familiar warm gold signature.", colors: { primary: "#141e2d", secondary: "#080b12", accent: "#c9a96e", background: "#080b12", foreground: "#f4f7fc" }, glassOpacity: 0.45, radius: 28 },
  { id: "crystal", name: "Crystal", description: "Cool, clear blue glass.", colors: { primary: "#18334a", secondary: "#0b1724", accent: "#8bd6f5", background: "#08131f", foreground: "#f2f8fc" }, glassOpacity: 0.45, radius: 26 },
  { id: "emerald", name: "Emerald", description: "Deep green with bright botanical accents.", colors: { primary: "#17372f", secondary: "#0b1814", accent: "#8dd5ad", background: "#091610", foreground: "#f0faf4" }, glassOpacity: 0.45, radius: 26 },
  { id: "light", name: "Light", description: "The existing bright neutral theme.", colors: { primary: "#fbfaf8", secondary: "#eeece7", accent: "#806744", background: "#f6f5f2", foreground: "#24272d" }, glassOpacity: 0.52, radius: 28 },
  { id: "ocean-glass", name: "Ocean Glass", description: "Recorded deep blue glass with an ice blue accent.", colors: { primary: "#102b43", secondary: "#31566e", accent: "#85cde6", background: "#071b2b", foreground: "#f4fbff" }, glassOpacity: 0.45, radius: 26 },
  { id: "midnight-obsidian", name: "Midnight Obsidian", description: "Near-black surfaces with cool silver light.", colors: { primary: "#171a20", secondary: "#0a0c10", accent: "#c4d1df", background: "#080a0e", foreground: "#f4f6f8" }, glassOpacity: 0.45, radius: 24 },
  { id: "pearl-light", name: "Pearl Light", description: "Soft ivory with clear slate text.", colors: { primary: "#fffdf9", secondary: "#efeee9", accent: "#536b83", background: "#f5f4ef", foreground: "#202a33" }, glassOpacity: 0.52, radius: 26 },
  { id: "champagne-elite", name: "Champagne Elite", description: "Warm ivory and muted champagne gold.", colors: { primary: "#f8f2e8", secondary: "#e9dfcf", accent: "#876b3f", background: "#f2ecdf", foreground: "#30271b" }, glassOpacity: 0.5, radius: 26 },
  { id: "emerald-serenity", name: "Emerald Serenity", description: "Quiet forest green and mint.", colors: { primary: "#173b32", secondary: "#10261f", accent: "#a5e3c0", background: "#091a14", foreground: "#effaf3" }, glassOpacity: 0.45, radius: 28 },
  { id: "aurora-intelligence", name: "Aurora Intelligence", description: "Night-sky violet with a clear aqua accent.", colors: { primary: "#29214b", secondary: "#11152c", accent: "#82e5df", background: "#0b1020", foreground: "#f5f4ff" }, glassOpacity: 0.45, radius: 26 },
] as const;

export type PerformanceProfile = "ultra" | "balanced" | "efficient" | "essential";
export const PERFORMANCE_PROFILES: Record<PerformanceProfile, { blurPx: number; reflections: boolean; decorativeMotion: boolean; description: string }> = {
  ultra: { blurPx: 28, reflections: true, decorativeMotion: true, description: "Full supported glass effects." },
  balanced: { blurPx: 18, reflections: true, decorativeMotion: true, description: "Controlled blur and primary transitions." },
  efficient: { blurPx: 8, reflections: false, decorativeMotion: false, description: "Reduced rendering effects." },
  essential: { blurPx: 0, reflections: false, decorativeMotion: false, description: "Lightweight opaque surfaces." },
};

export type AccessibilityConstraints = { reducedMotion?: boolean; reducedTransparency?: boolean; highContrast?: boolean };
export function resolveAppearanceEffects(profile: PerformanceProfile, accessibility: AccessibilityConstraints = {}) {
  const selected = PERFORMANCE_PROFILES[profile];
  return {
    blurPx: accessibility.reducedTransparency || accessibility.highContrast ? 0 : selected.blurPx,
    reflections: !accessibility.reducedTransparency && !accessibility.highContrast && selected.reflections,
    decorativeMotion: !accessibility.reducedMotion && selected.decorativeMotion,
    transitionMs: accessibility.reducedMotion ? 0 : profile === "ultra" ? 400 : profile === "balanced" ? 250 : profile === "efficient" ? 120 : 0,
  };
}

export type LocalAppearancePreferences = { version: 1; presetId: AppearancePresetId; colorMode: "light" | "dark" | "sepia"; performanceProfile: PerformanceProfile; updatedAt: string };
const KEY_PREFIX = "crispus:appearance:v1:";
export function appearanceStorageKey(accountScope: string) {
  const account = accountScope.trim();
  if (!account || account.length > 180) throw new Error("A bounded account scope is required.");
  return `${KEY_PREFIX}${encodeURIComponent(account)}`;
}

export function readLocalAppearance(storage: Pick<Storage, "getItem">, accountScope: string): LocalAppearancePreferences | null {
  try {
    const raw = storage.getItem(appearanceStorageKey(accountScope));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LocalAppearancePreferences>;
    if (value.version !== 1 || !APPEARANCE_PRESETS.some((preset) => preset.id === value.presetId) || !["light", "dark", "sepia"].includes(value.colorMode ?? "") || !Object.hasOwn(PERFORMANCE_PROFILES, value.performanceProfile ?? "")) return null;
    return value as LocalAppearancePreferences;
  } catch {
    return null;
  }
}

export function writeLocalAppearance(storage: Pick<Storage, "setItem">, accountScope: string, preferences: Omit<LocalAppearancePreferences, "version" | "updatedAt">, now = new Date()): LocalAppearancePreferences {
  const record: LocalAppearancePreferences = { ...preferences, version: 1, updatedAt: now.toISOString() };
  storage.setItem(appearanceStorageKey(accountScope), JSON.stringify(record));
  return record;
}
