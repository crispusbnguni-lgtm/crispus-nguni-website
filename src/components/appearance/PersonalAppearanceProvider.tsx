"use client";

import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { useReader } from "@/components/ui/ReaderProvider";
import { CrispusGlassSurface } from "@/components/ui/CrispusGlassSurface";
import { APPEARANCE_PRESETS, resolveAppearanceEffects, type AppearancePresetId, type PerformanceProfile } from "@/lib/product/appearance";
import { createLegacyAppearanceLayer, OCEAN_GLASS_REFERENCE_V2, type AppearanceConfigurationV2, type AppearanceLayerInput, type ResolvedAppearanceConfiguration } from "@/lib/product/appearance-contract";
import { resolveAppearance } from "@/lib/product/appearance-resolver";
import { ACCOUNT_APPEARANCE_DEFAULTS, accountAppearanceStorageKey, readAccountAppearanceResult, reconcileAccountAppearance, resolveAppearanceSyncState, writeAccountAppearance, type AccountAppearancePreferences, type AppearanceOverride, type AppearanceScope, type AppearanceSyncState } from "@/lib/product/account-appearance";
import { isAppearanceAccountContextCurrent, LEGACY_READER_PREFERENCES_STORAGE_KEY, prepareLegacyAppearanceImport, type LegacyAppearanceImport } from "@/lib/product/appearance-preference-state";
import { legacyRefractionStrength } from "@/lib/product/appearance-glass-adapter";
import { DEFAULT_DISPLAY_STUDIO_PREFERENCES } from "@/lib/display-studio-preferences";
import { DEFAULT_ATMOSPHERE, sanitizeAtmosphere, type AtmosphereSettings } from "@/lib/product/atmosphere";
import styles from "./PersonalAppearanceProvider.module.css";
import atmosphereStyles from "./DashboardAtmosphere.module.css";

type GlobalDefaults = typeof DEFAULT_DISPLAY_STUDIO_PREFERENCES;
type ScopeValue = { presetId: AppearancePresetId; glass: { glass: number; frost: number; transparency: number; reflection: number; depth: number }; reduceTransparency: boolean; radius: number | null; resolvedAppearance: ResolvedAppearanceConfiguration; highContrast: boolean; atmosphere: AtmosphereSettings; atmosphereMotion: boolean };
type ControlValue = { override: AppearanceOverride; globalState: "loading" | "available" | "unavailable"; dirty: boolean; conflict: boolean; syncState: AppearanceSyncState; storageError: string; feedback: string; loaded: boolean; onUpdate: (patch: Partial<AppearanceOverride>) => void; onApply: () => void; onCancel: () => void; onReset: () => void; onResolveConflict: (keepDraft: boolean) => void };
const AppearanceScopeContext = createContext<ScopeValue | null>(null);
const AppearanceControlContext = createContext<ControlValue | null>(null);
export function usePersonalAppearanceScope() { return useContext(AppearanceScopeContext); }

const legacyPreset: Record<GlobalDefaults["appearancePreset"], AppearancePresetId> = { crispus: "crispus", crystal: "crystal", emerald: "emerald", light: "light" };
const lightPresets = new Set<AppearancePresetId>(["light", "pearl-light", "champagne-elite"]);
const fontStack = (font: AppearanceOverride["typography"], legacy: GlobalDefaults["fontFamily"]) => font === "serif" ? "Georgia, 'Times New Roman', serif" : font === "mono" ? "ui-monospace, SFMono-Regular, monospace" : legacy === "system" ? "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" : `'${legacy}', system-ui, sans-serif`;

