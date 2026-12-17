import {
  validateAppearanceConfiguration,
  type AppearanceConfigurationV2,
  type AppearanceScopeId,
} from "./appearance-contract.ts";

export type AppearancePreferenceServerSnapshot = {
  version: 2;
  context: AppearanceScopeId;
  revision: number;
  updatedAt: string;
  configuration: AppearanceConfigurationV2;
};

export type AppearancePreferenceClientState = {
  /** Derived from the authenticated server page; never accepted from imported data. */
  authenticatedAccountId: string | null;
  context: AppearanceScopeId;
  phase: "local-only" | "editing" | "saving" | "conflict" | "error";
  serverStatus: "not-connected" | "unavailable" | "available";
  revision: number | null;
  lastConfirmedServerState: AppearancePreferenceServerSnapshot | null;
  draft: AppearanceConfigurationV2 | null;
  importCandidate: AppearanceConfigurationV2 | null;
  pendingRequestId: string | null;
  message: string;
};

export type AppearancePreferenceEvent =
  | { type: "draft"; configuration: AppearanceConfigurationV2 }
  | { type: "cancel" }
  | { type: "reset-context"; configuration: AppearanceConfigurationV2 }
  | { type: "import-prepared"; configuration: AppearanceConfigurationV2 }
  | { type: "import-confirm" }
  | { type: "import-cancel" }
  | { type: "save-start"; accountId: string; requestId: string }
  | { type: "save-success"; accountId: string; requestId: string; snapshot: AppearancePreferenceServerSnapshot }
  | { type: "save-error"; accountId: string; requestId: string; message: string }
  | { type: "conflict"; accountId: string; requestId: string; snapshot: AppearancePreferenceServerSnapshot }
  | { type: "reload-confirmed" }
  | { type: "keep-local-draft" }
  | { type: "persistence-unavailable" }
  | { type: "account-changed"; accountId: string | null; context: AppearanceScopeId };

export function createAppearancePreferenceClientState(
  authenticatedAccountId: string | null,
  context: AppearanceScopeId,
): AppearancePreferenceClientState {
  return {
    authenticatedAccountId,
    context,
    phase: "local-only",
    serverStatus: "not-connected",
    revision: null,
    lastConfirmedServerState: null,
    draft: null,
    importCandidate: null,
    pendingRequestId: null,
    message: "Account persistence is not connected; changes remain local to this device.",
  };
}

/** Prevents a prior account's in-memory draft from being exposed during a context switch. */
export function isAppearanceAccountContextCurrent(
  loadedAccountId: string | null,
  requestedAccountId: string | null,
  loaded: boolean,
): boolean {
  return loaded && requestedAccountId !== null && loadedAccountId === requestedAccountId;
}

function validatedSnapshot(
  snapshot: AppearancePreferenceServerSnapshot,
  context: AppearanceScopeId,
): AppearancePreferenceServerSnapshot | null {
  if (
    snapshot.version !== 2 ||
    snapshot.context !== context ||
    !Number.isSafeInteger(snapshot.revision) ||
    snapshot.revision < 0 ||
    typeof snapshot.updatedAt !== "string"
  ) return null;
  const result = validateAppearanceConfiguration(snapshot.configuration);
  if (!result.ok || !result.value) return null;
  return { ...snapshot, configuration: result.value };
}

