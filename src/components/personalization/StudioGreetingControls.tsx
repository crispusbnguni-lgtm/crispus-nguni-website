"use client";
import { useState } from "react";
import { resolveContextualGreeting, defaultGreetingPreferences, type GreetingBand } from "@/lib/contextual-personalization";
import type { WelcomePageContent } from "@/lib/welcome-page";
import type { PersonalizationLocale } from "@/lib/personalization-locales";
import { usePersonalizationText } from "./usePersonalizationText";

type Settings = NonNullable<WelcomePageContent["contextualGreetings"]>;
const bands: GreetingBand[] = ["night", "morning", "afternoon", "evening", "late"];
export function StudioGreetingControls({ value, onChange }: { value?: Settings; onChange: (value: Settings) => void }) {
  const settings = value ?? { automatic: true, messages: {} };
  const [hour, setHour] = useState(9);
  const [locale, setLocale] = useState<PersonalizationLocale>("en");
  const t = usePersonalizationText(locale);
  const preview = resolveContextualGreeting({ now: new Date(Date.UTC(2026, 0, 1, hour)), browserTimezone: "UTC",
    preferences: { ...defaultGreetingPreferences, automatic: settings.automatic, useName: false, messages: settings.messages }, translate: t });
  return <fieldset lang={locale} className="space-y-3 rounded-xl border border-white/15 p-4">
    <legend className="px-2 font-semibold">{t("studioDefaults")}</legend>
    <label className="block">{t("language")} <select value={locale} onChange={e => setLocale(e.target.value as PersonalizationLocale)}><option value="en">English</option><option value="sw">Kiswahili</option></select></label>
    <label className="block"><input type="checkbox" checked={settings.automatic} onChange={e => onChange({ ...settings, automatic: e.target.checked })} /> {t("studioAutomatic")}</label>
    <label className="block"><input type="checkbox" checked={settings.atmosphere ?? false} onChange={e => onChange({ ...settings, atmosphere: e.target.checked })} /> {t("studioAtmosphere")}</label>
    {bands.map(b => <label key={b} className="block text-sm">{t(`bandLabel.${b}`)}<input maxLength={120} className="block w-full rounded border border-white/20 bg-transparent p-2" placeholder={t(`band.${b}`)} value={settings.messages[b] ?? ""} onChange={e => onChange({ ...settings, messages: { ...settings.messages, [b]: e.target.value } })} /></label>)}
    <label className="block">{t("previewHour")}<input type="range" min={0} max={23} value={hour} onChange={e => setHour(Number(e.target.value))} /> {new Intl.NumberFormat(locale).format(hour)}:00</label>
    <p>{t("preview")}: {preview.message}</p><p className="text-sm opacity-75">{t("studioDraft")}</p>
    <button type="button" onClick={() => onChange({ automatic: true, atmosphere: false, messages: {} })}>{t("resetStudio")}</button>
  </fieldset>;
}