export function PersonalAppearanceProvider({ accountId, scope, children }: { accountId: string; scope: AppearanceScope; children: ReactNode }) {
  const { globalDefaultsPreferences: globalDefaults, globalDefaultsStatus: globalState } = useReader();
  const [appearanceState, setAppearanceState] = useState<{ saved: AccountAppearancePreferences; draft: AccountAppearancePreferences; conflicts: AppearanceScope[] }>({ saved: ACCOUNT_APPEARANCE_DEFAULTS, draft: ACCOUNT_APPEARANCE_DEFAULTS, conflicts: [] });
  const { saved, draft } = appearanceState;
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState("");
  const [loadedAccountId, setLoadedAccountId] = useState("");
  const [feedback, setFeedback] = useState("");
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        accountAppearanceStorageKey(accountId);
        const result = readAccountAppearanceResult(window.localStorage, accountId);
        if (active) { setAppearanceState({ saved: result.preferences, draft: result.preferences, conflicts: [] }); setStorageError(result.storageAvailable ? "" : "Browser storage is unavailable. Changes can be previewed but not kept for this account on this device."); setFeedback(""); setLoaded(true); setLoadedAccountId(accountId); }
      } catch {
        if (active) { setAppearanceState({ saved: ACCOUNT_APPEARANCE_DEFAULTS, draft: ACCOUNT_APPEARANCE_DEFAULTS, conflicts: [] }); setStorageError("Browser storage is unavailable. Changes can be previewed but not kept for this account on this device."); setFeedback(""); setLoaded(true); setLoadedAccountId(accountId); }
      }
    });
    return () => { active = false; };
  }, [accountId]);

  useEffect(() => {
    const key = accountAppearanceStorageKey(accountId);
    function refreshAppearance() {
      try {
        const result = readAccountAppearanceResult(window.localStorage, accountId);
        if (!result.storageAvailable) { setStorageError("Browser storage is unavailable."); return; }
        setAppearanceState((current) => reconcileAccountAppearance(current.saved, current.draft, result.preferences, current.conflicts));
      } catch { setStorageError("Could not read the latest appearance change."); }
    }
    function onStorage(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      try { if (event.storageArea === window.localStorage) refreshAppearance(); }
      catch { setStorageError("Browser storage is unavailable."); }
    }
    function onAppearanceChanged(event: Event) {
      if (event instanceof CustomEvent && event.detail === accountId) refreshAppearance();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("crispus-appearance-changed", onAppearanceChanged);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("crispus-appearance-changed", onAppearanceChanged);
    };
  }, [accountId]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setSystemReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const loadedForAccount = isAppearanceAccountContextCurrent(loadedAccountId, accountId, loaded);
  const activeDraft = loadedForAccount ? draft : ACCOUNT_APPEARANCE_DEFAULTS;
  const activeSaved = loadedForAccount ? saved : ACCOUNT_APPEARANCE_DEFAULTS;
  const override = activeDraft[scope];
  const inherited = override.mode === "inherit";
  const presetId = inherited ? legacyPreset[globalDefaults.appearancePreset] : override.presetId;
  const preset = APPEARANCE_PRESETS.find((item) => item.id === presetId) ?? APPEARANCE_PRESETS[0];
  const profile: PerformanceProfile = inherited ? "balanced" : override.performanceProfile;
  const colorMode = lightPresets.has(preset.id) ? "light" : "dark";
  const spacingPx = override.appearanceV2?.geometry?.spacingPx ?? 16;
  const density = spacingPx <= 12 ? "compact" : spacingPx >= 22 ? "spacious" : "comfortable";
  const accessibilityReducedMotion = systemReducedMotion || globalDefaults.reduceMotion || (!inherited && override.reduceMotion) || (!inherited && override.appearanceV2?.motion?.reducedMotion === true);
  const reduceTransparency = globalDefaults.reduceTransparency || globalDefaults.highContrast || (!inherited && override.reduceTransparency === true);
  const importedLegacy = !inherited && override.appearanceV2?.compatibility?.mode === "legacy" ? override.appearanceV2.compatibility.legacy : undefined;
  const effects = resolveAppearanceEffects(profile, { reducedMotion: accessibilityReducedMotion, reducedTransparency: reduceTransparency, highContrast: globalDefaults.highContrast });
  const reducedMotion = accessibilityReducedMotion || !effects.decorativeMotion;
  const glassIntensity = inherited ? globalDefaults.glassLevel : override.glassIntensity / 100;
  const scopeBase = {
    presetId: preset.id,
    glass: {
      glass: importedLegacy?.glassLevel ?? (profile === "ultra" ? Math.max(glassIntensity, 0.9) : profile === "essential" ? glassIntensity * 0.25 : profile === "efficient" ? glassIntensity * 0.7 : glassIntensity),
      frost: importedLegacy?.frostLevel ?? effects.blurPx / 28,
      transparency: reduceTransparency ? Math.min(importedLegacy?.transparency ?? globalDefaults.transparency, 0.35) : importedLegacy?.transparency ?? globalDefaults.transparency,
      reflection: importedLegacy?.reflectionLevel ?? (effects.reflections ? globalDefaults.reflectionLevel : 0),
      depth: importedLegacy?.depth ?? (profile === "essential" ? Math.min(globalDefaults.glassDepth, 0.25) : globalDefaults.glassDepth),
    },
    reduceTransparency,
    radius: inherited ? null : override.radius,
  };
  const dirty = JSON.stringify(activeDraft[scope]) !== JSON.stringify(activeSaved[scope]);
  const conflict = loadedForAccount && appearanceState.conflicts.includes(scope);
  const syncState: AppearanceSyncState = conflict ? { kind: "conflict", message: "This appearance changed in another tab." } : resolveAppearanceSyncState(dirty);
  const resolvedAppearance = useMemo(() => {
    const layer = createLegacyAppearanceLayer({
      source: dirty ? "preview" : override.mode === "override" ? "account" : "global",
      scope,
      presetId: preset.id,
      glassLevel: scopeBase.glass.glass,
      frostLevel: scopeBase.glass.frost,
      transparency: scopeBase.glass.transparency,
      reflectionLevel: scopeBase.glass.reflection,
      depth: scopeBase.glass.depth,
      radiusPx: scopeBase.radius ?? 24,
      reducedMotion,
    });
    const layers: AppearanceLayerInput[] = [layer];
    if (!inherited && override.appearanceV2) {
      layers.push({ source: dirty ? "preview" : "account", value: { ...override.appearanceV2, presetId: preset.id, scope } });
    }
    return resolveAppearance(layers, {
      accessibility: { reducedMotion, reducedTransparency: scopeBase.reduceTransparency, highContrast: globalDefaults.highContrast },
      capability: { supportsOpticalRendering: true },
      performanceProfile: profile,
    }).configuration;
  }, [scope, dirty, inherited, override.mode, override.appearanceV2, preset.id, scopeBase.glass.glass, scopeBase.glass.frost, scopeBase.glass.transparency, scopeBase.glass.reflection, scopeBase.glass.depth, scopeBase.radius, scopeBase.reduceTransparency, reducedMotion, globalDefaults.highContrast, profile]);
  const atmosphere = inherited ? DEFAULT_ATMOSPHERE : sanitizeAtmosphere(override.atmosphere);
  const scopeValue: ScopeValue = { ...scopeBase, resolvedAppearance, highContrast: globalDefaults.highContrast, atmosphere, atmosphereMotion: effects.decorativeMotion && !reducedMotion };

  const variables = useMemo(() => ({
    "--accent": preset.colors.accent,
    "--surface": preset.colors.background,
    "--surface-solid": preset.colors.primary,
    "--text": preset.colors.foreground,
    "--bg": preset.colors.background,
    "--appearance-content-spacing": `${spacingPx}px`,
    "--site-glass-level": String(scopeValue.glass.glass),
    "--site-glass-frost": String(scopeValue.glass.frost),
    "--site-glass-transparency": String(scopeValue.glass.transparency),
    "--site-glass-reflection": String(scopeValue.glass.reflection),
    "--site-glass-depth": String(scopeValue.glass.depth),
    "--site-glass-blur": `${2 + scopeValue.glass.frost * 28}px`,
    "--site-glass-saturation": `${110 + scopeValue.glass.glass * 70}%`,
    "--reader-font-family": fontStack(inherited ? "system" : override.typography, globalDefaults.fontFamily),
  } as CSSProperties), [preset, scopeValue.glass, inherited, override.typography, globalDefaults.fontFamily, spacingPx]);

  function updateScope(patch: Partial<AppearanceOverride>) {
    if (!loadedForAccount) return;
    setAppearanceState((current) => ({ ...current, draft: { ...current.draft, [scope]: { ...current.draft[scope], ...patch } } }));
    setFeedback("");
  }
  function applyLocal() {
    if (!loadedForAccount) return;
    try {
      const latest = readAccountAppearanceResult(window.localStorage, accountId);
      if (!latest.storageAvailable) throw new Error("Storage unavailable");
      const rebased = reconcileAccountAppearance(activeSaved, activeDraft, latest.preferences, appearanceState.conflicts);
      if (rebased.conflicts.includes(scope)) {
        setAppearanceState(rebased); setFeedback("This context changed in another tab. Choose which version to keep before applying."); return;
      }
      const next = writeAccountAppearance(window.localStorage, accountId, { ...latest.preferences, [scope]: rebased.draft[scope] });
      setAppearanceState(reconcileAccountAppearance(next, rebased.draft, next, rebased.conflicts));
      window.dispatchEvent(new CustomEvent("crispus-appearance-changed", { detail: accountId }));
      setStorageError(""); setFeedback("Applied to this account on this device. This preference is not synchronized to the account server.");
    } catch {
      setStorageError("Could not save this browser-local appearance preference. The current preview remains active until this page closes.");
    }
  }
  function cancelDraft() {
    if (!loadedForAccount) return;
    setAppearanceState((current) => ({ ...current, draft: { ...current.draft, [scope]: current.saved[scope] }, conflicts: current.conflicts.filter((item) => item !== scope) }));
    setFeedback("Unsaved preview cancelled. The previously applied local appearance is active.");
  }
  function resolveConflict(keepDraft: boolean) {
    if (!loadedForAccount) return;
    setAppearanceState((current) => ({ ...current, draft: keepDraft ? current.draft : { ...current.draft, [scope]: current.saved[scope] }, conflicts: current.conflicts.filter((item) => item !== scope) }));
    setFeedback(keepDraft ? "Your preview is retained. Apply to save it over the latest local value." : "The latest local appearance has been loaded.");
  }

  function resetInherited() {
    if (!loadedForAccount) return;
    updateScope({ ...ACCOUNT_APPEARANCE_DEFAULTS[scope], mode: "inherit" });
    setFeedback("Preview reset to inherited defaults. Apply to keep this local scope setting.");
  }

  const controls: ControlValue = { override, globalState, dirty, conflict, syncState, storageError: loadedForAccount ? storageError : "", feedback: loadedForAccount ? feedback : "", loaded: loadedForAccount, onUpdate: updateScope, onApply: applyLocal, onCancel: cancelDraft, onReset: resetInherited, onResolveConflict: resolveConflict };

  return <AppearanceControlContext.Provider value={controls}>
    <AppearanceScopeContext.Provider value={scopeValue}>
      <MotionConfig reducedMotion={reducedMotion ? "always" : "user"}>
        <div className={styles.scope} data-account-appearance-scope={scope} data-appearance-preset={preset.id} data-appearance-color-mode={colorMode} data-appearance-density={density} data-reduce-transparency={String(scopeValue.reduceTransparency)} data-reduce-motion={String(reducedMotion)} style={{ ...variables, colorScheme: colorMode }}>
          {children}
        </div>
      </MotionConfig>
    </AppearanceScopeContext.Provider>
  </AppearanceControlContext.Provider>;
}