/** Pure client state contract for a future revision-aware account persistence service. */
export function transitionAppearancePreferenceState(
  state: AppearancePreferenceClientState,
  event: AppearancePreferenceEvent,
): AppearancePreferenceClientState {
  switch (event.type) {
    case "draft": {
      const checked = validateAppearanceConfiguration(event.configuration);
      if (!checked.ok || !checked.value) return { ...state, phase: "error", message: "The appearance draft is invalid or unsupported." };
      return { ...state, draft: checked.value, phase: "editing", message: "Preview only; no account save has occurred." };
    }
    case "cancel":
      return { ...state, draft: state.lastConfirmedServerState?.configuration ?? null, importCandidate: null, phase: "local-only", pendingRequestId: null, message: "Draft cancelled. Device-local preferences are unchanged." };
    case "reset-context": {
      const checked = validateAppearanceConfiguration(event.configuration);
      if (!checked.ok || !checked.value || checked.value.scope !== state.context) return { ...state, phase: "error", message: "Reset configuration does not match this context." };
      return { ...state, draft: checked.value, phase: "editing", message: "Context reset is a draft and has not been saved." };
    }
    case "import-prepared": {
      const checked = validateAppearanceConfiguration(event.configuration);
      if (!checked.ok || !checked.value || (checked.value.scope && checked.value.scope !== state.context)) return { ...state, phase: "error", message: "Imported appearance is invalid for this context." };
      return { ...state, importCandidate: checked.value, message: "Import prepared for review; nothing has been applied or uploaded." };
    }
    case "import-confirm":
      if (!state.importCandidate) return state;
      return { ...state, draft: state.importCandidate, importCandidate: null, phase: "editing", message: "Imported into the unsaved preview only." };
    case "import-cancel":
      return { ...state, importCandidate: null, message: "Import cancelled; saved preferences are unchanged." };
    case "save-start":
      if (!state.authenticatedAccountId || event.accountId !== state.authenticatedAccountId || !state.draft || !event.requestId) return state;
      return { ...state, phase: "saving", pendingRequestId: event.requestId, message: "Save is not connected in this release." };
    case "save-success": {
      if (state.phase !== "saving" || state.pendingRequestId !== event.requestId || event.accountId !== state.authenticatedAccountId) return state;
      const snapshot = validatedSnapshot(event.snapshot, state.context);
      if (!snapshot) return { ...state, phase: "error", pendingRequestId: null, message: "Server response did not match the versioned appearance contract." };
      return { ...state, serverStatus: "available", revision: snapshot.revision, lastConfirmedServerState: snapshot, draft: null, phase: "local-only", pendingRequestId: null, message: "Server state recorded by the client contract." };
    }
    case "save-error":
      if (state.phase !== "saving" || state.pendingRequestId !== event.requestId || event.accountId !== state.authenticatedAccountId) return state;
      return { ...state, phase: "error", pendingRequestId: null, message: event.message.slice(0, 240) };
    case "conflict": {
      if (state.phase !== "saving" || state.pendingRequestId !== event.requestId || event.accountId !== state.authenticatedAccountId) return state;
      const snapshot = validatedSnapshot(event.snapshot, state.context);
      if (!snapshot || (state.revision !== null && snapshot.revision < state.revision)) return { ...state, phase: "error", pendingRequestId: null, message: "Conflict response was invalid or stale." };
      return { ...state, phase: "conflict", serverStatus: "available", revision: snapshot.revision, lastConfirmedServerState: snapshot, pendingRequestId: null, message: "A newer server revision exists. Review or reload before another save." };
    }
    case "reload-confirmed":
      if (state.phase !== "conflict" || !state.lastConfirmedServerState) return state;
      return { ...state, draft: state.lastConfirmedServerState.configuration, phase: "editing", message: "Latest confirmed revision loaded into preview." };
    case "keep-local-draft":
      if (state.phase !== "conflict") return state;
      return { ...state, phase: "editing", message: "Local draft retained for review. No automatic retry or overwrite occurred." };
    case "persistence-unavailable":
      return { ...state, serverStatus: "unavailable", phase: "local-only", pendingRequestId: null, message: "Account persistence is unavailable; no successful account save is claimed." };
    case "account-changed":
      return createAppearancePreferenceClientState(event.accountId, event.context);
  }
}

export type LegacyAppearanceImport = {
  source: "reader-preferences";
  version: number | null;
  status: "ready" | "missing" | "invalid" | "unsupported" | "empty";
  configuration: AppearanceConfigurationV2 | null;
  reduceTransparency?: boolean;
  issues: Array<{ field: string; reason: "invalid" | "unsupported" }>;
};

export const LEGACY_READER_PREFERENCES_STORAGE_KEY = "reader-preferences";

