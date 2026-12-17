"use client";

import { useState } from "react";
import { useReducedMotion } from "framer-motion";
import { APPEARANCE_PRESETS, PERFORMANCE_PROFILES, resolveAppearanceEffects, type PerformanceProfile } from "@/lib/product/appearance";
import styles from "./TemplateGallery.module.css";
import { decideAppearanceRecommendation, recommendAppearance, type RecommendationDecision } from "@/lib/product/appearance-recommendations";

export function AppearancePreview() {
  const [presetId, setPresetId] = useState("ocean-glass");
  const [profile, setProfile] = useState<PerformanceProfile>("balanced");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [reducedTransparency, setReducedTransparency] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [glassOpacity, setGlassOpacity] = useState(45);
  const [typeStyle, setTypeStyle] = useState<"system" | "serif" | "mono">("system");
  const systemReducedMotion = useReducedMotion();
  const preset = APPEARANCE_PRESETS.find((item) => item.id === presetId) ?? APPEARANCE_PRESETS[0];
  const effects = resolveAppearanceEffects(profile, { reducedMotion: reducedMotion || systemReducedMotion === true, reducedTransparency, highContrast });
  const recommendation = recommendAppearance({ currentPresetId: presetId, currentPresetName: preset.name, performanceProfile: profile, reducedMotion, reducedTransparency, highContrast });
  const [recommendationState, setRecommendationState] = useState<RecommendationDecision>("pending");
  const [feedback, setFeedback] = useState("");
  return (
    <section className={styles.gallery} aria-labelledby="appearance-preview-title">
      <p className={styles.eyebrow}>Design preview</p>
      <h3 id="appearance-preview-title" className={styles.title}>Ten appearance presets</h3>
      <p className={styles.description}>Preset and performance choices preview here only. Account preferences still use the existing settings contract.</p>
      <div className={styles.grid}>
        {APPEARANCE_PRESETS.map((item) => <button key={item.id} type="button" aria-pressed={item.id === presetId} className={styles.card} onClick={() => setPresetId(item.id)} style={{ textAlign: "left", cursor: "pointer", color: "inherit" }}>
          <span style={{ display: "block", height: 44, background: `linear-gradient(120deg, ${item.colors.primary}, ${item.colors.secondary})`, borderBottom: `3px solid ${item.colors.accent}` }} />
          <span style={{ display: "block", padding: 10, fontWeight: 650, fontSize: 13 }}>{item.name}</span>
        </button>)}
      </div>
      <label style={{ display: "grid", gap: 8, marginTop: 14, maxWidth: 360, color: "rgba(255,255,255,.72)", fontSize: 13 }}>
        Performance preview
        <select value={profile} onChange={(event) => { setProfile(event.target.value as PerformanceProfile); setRecommendationState("pending"); setFeedback(""); }} className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-2.5 text-sm text-white">
          {(Object.keys(PERFORMANCE_PROFILES) as PerformanceProfile[]).map((key) => <option key={key} value={key}>{key[0].toUpperCase() + key.slice(1)}</option>)}
        </select>
      </label>
      <label style={{ display: "grid", gap: 8, marginTop: 14, maxWidth: 360, color: "rgba(255,255,255,.72)", fontSize: 13 }}>
        Glass opacity: {glassOpacity}%
        <input aria-label="Glass opacity" type="range" min="0" max="90" step="5" value={glassOpacity} onChange={(event) => setGlassOpacity(Number(event.target.value))} />
      </label>
      <label style={{ display: "grid", gap: 8, marginTop: 14, maxWidth: 360, color: "rgba(255,255,255,.72)", fontSize: 13 }}>
        Typography preview
        <select value={typeStyle} onChange={(event) => setTypeStyle(event.target.value as typeof typeStyle)} className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-2.5 text-sm text-white">
          <option value="system">System sans</option><option value="serif">Editorial serif</option><option value="mono">Technical mono</option>
        </select>
      </label>
      <fieldset style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 12, color: "rgba(255,255,255,.72)", fontSize: 12 }}>
        <legend>Accessibility preview</legend>
        <label><input type="checkbox" checked={reducedMotion} onChange={(event) => { setReducedMotion(event.target.checked); setRecommendationState("pending"); setFeedback(""); }} /> Reduced motion</label>
        <label><input type="checkbox" checked={reducedTransparency} onChange={(event) => { setReducedTransparency(event.target.checked); setRecommendationState("pending"); setFeedback(""); }} /> Reduced transparency</label>
        <label><input type="checkbox" checked={highContrast} onChange={(event) => { setHighContrast(event.target.checked); setRecommendationState("pending"); setFeedback(""); }} /> High contrast</label>
      </fieldset>
      {recommendation && recommendationState === "pending" && <div className="mt-3 rounded-xl border border-[#85cde6]/25 bg-[#85cde6]/[.06] p-3 text-sm text-white/80"><p className="font-medium">Deterministic suggestion: {recommendation.preview}</p><p className="mt-1">{recommendation.reason}</p><div className="mt-2 flex gap-2"><button type="button" onClick={() => { setProfile(recommendation.proposedChange.performanceProfile); setRecommendationState(decideAppearanceRecommendation("pending", "apply")); setFeedback("Suggestion applied to this preview only."); }} className="rounded-lg border border-white/20 px-3 py-1.5">Apply to preview</button><button type="button" onClick={() => { setRecommendationState(decideAppearanceRecommendation("pending", "reject")); setFeedback("Suggestion dismissed."); }} className="rounded-lg border border-white/20 px-3 py-1.5">Dismiss</button></div></div>}
      {feedback && <p role="status" className="mt-2 text-xs text-white/60">{feedback}</p>}
      <div className={effects.decorativeMotion ? styles.previewMotion : undefined} aria-live="polite" style={{ marginTop: 12, border: `1px solid ${preset.colors.accent}66`, borderRadius: preset.radius, backgroundColor: preset.colors.background, backgroundImage: `linear-gradient(120deg, ${preset.colors.primary}99, ${preset.colors.secondary}66)`, backgroundBlendMode: "screen", color: preset.colors.foreground, padding: 16, boxShadow: `inset 0 1px 0 ${preset.colors.accent}55`, backdropFilter: `blur(${effects.blurPx}px)`, WebkitBackdropFilter: `blur(${effects.blurPx}px)`, opacity: highContrast ? 1 : 0.55 + glassOpacity / 200, transitionDuration: `${effects.transitionMs}ms`, fontFamily: typeStyle === "serif" ? "Georgia, serif" : typeStyle === "mono" ? "ui-monospace, monospace" : "system-ui, sans-serif" }}>
        <p style={{ margin: 0, color: preset.colors.accent, fontSize: 11, textTransform: "uppercase", letterSpacing: ".14em" }}>{preset.name} · {profile}</p>
        <strong style={{ display: "block", marginTop: 7 }}>Glass surface sample</strong>
        <span style={{ display: "block", marginTop: 4, opacity: .9, fontSize: 12 }}>{preset.description} Blur: {effects.blurPx}px · radius: {preset.radius}px · reflections: {effects.reflections ? "on" : "off"} · motion: {effects.decorativeMotion ? "on" : "off"}. Visual preview only.</span>
      </div>
    </section>
  );
}