export function PersonalAppearanceControlPanel({ scope, defaultOpen = false }: { scope: AppearanceScope; defaultOpen?: boolean }) {
  const controls = useContext(AppearanceControlContext);
  if (!controls) throw new Error("PersonalAppearanceControlPanel must be rendered inside PersonalAppearanceProvider.");
  const appearance = useContext(AppearanceScopeContext);
  const { override, globalState, dirty, conflict, syncState, storageError, feedback, loaded, onUpdate, onApply, onCancel, onReset, onResolveConflict } = controls;
  const [preparedImport, setPreparedImport] = useState<LegacyAppearanceImport | null>(null);
  const v2 = override.appearanceV2;
  const v2Enabled = v2?.compatibility?.mode === "version2";
  const panelPresetId = override.mode === "inherit" ? appearance?.presetId ?? "crispus" : override.presetId;
  const panelColorMode = lightPresets.has(panelPresetId) ? "light" : "dark";
  const spacingPx = v2?.geometry?.spacingPx ?? 16;
  const density = spacingPx <= 12 ? "compact" : spacingPx >= 22 ? "spacious" : "comfortable";
  const v2Opacity = v2?.surface?.opacity ?? 0.45;
  const v2Radius = v2?.geometry?.radiusPx ?? 26;
  const refraction = v2?.optics?.refractionStrength;
  const legacyPreviewAppearance = resolveAppearance([
    createLegacyAppearanceLayer({ source: "context", scope, presetId: appearance?.presetId, glassLevel: appearance?.glass.glass ?? 0.72, frostLevel: appearance?.glass.frost ?? 0, transparency: appearance?.glass.transparency ?? 0.72, reflectionLevel: appearance?.glass.reflection ?? 0.65, depth: appearance?.glass.depth ?? 0.65, radiusPx: appearance?.radius ?? 24, reducedMotion: appearance?.resolvedAppearance.motion.reducedMotion }),
  ], {
    accessibility: { reducedMotion: appearance?.resolvedAppearance.motion.reducedMotion, reducedTransparency: appearance?.reduceTransparency, highContrast: appearance?.highContrast },
    capability: { supportsOpticalRendering: true },
  }).configuration;
  const radius = appearance?.radius ?? 24;
  const referenceAppearance = resolveAppearance([
    { source: "preview", value: { ...OCEAN_GLASS_REFERENCE_V2, scope: "preview" } },
  ], {
    accessibility: { reducedMotion: appearance?.resolvedAppearance.motion.reducedMotion, reducedTransparency: appearance?.reduceTransparency, highContrast: appearance?.highContrast },
    capability: { supportsOpticalRendering: true },
  }).configuration;
  function previewOceanGlass() {
    onUpdate({ mode: "override", presetId: "ocean-glass", radius: 26, appearanceV2: { ...OCEAN_GLASS_REFERENCE_V2, scope } });
  }
  function updateV2Field(group: "surface" | "optics" | "geometry", key: string, value: string | number | undefined) {
    const base: AppearanceConfigurationV2 = v2Enabled && v2 ? v2 : { ...OCEAN_GLASS_REFERENCE_V2, scope };
    const nextGroup = { ...((base[group] ?? {}) as Record<string, unknown>) };
    if (value === undefined || value === "") delete nextGroup[key];
    else nextGroup[key] = value;
    const next: AppearanceConfigurationV2 = { ...base, compatibility: { ...base.compatibility, mode: "version2" }, [group]: nextGroup };
    onUpdate({ mode: "override", presetId: "ocean-glass", appearanceV2: next, ...(group === "geometry" && key === "radiusPx" && typeof value === "number" ? { radius: value } : {}) });
  }
  function reviewImport() {
    try {
      setPreparedImport(prepareLegacyAppearanceImport(window.localStorage.getItem(LEGACY_READER_PREFERENCES_STORAGE_KEY), scope));
    } catch {
      setPreparedImport({ source: "reader-preferences", version: null, status: "invalid", configuration: null, issues: [{ field: "storage", reason: "invalid" }] });
    }
  }
  function confirmImport() {
    if (preparedImport?.status !== "ready" || !preparedImport.configuration) return;
    const legacy = preparedImport.configuration.compatibility?.legacy;
    onUpdate({
      mode: "override",
      ...(preparedImport.configuration.presetId ? { presetId: preparedImport.configuration.presetId } : {}),
      ...(typeof legacy?.glassLevel === "number" ? { glassIntensity: Math.round(legacy.glassLevel * 100) } : {}),
      ...(typeof preparedImport.configuration.motion?.reducedMotion === "boolean" ? { reduceMotion: preparedImport.configuration.motion.reducedMotion } : {}),
      ...(typeof preparedImport.reduceTransparency === "boolean" ? { reduceTransparency: preparedImport.reduceTransparency } : {}),
      appearanceV2: preparedImport.configuration,
    });
    setPreparedImport(null);
  }
  const surfaceStyle: CSSProperties = { position: "relative", display: "block", width: "100%", borderRadius: `${radius}px`, border: "1px solid color-mix(in srgb, var(--text) 16%, transparent)", background: appearance?.reduceTransparency ? "var(--surface, var(--surface-solid))" : `color-mix(in srgb, var(--surface, var(--surface-solid)) ${Math.round(12 + (1 - (appearance?.glass.transparency ?? 0.72)) * 22)}%, transparent)`, boxShadow: "inset 0 1px 0 rgba(255,255,255,.16), 0 12px 30px rgba(0,0,0,.12)" };
  const panel = <section aria-labelledby={`${scope}-appearance-title`} className="mx-auto mb-6 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
    <details open={defaultOpen || undefined} className="rounded-2xl border border-white/10 bg-black/15 p-4 sm:p-5">
      <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"><span id={`${scope}-appearance-title`}>{scope === "dashboard" ? "Dashboard appearance" : "Portfolio appearance"}</span><span className="ml-2 text-xs font-normal text-white/45">{override.mode === "inherit" ? "Inherited defaults" : "Personal override"} · local preview</span></summary>
      <p className="mt-2 text-xs text-white/50">Choose a scope-specific look. Preview updates immediately; Apply stores only in this account&apos;s browser scope. Account synchronization is not connected.</p>
      {scope === "dashboard" && <fieldset className="mt-4 grid gap-3 rounded-xl border border-white/15 p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-semibold">Dashboard atmosphere</legend>
        <label className="grid gap-1 text-xs text-white/70">Scene
          <select disabled={!loaded} value={(override.mode === "inherit" ? DEFAULT_ATMOSPHERE : sanitizeAtmosphere(override.atmosphere)).scene}
            onChange={(event) => onUpdate({ mode: "override", presetId: panelPresetId, atmosphere: { ...(appearance?.atmosphere ?? DEFAULT_ATMOSPHERE), scene: event.target.value as AtmosphereSettings["scene"] } })}
            className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white">
            <option value="aurora">Aurora</option><option value="ocean">Ocean</option><option value="studio">Studio light</option><option value="none">Off</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-white/70">Lighting intensity
          <input disabled={!loaded || appearance?.atmosphere.scene === "none"} type="range" min="0" max="100" step="1"
            value={Math.round((appearance?.atmosphere.intensity ?? DEFAULT_ATMOSPHERE.intensity) * 100)}
            onChange={(event) => onUpdate({ mode: "override", presetId: panelPresetId, atmosphere: { ...(appearance?.atmosphere ?? DEFAULT_ATMOSPHERE), intensity: Number(event.target.value) / 100 } })} />
        </label>
        <div className="space-y-2 sm:col-span-2">
          <p className="text-xs text-white/70">Scene preview</p>
          <div className={atmosphereStyles.preview} aria-hidden="true">
            <div className={atmosphereStyles.atmosphere}
              data-scene={appearance?.reduceTransparency || appearance?.highContrast ? "none" : (appearance?.atmosphere.scene ?? DEFAULT_ATMOSPHERE.scene)}
              data-motion={String(Boolean(appearance?.atmosphereMotion))}
              style={{ "--atmosphere-intensity": appearance?.atmosphere.intensity ?? DEFAULT_ATMOSPHERE.intensity } as CSSProperties}>
              <div className={atmosphereStyles.lights} />
              <div className={atmosphereStyles.vignette} />
            </div>
            <div className={atmosphereStyles.previewContent}>
              <div className={atmosphereStyles.previewCard}><i /><i /><i /></div>
              <div className={atmosphereStyles.previewCard}><i /><i /><i /></div>
            </div>
          </div>
          <p className="text-xs text-white/50">Preview uses the current scene and intensity. Apply saves changes in this browser.</p>
        </div>
      </fieldset>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1 text-xs text-white/55">Appearance source<select disabled={!loaded} value={override.mode} onChange={(event) => onUpdate({ mode: event.target.value as AppearanceOverride["mode"] })} className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"><option value="inherit">Inherit global defaults</option><option value="override">Use personal override</option></select></label>
        <fieldset disabled={!loaded || override.mode !== "override"} className="min-w-0 sm:col-span-2 lg:col-span-3"><legend className="mb-2 text-xs text-white/55">Appearance presets <span className="ml-1 text-white/40">{override.mode === "inherit" ? `Inherited: ${APPEARANCE_PRESETS.find((item) => item.id === appearance?.presetId)?.name ?? "global default"}` : "Choose an unsaved local preview"}</span></legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{APPEARANCE_PRESETS.map((item) => <button key={item.id} type="button" aria-pressed={(override.mode === "inherit" ? appearance?.presetId : override.presetId) === item.id} aria-label={`${item.name}: ${item.description}`} onClick={() => item.id === "ocean-glass" ? previewOceanGlass() : onUpdate({ presetId: item.id, glassIntensity: Math.round(item.glassOpacity * 100), radius: item.radius, appearanceV2: undefined })} className="min-h-[4.5rem] overflow-hidden rounded-xl border border-white/15 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] aria-pressed:border-[var(--accent)] aria-pressed:ring-1 aria-pressed:ring-[var(--accent)]"><span aria-hidden="true" className="block h-7 border-b border-white/15" style={{ background: `linear-gradient(120deg, ${item.colors.primary}, ${item.colors.secondary} 55%, ${item.colors.accent})` }} /><span className="block truncate px-2 pt-1.5 text-xs font-semibold text-white">{item.name}</span><span className="block truncate px-2 pb-1.5 text-[.65rem] text-white/50">{item.description}</span></button>)}</div></fieldset>
        <label className="grid gap-1 text-xs text-white/55">Performance profile<select disabled={!loaded || override.mode !== "override"} value={override.performanceProfile} onChange={(event) => onUpdate({ performanceProfile: event.target.value as PerformanceProfile })} className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"><option value="ultra">Ultra</option><option value="balanced">Balanced</option><option value="efficient">Efficient</option><option value="essential">Essential</option></select></label>
        <label className="grid gap-1 text-xs text-white/55">Typography<select disabled={!loaded || override.mode !== "override"} value={override.typography} onChange={(event) => onUpdate({ typography: event.target.value as AppearanceOverride["typography"] })} className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"><option value="system">System sans</option><option value="serif">Editorial serif</option><option value="mono">Technical mono</option></select></label>
        <label className="grid gap-1 text-xs text-white/55">Color mode<select aria-label="Appearance color mode" disabled={!loaded || override.mode !== "override"} value={panelColorMode} onChange={(event) => { const nextMode = event.target.value as "light" | "dark"; if (nextMode !== panelColorMode) onUpdate({ presetId: nextMode === "light" ? "pearl-light" : "midnight-obsidian" }); }} className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white"><option value="dark">Dark palette</option><option value="light">Light palette</option></select><span className="text-[.68rem] text-white/40">Keeps glass settings and changes only the palette family.</span></label>
        <label className="grid gap-1 text-xs text-white/55">Glass intensity: {override.glassIntensity}%<input disabled={!loaded || override.mode !== "override"} type="range" min={0} max={100} step={1} value={override.glassIntensity} onChange={(event) => onUpdate({ glassIntensity: Number(event.target.value) })} /></label>
        <label className="grid gap-1 text-xs text-white/55">Corner radius: {override.radius}px<select disabled={!loaded || override.mode !== "override"} value={override.radius} onChange={(event) => onUpdate({ radius: Number(event.target.value) })} className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white">{[16, 20, 24, 26, 28, 32, 36].map((radius) => <option key={radius} value={radius}>{radius}px</option>)}</select></label>
        <label className="flex items-center gap-2 text-xs text-white/70"><input disabled={!loaded || override.mode !== "override"} type="checkbox" checked={override.reduceMotion} onChange={(event) => onUpdate({ reduceMotion: event.target.checked })} /> Reduce motion for this scope</label>
        <label className="flex items-center gap-2 text-xs text-white/70"><input disabled={!loaded || override.mode !== "override"} type="checkbox" checked={override.reduceTransparency === true} onChange={(event) => onUpdate({ reduceTransparency: event.target.checked })} /> Reduce transparency for this scope</label>
      </div>
      <section aria-labelledby={`${scope}-v2-title`} className="mt-5 rounded-xl border border-white/10 bg-black/10 p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h3 id={`${scope}-v2-title`} className="text-sm font-semibold text-white/85">Version 2 surface controls</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-white/50">These controls affect this resolved preview and the opted-in Display Studio glass preview. Other surfaces remain on their current rendering until separately integrated. Changes remain a draft until applied on this device.</p></div>
          <button type="button" disabled={!loaded} onClick={previewOceanGlass} className="min-h-10 rounded-full border border-cyan-200/25 bg-cyan-100/10 px-4 text-xs font-semibold text-cyan-50 hover:bg-cyan-100/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-40">Preview Ocean Glass v2</button>
        </div>
        <fieldset disabled={!loaded || !v2Enabled} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <legend className="sr-only">Version 2 glass surface and optics</legend>
          <label className="grid gap-1 text-xs text-white/65">Surface opacity <output className="text-right text-white/85">{Math.round(v2Opacity * 100)}%</output><input aria-label="Surface opacity" type="range" min="0" max="1" step="0.01" value={v2Opacity} onChange={(event) => updateV2Field("surface", "opacity", Number(event.target.value))} /><button type="button" className="justify-self-start text-[.7rem] text-cyan-100/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={() => updateV2Field("surface", "opacity", 0.45)}>Reset to 45%</button></label>
          <div className="grid content-start gap-1 text-xs text-white/65"><label className="flex items-center gap-2"><input aria-label="Set optical refraction" type="checkbox" checked={typeof refraction === "number"} onChange={(event) => updateV2Field("optics", "refractionStrength", event.target.checked ? legacyRefractionStrength(appearance?.glass.glass ?? 0.72) : undefined)} /> Set optical refraction</label>{typeof refraction === "number" ? <><output className="text-right text-white/85">{Math.round(refraction * 100)}%</output><input aria-label="Optical refraction strength" type="range" min="0" max="1" step="0.01" value={refraction} onChange={(event) => updateV2Field("optics", "refractionStrength", Number(event.target.value))} /><p className="text-[.68rem] text-white/45">Started from the established legacy glass-intensity mapping; it can be adjusted independently.</p><p className="text-[.68rem] text-amber-100/70">The installed glass library bends the live page in Chrome and Edge. Safari and Firefox retain frost, tint and edge lighting, but do not bend the live page.</p></> : <p className="text-[.68rem] text-white/45">Unspecified, matching the approved Ocean Glass reference.</p>}</div>
          <label className="grid gap-1 text-xs text-white/65">Corner radius <output className="text-right text-white/85">{v2Radius}px</output><input aria-label="Version 2 corner radius" type="range" min="0" max="64" step="1" value={v2Radius} onChange={(event) => updateV2Field("geometry", "radiusPx", Number(event.target.value))} /><button type="button" className="justify-self-start text-[.7rem] text-cyan-100/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={() => updateV2Field("geometry", "radiusPx", 26)}>Reset to 26px</button></label>
          <label className="grid gap-1 text-xs text-white/65">Content density<select aria-label="Content density" className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white" value={density} onChange={(event) => updateV2Field("geometry", "spacingPx", event.target.value === "compact" ? 10 : event.target.value === "spacious" ? 24 : 16)}><option value="compact">Compact · 10px</option><option value="comfortable">Comfortable · 16px</option><option value="spacious">Spacious · 24px</option></select><span className="text-[.68rem] text-white/40">Controls spacing on unified academic appearance surfaces and this preview.</span></label>
          <label className="grid gap-1 text-xs text-white/65">Blur <output className="text-right text-white/85">{v2?.surface?.blurPx ?? 0}px</output><input aria-label="Surface blur" type="range" min="0" max="28" step="1" value={v2?.surface?.blurPx ?? 0} onChange={(event) => updateV2Field("surface", "blurPx", Number(event.target.value))} /><button type="button" className="justify-self-start text-[.7rem] text-cyan-100/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={() => updateV2Field("surface", "blurPx", 0)}>Reset blur</button></label>
          <label className="grid gap-1 text-xs text-white/65">Saturation <output className="text-right text-white/85">{v2?.surface?.saturationPct ?? 100}%</output><input aria-label="Surface saturation" type="range" min="0" max="250" step="5" value={v2?.surface?.saturationPct ?? 100} onChange={(event) => updateV2Field("surface", "saturationPct", Number(event.target.value))} /><button type="button" className="justify-self-start text-[.7rem] text-cyan-100/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={() => updateV2Field("surface", "saturationPct", 100)}>Reset saturation</button></label>
          <label className="grid gap-1 text-xs text-white/65">Surface tint<select aria-label="Surface tint" className="min-h-10 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white" value={v2?.surface?.tint ?? "inherit"} onChange={(event) => updateV2Field("surface", "tint", event.target.value === "inherit" ? undefined : event.target.value)}><option value="inherit">Inherit current preset</option><option value="#FFFFFF">Soft white</option><option value="#D8E9FF">Ocean blue</option><option value="#0B2239">Deep ocean</option><option value="#111827">Graphite</option></select></label>
          <label className="grid gap-1 text-xs text-white/65">Border opacity <output className="text-right text-white/85">{Math.round((v2?.surface?.borderOpacity ?? 0) * 100)}%</output><input aria-label="Surface border opacity" type="range" min="0" max="1" step="0.05" value={v2?.surface?.borderOpacity ?? 0} onChange={(event) => updateV2Field("surface", "borderOpacity", Number(event.target.value))} /><button type="button" className="justify-self-start text-[.7rem] text-cyan-100/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={() => updateV2Field("surface", "borderOpacity", 0)}>Reset border</button></label>
          <label className="grid gap-1 text-xs text-white/65">Highlight strength <output className="text-right text-white/85">{Math.round((v2?.surface?.highlightOpacity ?? 0) * 100)}%</output><input aria-label="Surface highlight opacity" type="range" min="0" max="1" step="0.05" value={v2?.surface?.highlightOpacity ?? 0} onChange={(event) => updateV2Field("surface", "highlightOpacity", Number(event.target.value))} /><button type="button" className="justify-self-start text-[.7rem] text-cyan-100/70 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" onClick={() => updateV2Field("surface", "highlightOpacity", 0)}>Reset highlight</button></label>
        </fieldset>
        {!v2Enabled && <p className="mt-3 text-xs text-white/45">Enable the Ocean Glass v2 preview to adjust independent opacity, optics and geometry. Existing legacy settings are preserved.</p>}
      </section>
      <section aria-label="Existing local preference import" className="mt-4 rounded-xl border border-white/10 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-white/80">Import from this browser</h3><p className="mt-1 text-xs text-white/45">Reviews the existing Display Studio `reader-preferences` record. Nothing is imported or uploaded until you confirm.</p></div><button type="button" disabled={!loaded} onClick={reviewImport} className="min-h-10 rounded-full border border-white/15 px-4 text-xs text-white/75 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-40">Review local preferences</button></div>
        {preparedImport && <div className="mt-3 rounded-lg bg-black/15 p-3" aria-live="polite"><p className="text-xs font-medium text-white/75">Source: this browser · format v{preparedImport.version ?? "unknown"} · {preparedImport.status}</p>{preparedImport.configuration && <p className="mt-1 text-xs text-white/55">Proposed: {preparedImport.configuration.presetId ?? "legacy preset"}; {preparedImport.configuration.compatibility?.legacy?.glassLevel === undefined ? "existing glass level unavailable" : `glass ${Math.round(preparedImport.configuration.compatibility.legacy.glassLevel * 100)}%`}; reduced motion {preparedImport.configuration.motion?.reducedMotion === undefined ? "unchanged" : String(preparedImport.configuration.motion.reducedMotion)}; reduced transparency {preparedImport.reduceTransparency === undefined ? "unchanged" : String(preparedImport.reduceTransparency)}.</p>}{preparedImport.issues.map((issue) => <p key={`${issue.field}-${issue.reason}`} role="alert" className="mt-1 text-xs text-amber-200">{issue.field}: {issue.reason}</p>)}<div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={preparedImport.status !== "ready"} onClick={confirmImport} className="min-h-9 rounded-full bg-cyan-100/15 px-3 text-xs font-semibold text-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-40">Import to unsaved preview</button><button type="button" onClick={() => setPreparedImport(null)} className="min-h-9 rounded-full border border-white/15 px-3 text-xs text-white/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">Cancel import</button></div></div>}
      </section>
      <section aria-label="Ocean Glass compatibility comparison" className="mt-5 grid gap-3 md:grid-cols-3">
        <div>
          <h3 className="mb-2 text-xs font-semibold text-white/75">Existing legacy compatibility</h3>
          <CrispusGlassSurface appearance={legacyPreviewAppearance} className="rounded-2xl p-4" style={{ minHeight: 112, background: "color-mix(in srgb, var(--surface, white) 18%, transparent)", border: "1px solid rgba(255,255,255,.18)" }}>
            <p className="text-sm font-semibold">Existing appearance behavior</p>
            <p className="mt-1 text-xs text-white/65">Stored glass intensity remains optical input. Its effective surface alpha has not been measured or reinterpreted.</p>
          </CrispusGlassSurface>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold text-white/75">Ocean Glass · version 2 reference</h3>
          <CrispusGlassSurface appearance={referenceAppearance} className="rounded-2xl p-4" style={{ minHeight: 112, background: "color-mix(in srgb, var(--surface, white) 18%, transparent)", border: "1px solid rgba(255,255,255,.18)" }}>
            <p className="text-sm font-semibold">45% surface opacity · 26px radius</p>
            <p className="mt-1 text-xs text-white/65">Refraction is unspecified. This comparison is preview-only and does not save or publish the reference.</p>
          </CrispusGlassSurface>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold text-white/75">Your adjusted preview</h3>
          <CrispusGlassSurface appearance={appearance!.resolvedAppearance} className="rounded-2xl" style={{ minHeight: 112, padding: `${appearance!.resolvedAppearance.geometry.spacingPx}px`, background: "color-mix(in srgb, var(--surface, white) 18%, transparent)", border: "1px solid rgba(255,255,255,.18)" }}>
            <p className="text-sm font-semibold">{v2Enabled ? "Version 2 appearance" : "Legacy-compatible appearance"}</p>
            <p className="mt-1 text-xs text-white/65">{dirty ? "Unsaved preview; cancel restores the last applied local value." : "Current effective appearance for this scope."}</p>
          </CrispusGlassSurface>
        </div>
      </section>
      <p className="mt-3 text-xs text-white/45">Global defaults: {globalState === "available" ? "loaded from Display Studio" : globalState === "loading" ? "loading" : "unavailable; using built-in defaults"}. Preference state: {loaded ? syncState.kind.replaceAll("-", " ") : "loading local scope"}.</p>
      {storageError && <p role="alert" className="mt-2 text-xs text-rose-100">{storageError}</p>}{feedback && <p role="status" className="mt-2 text-xs text-emerald-100">{feedback}</p>}
      {conflict && <div role="alert" className="mt-3 rounded-xl border border-amber-300/40 p-3 text-sm text-amber-100">
        <p>This appearance was changed in another tab. Choose which preview to keep.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => onResolveConflict(false)} className="min-h-10 rounded-full border border-current px-3 text-xs">Load latest</button>
          <button type="button" onClick={() => onResolveConflict(true)} className="min-h-10 rounded-full border border-current px-3 text-xs">Keep my preview</button>
        </div>
      </div>}
      <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={onApply} disabled={!loaded || !dirty || conflict} className="min-h-10 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-black disabled:opacity-40">Apply on this device</button><button type="button" onClick={onCancel} disabled={!loaded || !dirty} className="min-h-10 rounded-full border border-white/15 px-4 text-xs text-white/65 disabled:opacity-40">Cancel preview</button><button type="button" onClick={onReset} disabled={!loaded || override.mode === "inherit"} className="min-h-10 rounded-full border border-white/15 px-4 text-xs text-white/65 disabled:opacity-40">Reset this context</button></div>
    </details>
  </section>;
  if (appearance?.resolvedAppearance) return <CrispusGlassSurface appearance={appearance.resolvedAppearance} className="mx-auto mb-6 w-full max-w-7xl" style={surfaceStyle}>{panel}</CrispusGlassSurface>;
  if (appearance?.reduceTransparency) return <div className="mx-auto mb-6 w-full max-w-7xl" style={surfaceStyle}>{panel}</div>;
  return <CrispusGlassSurface appearance={resolveAppearance([createLegacyAppearanceLayer({ source: "context", scope, glassLevel: appearance?.glass.glass ?? 0.72, frostLevel: appearance?.glass.frost ?? 0, transparency: appearance?.glass.transparency ?? 0.72, reflectionLevel: appearance?.glass.reflection ?? 0.65, depth: appearance?.glass.depth ?? 0.65, radiusPx: radius })], { capability: { supportsOpticalRendering: true } }).configuration} className="mx-auto mb-6 w-full max-w-7xl" style={surfaceStyle}>{panel}</CrispusGlassSurface>;
}