const LEGACY_PRESETS = ["crispus", "crystal", "emerald", "light"] as const;
const LEGACY_NUMBERS: Record<string, [number, number]> = {
  glassLevel: [0, 1], frostLevel: [0, 1], transparency: [0, 1],
  reflectionLevel: [0, 1], glassDepth: [0, 1],
};

/** Parses the current device's existing ReaderProvider v2 record without writing or uploading it. */
export function prepareLegacyAppearanceImport(raw: string | null, context: "dashboard" | "portfolio"): LegacyAppearanceImport {
  const base = { source: "reader-preferences" as const, version: null as number | null, configuration: null, issues: [] as LegacyAppearanceImport["issues"] };
  if (raw === null) return { ...base, status: "missing" };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { ...base, status: "invalid", issues: [{ field: "document", reason: "invalid" }] }; }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { ...base, status: "invalid", issues: [{ field: "document", reason: "invalid" }] };
  const document = parsed as Record<string, unknown>;
  const declaredVersion = typeof document.version === "number" ? document.version : null;
  const legacyFlat = declaredVersion === null && !Object.prototype.hasOwnProperty.call(document, "overrides");
  const version = legacyFlat ? 1 : declaredVersion;
  if (version !== 1 && version !== 2) return { ...base, version, status: "unsupported", issues: [{ field: "version", reason: "unsupported" }] };
  const overrides = document.overrides;
  let values: Record<string, unknown>;
  if (version === 2) {
    if (typeof overrides !== "object" || overrides === null || Array.isArray(overrides)) return { ...base, version, status: "invalid", issues: [{ field: "overrides", reason: "invalid" }] };
    values = overrides as Record<string, unknown>;
  } else if (overrides === undefined) {
    values = document;
  } else if (typeof overrides === "object" && overrides !== null && !Array.isArray(overrides)) {
    values = overrides as Record<string, unknown>;
  } else {
    return { ...base, version, status: "invalid", issues: [{ field: "overrides", reason: "invalid" }] };
  }
  const legacy: Record<string, number> = {};
  const issues: LegacyAppearanceImport["issues"] = [];
  for (const [key, [min, max]] of Object.entries(LEGACY_NUMBERS)) {
    if (!Object.prototype.hasOwnProperty.call(values, key)) continue;
    const value = values[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) issues.push({ field: `overrides.${key}`, reason: "invalid" });
    else legacy[key === "glassDepth" ? "depth" : key] = value;
  }
  let presetId: (typeof LEGACY_PRESETS)[number] | undefined;
  if (Object.prototype.hasOwnProperty.call(values, "appearancePreset")) {
    if (typeof values.appearancePreset === "string" && (LEGACY_PRESETS as readonly string[]).includes(values.appearancePreset)) presetId = values.appearancePreset as (typeof LEGACY_PRESETS)[number];
    else issues.push({ field: "overrides.appearancePreset", reason: "unsupported" });
  }
  const motion: { reducedMotion?: boolean } = {};
  let reduceTransparency: boolean | undefined;
  if (Object.prototype.hasOwnProperty.call(values, "reduceMotion")) {
    if (typeof values.reduceMotion === "boolean") motion.reducedMotion = values.reduceMotion;
    else issues.push({ field: "overrides.reduceMotion", reason: "invalid" });
  }
  if (Object.prototype.hasOwnProperty.call(values, "reduceTransparency")) {
    if (typeof values.reduceTransparency === "boolean") reduceTransparency = values.reduceTransparency;
    else issues.push({ field: "overrides.reduceTransparency", reason: "invalid" });
  }
  if (!Object.keys(legacy).length && !presetId && !Object.keys(motion).length && reduceTransparency === undefined) return { ...base, version, status: issues.length ? "invalid" : "empty", issues };
  const configuration: AppearanceConfigurationV2 = {
    version: 2,
    scope: context,
    ...(presetId ? { presetId } : {}),
    compatibility: { mode: "legacy", ...(Object.keys(legacy).length ? { legacy } : {}) },
    ...(Object.keys(motion).length ? { motion } : {}),
  };
  return { ...base, version, status: issues.length ? "invalid" : "ready", configuration, reduceTransparency, issues };
}
