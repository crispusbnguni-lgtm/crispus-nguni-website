import type { AppearancePresetId, PerformanceProfile } from "./appearance";
import { sanitizeAtmosphere, type AtmosphereSettings } from "./atmosphere.ts";
import { validateAppearanceConfiguration, type AppearanceConfigurationV2 } from "./appearance-contract.ts";

export type AppearanceScope = "dashboard" | "portfolio";
export type AppearanceTypography = "system" | "serif" | "mono";
export type AppearanceOverride = {
  mode: "inherit" | "override";
  presetId: AppearancePresetId;
  performanceProfile: PerformanceProfile;
  typography: AppearanceTypography;
  glassIntensity: number;
  radius: number;
  reduceMotion: boolean;
  reduceTransparency?: boolean;
  atmosphere?: AtmosphereSettings;
  /** Optional explicit v2 draft; absent values retain the established v1 rendering. */
  appearanceV2?: AppearanceConfigurationV2;
};
export type AccountAppearancePreferences = { version: 1; dashboard: AppearanceOverride; portfolio: AppearanceOverride };
export type AppearanceSyncState =
  | { kind: "local-fallback" }
  | { kind: "unsaved-preview" }
  | { kind: "sync-pending" }
  | { kind: "sync-failure"; message: string }
  | { kind: "conflict"; message: string }
  | { kind: "synchronized"; updatedAt: string };

export const ACCOUNT_APPEARANCE_SCOPES: readonly AppearanceScope[] = ["dashboard", "portfolio"];
export const ACCOUNT_APPEARANCE_DEFAULT: AppearanceOverride = { mode: "inherit", presetId: "crispus", performanceProfile: "balanced", typography: "system", glassIntensity: 72, radius: 24, reduceMotion: false };
export const ACCOUNT_APPEARANCE_DEFAULTS: AccountAppearancePreferences = { version: 1, dashboard: ACCOUNT_APPEARANCE_DEFAULT, portfolio: ACCOUNT_APPEARANCE_DEFAULT };
const PRESET_IDS: readonly AppearancePresetId[] = ["crispus", "crystal", "emerald", "light", "ocean-glass", "midnight-obsidian", "pearl-light", "champagne-elite", "emerald-serenity", "aurora-intelligence"];
const PROFILES: readonly PerformanceProfile[] = ["ultra", "balanced", "efficient", "essential"];
const RADII = [16, 20, 24, 26, 28, 32, 36] as const;

export function accountAppearanceStorageKey(accountId: string) {
  const id = accountId.trim();
  if (!id || id.length > 180) throw new Error("A bounded account identifier is required.");
  return `crispus:appearance-scope:v1:${encodeURIComponent(id)}`;
}

function sanitizeOverride(value: unknown): AppearanceOverride {
  if (!value || typeof value !== "object" || Array.isArray(value)) return ACCOUNT_APPEARANCE_DEFAULT;
  const input = value as Record<string, unknown>;
  return {
    mode: input.mode === "override" ? "override" : "inherit",
    presetId: PRESET_IDS.includes(input.presetId as AppearancePresetId) ? input.presetId as AppearancePresetId : ACCOUNT_APPEARANCE_DEFAULT.presetId,
    performanceProfile: PROFILES.includes(input.performanceProfile as PerformanceProfile) ? input.performanceProfile as PerformanceProfile : ACCOUNT_APPEARANCE_DEFAULT.performanceProfile,
    typography: input.typography === "serif" || input.typography === "mono" ? input.typography : "system",
    glassIntensity: typeof input.glassIntensity === "number" && Number.isFinite(input.glassIntensity) ? Math.round(Math.min(100, Math.max(0, input.glassIntensity))) : ACCOUNT_APPEARANCE_DEFAULT.glassIntensity,
    radius: RADII.includes(input.radius as (typeof RADII)[number]) ? input.radius as number : ACCOUNT_APPEARANCE_DEFAULT.radius,
    reduceMotion: typeof input.reduceMotion === "boolean" ? input.reduceMotion : false,
    ...(input.atmosphere !== undefined ? { atmosphere: sanitizeAtmosphere(input.atmosphere) } : {}),
    ...(typeof input.reduceTransparency === "boolean" ? { reduceTransparency: input.reduceTransparency } : {}),
    ...(input.appearanceV2 && validateAppearanceConfiguration(input.appearanceV2).ok
      ? { appearanceV2: validateAppearanceConfiguration(input.appearanceV2).value ?? undefined }
      : {}),
  };
}

export function sanitizeAccountAppearance(value: unknown): AccountAppearancePreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return ACCOUNT_APPEARANCE_DEFAULTS;
  const input = value as Record<string, unknown>;
  if (input.version !== 1) return ACCOUNT_APPEARANCE_DEFAULTS;
  return { version: 1, dashboard: sanitizeOverride(input.dashboard), portfolio: sanitizeOverride(input.portfolio) };
}

export function readAccountAppearanceResult(
  storage: Pick<Storage, "getItem">,
  accountId: string,
): { preferences: AccountAppearancePreferences; storageAvailable: boolean } {
  let raw: string | null;
  try {
    raw = storage.getItem(accountAppearanceStorageKey(accountId));
  } catch {
    return { preferences: ACCOUNT_APPEARANCE_DEFAULTS, storageAvailable: false };
  }
  if (!raw) return { preferences: ACCOUNT_APPEARANCE_DEFAULTS, storageAvailable: true };
  try {
    return { preferences: sanitizeAccountAppearance(JSON.parse(raw)), storageAvailable: true };
  } catch {
    // A corrupt record can safely fall back while still distinguishing it from an inaccessible store.
    return { preferences: ACCOUNT_APPEARANCE_DEFAULTS, storageAvailable: true };
  }
}

export function readAccountAppearance(storage: Pick<Storage, "getItem">, accountId: string) {
  return readAccountAppearanceResult(storage, accountId).preferences;
}

export function writeAccountAppearance(storage: Pick<Storage, "setItem">, accountId: string, value: unknown) {
  const preferences = sanitizeAccountAppearance(value);
  storage.setItem(accountAppearanceStorageKey(accountId), JSON.stringify(preferences));
  return preferences;
}

export function resolveAppearanceSyncState(dirty: boolean): AppearanceSyncState {
  return dirty ? { kind: "unsaved-preview" } : { kind: "local-fallback" };
}

export function sameAppearanceOverride(a: AppearanceOverride, b: AppearanceOverride): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Rebase local previews without losing edits when another tab saves. */
export function reconcileAccountAppearance(
  saved: AccountAppearancePreferences,
  draft: AccountAppearancePreferences,
  incoming: AccountAppearancePreferences,
  previousConflicts: readonly AppearanceScope[] = [],
): { saved: AccountAppearancePreferences; draft: AccountAppearancePreferences; conflicts: AppearanceScope[] } {
  const nextDraft = { ...draft };
  const conflicts: AppearanceScope[] = [];
  for (const scope of ACCOUNT_APPEARANCE_SCOPES) {
    const localChanged = !sameAppearanceOverride(draft[scope], saved[scope]);
    const remoteChanged = !sameAppearanceOverride(incoming[scope], saved[scope]);
    if (!localChanged || sameAppearanceOverride(draft[scope], incoming[scope])) {
      nextDraft[scope] = incoming[scope];
    } else if (remoteChanged || previousConflicts.includes(scope)) {
      conflicts.push(scope);
    }
  }
  return { saved: incoming, draft: nextDraft, conflicts };
}
