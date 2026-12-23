"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useReader } from "@/components/ui/ReaderProvider";
import { LensGlass } from "@/components/ui/LensGlass";
import { usePersonalAppearanceScope } from "@/components/appearance/PersonalAppearanceProvider";
import { contextualAtmosphere, defaultGreetingPreferences, greetingPreferenceStorageKey, isExamFocusActive, resolveContextualGreeting, validTimezone, type GreetingBand, type GreetingPreferences, type VerifiedOccasion } from "@/lib/contextual-personalization";
import { calendarGreetingKinds, configuredGreetingOccasions } from "@/lib/contextual-calendar-occasions";
import { calendarGreetingOccasions } from "@/lib/contextual-calendar-occasions";
import type { WorkspaceCalendarEvent } from "@/lib/personal-workspace-calendar-core";
import type { WelcomePageContent } from "@/lib/welcome-page";
import { supportedPersonalizationLocale, type PersonalizationKey, type PersonalizationLocale } from "@/lib/personalization-locales";
import { writePersonalizationLocaleCookie } from "@/lib/personalization-locale-cookie";
import { usePersonalizationText } from "./usePersonalizationText";
import { GreetingMessageLibrary } from "./GreetingMessageLibrary";
import { readGreetingMessageOverrides } from "@/lib/greeting-message-library";
type StudioSettings = WelcomePageContent["contextualGreetings"];

const bands: GreetingBand[] = ["night", "morning", "afternoon", "evening", "late"];
const sourceSelections: Array<{ kind: NonNullable<GreetingPreferences["enabledKinds"]>[number]; label: PersonalizationKey }> = [
  { kind: "exam-preparation", label: "sourceExams" },
  { kind: "exam-day", label: "sourceExamDay" },
  { kind: "exam-follow-up", label: "sourceFollowup" },
  { kind: "tasks", label: "sourceTasks" },
  { kind: "projects", label: "sourceProjects" },
  { kind: "workspace-reminders", label: "sourceReminders" },
  { kind: "achievement", label: "sourceAchievements" },
  { kind: "appointment", label: "sourceAppointments" },
];
const defaults: GreetingPreferences = { ...defaultGreetingPreferences, automatic: true };
const key = greetingPreferenceStorageKey;
function read(id: string): GreetingPreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(key(id)) || "null");
    if (!raw || typeof raw !== "object") return { ...defaults };
    return { automatic: typeof raw.automatic === "boolean" ? raw.automatic : true, locale: supportedPersonalizationLocale(typeof raw.locale === "string" ? raw.locale : undefined),
      useName: raw.useName !== false, atmosphere: typeof raw.atmosphere === "boolean" ? raw.atmosphere : undefined, examFocus: raw.examFocus === true,
      timezone: validTimezone(typeof raw.timezone === "string" ? raw.timezone : undefined),
      override: typeof raw.override === "string" ? raw.override.slice(0, 120) : "",
      messages: Object.fromEntries(bands.filter(b => typeof raw.messages?.[b] === "string").map(b => [b, raw.messages[b].slice(0, 120)])),
      occasionMessages: readGreetingMessageOverrides(raw.occasionMessages),
      enabledEvents: Array.isArray(raw.enabledEvents) ? raw.enabledEvents.filter((v: unknown) => typeof v === "string") : [],
      enabledKinds: Array.isArray(raw.enabledKinds) ? calendarGreetingKinds.filter(k => raw.enabledKinds.includes(k)) : [],
      configuredOccasions: Array.isArray(raw.configuredOccasions) ? raw.configuredOccasions.filter((o: Record<string, unknown>) => o && typeof o.id === "string" && typeof o.date === "string" && typeof o.message === "string" && typeof o.enabled === "boolean" && ["birthday", "anniversary", "holiday", "custom", "achievement", "appointment", "rest"].includes(String(o.kind))).slice(0, 50) : [] };
  } catch { return { ...defaults }; }
}
function useGreeting(id: string) {
  const [state, setState] = useState<{ id: string; prefs: GreetingPreferences; now: Date; zone?: string } | null>(null);
  useEffect(() => {
    const refresh = () => setState({ id, prefs: read(id), now: new Date(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("crispus-greetings-changed", refresh);
    window.addEventListener("storage", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); window.removeEventListener("crispus-greetings-changed", refresh); window.removeEventListener("storage", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [id]);
  return state?.id === id ? state : null;
}
export function useAccountGreetingPreferences(id: string) { return useGreeting(id)?.prefs; }
function useContextOccasions(accountId: string, sources: string, now?: Date, timezone?: string) {
  const [state, setState] = useState<{ id: string; sources: string; events: WorkspaceCalendarEvent[]; unavailable: string[]; status: "ready" | "error" } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!sources) return;
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch("/api/dashboard/workspace/intelligence/context-events?sources=" + encodeURIComponent(sources), { credentials: "same-origin", cache: "no-store", signal: controller.signal });
        const result = await response.json() as { success?: boolean; events?: WorkspaceCalendarEvent[]; unavailableSources?: unknown };
        if (!response.ok || !result.success || !Array.isArray(result.events)) throw new Error("Context unavailable");
        const unavailable = Array.isArray(result.unavailableSources) ? result.unavailableSources.filter((source): source is string => typeof source === "string") : [];
        if (!controller.signal.aborted) setState({ id: accountId, sources, events: result.events, unavailable, status: "ready" });
      } catch {
        if (!controller.signal.aborted) setState({ id: accountId, sources, events: [], unavailable: [], status: "error" });
      } finally { loading = false; }
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [accountId, sources, attempt]);
  const retry = () => { setState(null); setAttempt(value => value + 1); };
  return sources && now && state?.id === accountId && state.sources === sources
    ? { events: state.events.map(event => ({ ...event, timezone: timezone ?? event.timezone })), now, status: state.status, unavailable: state.unavailable, retry }
    : null;
}
export function GreetingAtmosphere({ accountId, savedTimezone, studio, previewEnabled }: { accountId: string; savedTimezone?: string | null; studio?: StudioSettings; previewEnabled?: boolean }) {
  const state = useGreeting(accountId);
  const systemReducedMotion = useReducedMotion();
  const reader = useReader();
  const appearance = usePersonalAppearanceScope();
  if (!state || !(previewEnabled ?? state.prefs.atmosphere ?? studio?.atmosphere ?? false) || reader.preferences.reduceTransparency || reader.preferences.highContrast || appearance?.reduceTransparency || appearance?.highContrast) return null;
  const { band } = resolveContextualGreeting({ now: state.now, preferences: state.prefs, savedTimezone, browserTimezone: state.zone, studioAtmosphereDefault: studio?.atmosphere });
  if (!band) return null;
  const position = band === "morning" ? "top left" : band === "afternoon" ? "top right" : band === "evening" ? "bottom right" : "bottom left";
  const reduceMotion = Boolean(systemReducedMotion || reader.preferences.reduceMotion || appearance?.resolvedAppearance.motion.reducedMotion || appearance?.resolvedAppearance.motion.enabled === false);
  return <motion.div key={band} aria-hidden="true" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={reduceMotion ? { duration: 0 } : { duration: 0.7, ease: "easeOut" }} className="pointer-events-none absolute inset-0 motion-reduce:transition-none" style={{ background: `radial-gradient(ellipse at ${position}, color-mix(in srgb, currentColor 8%, transparent), transparent 65%)` }} />;
}
export function DashboardAtmosphereStudio({ accountId, savedTimezone, studio, initialLocale = "en", browserLocale = initialLocale }: { accountId: string; savedTimezone?: string | null; studio?: StudioSettings; initialLocale?: PersonalizationLocale; browserLocale?: PersonalizationLocale }) {
  const state = useGreeting(accountId);
  const locale = state ? state.prefs.locale ?? browserLocale : initialLocale;
  const t = usePersonalizationText(locale);
  const [draft, setDraft] = useState<"inherit" | "on" | "off" | null>(null);
  const [notice, setNotice] = useState("");
  const choice = draft ?? (state?.prefs.atmosphere === true ? "on" : state?.prefs.atmosphere === false ? "off" : "inherit");
  const enabled = choice === "inherit" ? studio?.atmosphere ?? false : choice === "on";
  const save = () => {
    try {
      const prefs = read(accountId);
      if (choice === "inherit") delete prefs.atmosphere;
      else prefs.atmosphere = choice === "on";
      localStorage.setItem(key(accountId), JSON.stringify(prefs));
      setDraft(null); setNotice(t("saved"));
      window.dispatchEvent(new Event("crispus-greetings-changed"));
    } catch { setNotice(t("atmosphereSaveError")); }
  };
  return <section lang={locale} className="space-y-4">
    <h2 className="text-xl font-semibold">{t("dashboardAtmosphere")}</h2>
    <p className="text-sm text-[var(--text-muted)]">{t("atmosphereHelp")}</p>
    <LensGlass className="relative overflow-hidden rounded-3xl p-8" useResolvedAppearance>
      <GreetingAtmosphere accountId={accountId} savedTimezone={savedTimezone} studio={studio} previewEnabled={enabled} />
      <p className="relative text-lg font-semibold">{t("dashboardPreview")}</p>
    </LensGlass>
    <label className="block text-sm">{t("atmospherePreference")}
      <select className="mt-1 block rounded-lg border border-current/25 bg-transparent p-2" value={choice} onChange={event => { setDraft(event.target.value as typeof choice); setNotice(""); }}>
        <option value="inherit">{t("studioDefault")}</option><option value="on">{t("on")}</option><option value="off">{t("off")}</option>
      </select>
    </label>
    <div className="flex gap-3"><button type="button" disabled={!state || draft === null} onClick={save} className="rounded-full border border-current/25 px-4 py-2 disabled:opacity-50">{t("apply")}</button>
      <button type="button" onClick={() => { setDraft(null); setNotice(""); }} className="rounded-full border border-current/25 px-4 py-2">{t("cancel")}</button></div>
    <p role="status" className="text-sm">{notice}</p>
    <p className="text-xs text-[var(--text-muted)]">{t("atmosphereLocal")}</p>
  </section>;
}
export function ContextualGreeting({ accountId, name, savedTimezone, studio, occasions = [], initialLocale = "en", browserLocale = initialLocale }: { accountId: string; name?: string | null; savedTimezone?: string | null; studio?: StudioSettings; occasions?: VerifiedOccasion[]; initialLocale?: PersonalizationLocale; browserLocale?: PersonalizationLocale }) {
  const state = useGreeting(accountId);
  const locale = state ? state.prefs.locale ?? browserLocale : initialLocale;
  const t = usePersonalizationText(locale);
  const reader = useReader();
  const appearance = usePersonalAppearanceScope();
  const kinds = state?.prefs.enabledKinds ?? [];
  const contextEnabled = Boolean(state?.prefs.automatic && studio?.automatic !== false && !state?.prefs.override?.trim());
  const sources = contextEnabled ? [
    kinds.some(kind => kind === "exam-preparation" || kind === "exam-day" || kind === "exam-follow-up") ? "exams" : "",
    kinds.includes("achievement") ? "achievements" : "", kinds.includes("appointment") ? "appointments" : "",
    kinds.includes("tasks") ? "tasks" : "", kinds.includes("projects") ? "projects" : "",
    kinds.includes("workspace-reminders") ? "reminders" : "",
  ].filter(Boolean).join(",") : "";
  const zone = validTimezone(state?.prefs.timezone) ?? validTimezone(savedTimezone ?? undefined) ?? state?.zone;
  const context = useContextOccasions(accountId, sources, state?.now, zone);
  if (!state) return <span lang={locale}>{name ? t("named", { message: t("welcome"), name }) : t("welcome")}.</span>;
  const configured = configuredGreetingOccasions(state.prefs, zone, state.now);
  const events = context ? calendarGreetingOccasions(context.events, context.now, kinds) : [];
  const preferences = { ...state.prefs, automatic: state.prefs.automatic && studio?.automatic !== false, enabledEvents: [...state.prefs.enabledEvents, ...configured.map((item) => item.id), ...events.map(item => item.id)] };
  const result = resolveContextualGreeting({ now: state.now, preferences, name, savedTimezone, studioMessages: studio?.messages, studioAtmosphereDefault: studio?.atmosphere, browserTimezone: state.zone, occasions: [...occasions, ...configured, ...events], translate: t });
  const allowTint = !reader.preferences.reduceTransparency && !reader.preferences.highContrast && !appearance?.reduceTransparency && !appearance?.highContrast;
  const examFocus = allowTint && isExamFocusActive(state.prefs.examFocus, result.event);
  const contextAtmosphere = allowTint ? contextualAtmosphere(state.prefs.atmosphere ?? studio?.atmosphere, result.event) : undefined;
  return <span lang={locale} data-exam-focus={examFocus ? "true" : undefined} data-context-atmosphere={contextAtmosphere}>{result.message}{/[.!?…]$/.test(result.message.trim()) ? "" : "."}{result.atmosphere && <span aria-hidden="true" className="ml-2 inline-block rounded-full border border-current/20 px-2 py-1 align-middle text-xs font-medium tracking-normal motion-reduce:transition-none" style={{ background: `color-mix(in srgb, currentColor ${result.atmosphere === "morning" ? 9 : 5}%, transparent)` }}>{t(`bandLabel.${result.atmosphere}`)}</span>}{result.event && <span className="mt-2 block text-sm font-normal tracking-normal text-[var(--text-muted)]">{result.event.kind === "exam-preparation" || result.event.kind === "exam-day" ? <Link className="underline underline-offset-4 focus-visible:outline-2" href="/dashboard/workspace/academics">{t("review")}</Link> : t("enabledOccasions")}</span>}{context && (context.status === "error" || context.unavailable.length > 0) && <span role="status" className="mt-2 block text-sm font-normal tracking-normal text-[var(--text-muted)]">{context.status === "error" ? (locale === "sw" ? "Vyanzo vya salamu havikuweza kupakiwa." : "Greeting sources could not be loaded.") : (locale === "sw" ? "Baadhi ya vyanzo vya salamu vimezimwa." : "Some selected greeting sources are turned off.")} {context.status === "error" ? <button type="button" onClick={context.retry} className="underline underline-offset-4">{locale === "sw" ? "Jaribu tena" : "Retry"}</button> : <Link href="/dashboard#greeting-preferences" className="underline underline-offset-4">{locale === "sw" ? "Kagua mapendeleo" : "Review preferences"}</Link>}</span>}</span>;
}
export function GreetingSettings({ accountId, name, savedTimezone, studio, occasions = [], initialLocale = "en", browserLocale = initialLocale }: { accountId: string; name?: string | null; savedTimezone?: string | null; studio?: StudioSettings; occasions?: VerifiedOccasion[]; initialLocale?: PersonalizationLocale; browserLocale?: PersonalizationLocale }) {
  const state = useGreeting(accountId);
  const [draft, setDraft] = useState<GreetingPreferences | null>(null);
  const [notice, setNotice] = useState("");
  const [occasionDate, setOccasionDate] = useState("");
  const [occasionMessage, setOccasionMessage] = useState("");
  const [restStart, setRestStart] = useState("");
  const [restEnd, setRestEnd] = useState("");
  const [occasionKind, setOccasionKind] = useState<"birthday" | "anniversary" | "holiday" | "custom" | "achievement" | "appointment" | "rest">("custom");
  const locale = draft ? draft.locale ?? browserLocale : state ? state.prefs.locale ?? browserLocale : initialLocale;
  const t = usePersonalizationText(locale);
  const save = (prefs: GreetingPreferences) => {
    if (prefs.timezone && !validTimezone(prefs.timezone)) { setNotice(t("invalidTimezone")); return; }
    try { localStorage.setItem(key(accountId), JSON.stringify(prefs)); writePersonalizationLocaleCookie(accountId, prefs.locale); setDraft(null); setNotice(t("saved")); window.dispatchEvent(new Event("crispus-greetings-changed")); }
    catch { setNotice(t("storageError")); }
  };
  const prefs = draft ?? state?.prefs ?? defaults;
  const update = (patch: Partial<GreetingPreferences>) => setDraft({ ...prefs, ...patch });
  const occasionTimezone = validTimezone(prefs.timezone) ?? validTimezone(savedTimezone ?? undefined) ?? state?.zone;
  const previewOccasions = configuredGreetingOccasions(prefs, occasionTimezone, state?.now);
  const preview = resolveContextualGreeting({ now: state?.now ?? new Date(0), preferences: { ...prefs, automatic: prefs.automatic && studio?.automatic !== false, enabledEvents: [...prefs.enabledEvents, ...previewOccasions.map(item => item.id)] }, name, savedTimezone, studioMessages: studio?.messages, studioAtmosphereDefault: studio?.atmosphere, browserTimezone: state?.zone, occasions: [...occasions, ...previewOccasions], translate: t });
  return <details lang={locale} id="greeting-preferences" className="my-3 rounded-2xl border border-current/15 p-3 text-sm">
    <summary className="cursor-pointer font-medium">{t("preferences")}</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label>{t("language")}<select className="block w-full rounded border border-current/25 p-2" value={prefs.locale ?? ""} onChange={e => update({ locale: supportedPersonalizationLocale(e.target.value) })}><option value="">{t("languageBrowser")}</option><option value="en">English</option><option value="sw">Kiswahili</option></select></label>
      <label><input type="checkbox" checked={prefs.automatic} onChange={e => update({ automatic: e.target.checked })} /> {t("automatic")}</label>
      <label><input type="checkbox" checked={prefs.useName} onChange={e => update({ useName: e.target.checked })} /> {t("includeName")}</label>
      <label>{t("timezone")}<input className="block w-full rounded border border-current/25 p-2" value={prefs.timezone ?? ""} onChange={e => update({ timezone: e.target.value })} /></label>
      <label>{t("override")}<input className="block w-full rounded border border-current/25 p-2" maxLength={120} value={prefs.override ?? ""} onChange={e => update({ override: e.target.value })} /></label>
      {bands.map(b => <label key={b}>{t(`bandLabel.${b}`)}<input className="block w-full rounded border border-current/25 p-2" maxLength={120} placeholder={t(`band.${b}`)} value={prefs.messages?.[b] ?? ""} onChange={e => update({ messages: { ...prefs.messages, [b]: e.target.value } })} /></label>)}
      {occasions.filter(o => o.verified).map(o => <label key={o.id}><input type="checkbox" checked={prefs.enabledEvents.includes(o.id)} onChange={e => update({ enabledEvents: e.target.checked ? [...prefs.enabledEvents, o.id] : prefs.enabledEvents.filter(id => id !== o.id) })} /> {o.message}</label>)}
      <label><input type="checkbox" checked={prefs.atmosphere ?? studio?.atmosphere ?? false} onChange={e => update({ atmosphere: e.target.checked })} /> Time-responsive atmosphere</label>
      <label><input type="checkbox" checked={prefs.examFocus === true} onChange={e => update({ examFocus: e.target.checked })} /> {t("examFocus")}</label>
      {sourceSelections.map(({ kind, label }) => <label key={kind}><input type="checkbox" checked={prefs.enabledKinds?.includes(kind) ?? false} onChange={e => update({ enabledKinds: e.target.checked ? [...(prefs.enabledKinds ?? []), kind] : prefs.enabledKinds?.filter(k => k !== kind) })} /> {t(label)}</label>)}
    </div>
    <p className="mt-3">{t("preview")}: {preview.message}</p><p className="text-xs opacity-70">{t("sourceHelp")}</p>
    <Link className="inline-block text-sm underline underline-offset-4" href="/dashboard/display-studio/atmosphere">{t("adjustAtmosphere")}</Link>
    <GreetingMessageLibrary locale={locale} preferences={prefs} onChange={update} />
    <fieldset className="mt-3 space-y-2"><legend>{t("occasions")}</legend><p className="text-xs opacity-70">{t("occasionHelp")}</p>
      <select aria-label={t("occasionType")} value={occasionKind} onChange={e => setOccasionKind(e.target.value as typeof occasionKind)}>{(["custom", "birthday", "anniversary", "holiday", "achievement", "appointment", "rest"] as const).map(k => <option key={k} value={k}>{t(`${k}Kind`)}</option>)}</select>
      <input aria-label={t("occasionDate")} type="date" value={occasionDate} onChange={e => setOccasionDate(e.target.value)} />
      {occasionKind === "rest" && <div className="flex flex-wrap gap-3"><label>{t("restStart")} <input type="time" value={restStart} onChange={e => setRestStart(e.target.value)} /></label>
        <label>{t("restEnd")} <input type="time" value={restEnd} onChange={e => setRestEnd(e.target.value)} /></label></div>}
      <input aria-label={t("occasionGreeting")} maxLength={120} value={occasionMessage} onChange={e => setOccasionMessage(e.target.value)} />
      <button type="button" disabled={!occasionDate || !occasionMessage.trim()} onClick={() => {
        const occasion = { id: crypto.randomUUID(), kind: occasionKind, date: occasionDate, message: occasionMessage.trim(), enabled: true,
          ...(occasionKind === "rest" ? { startTime: restStart, endTime: restEnd } : {}) };
        if (!configuredGreetingOccasions({ ...prefs, configuredOccasions: [occasion] }, occasionTimezone).length || (occasionKind === "rest" && (!restStart || !restEnd))) {
          setNotice(t("invalidOccasion")); return;
        }
        update({ configuredOccasions: [...(prefs.configuredOccasions ?? []), occasion] });
        setOccasionDate(""); setOccasionMessage(""); setRestStart(""); setRestEnd(""); setNotice("");
      }}>{t("addOccasion")}</button>
      {(prefs.configuredOccasions ?? []).map(o => <label className="block" key={o.id}><input type="checkbox" checked={o.enabled} onChange={e => update({ configuredOccasions: prefs.configuredOccasions?.map(item => item.id === o.id ? { ...item, enabled: e.target.checked } : item) })} /> {o.date} · {o.message}</label>)}
    </fieldset>
    <div className="mt-3 flex gap-3"><button type="button" onClick={() => save(prefs)}>{t("apply")}</button><button type="button" onClick={() => { setDraft(null); save({ ...defaults }); }}>{t("reset")}</button><button type="button" onClick={() => setDraft(null)}>{t("cancel")}</button></div>
    <p role="status">{notice}</p><p className="opacity-70">{t("localOnly")} {t("dismissalHelp")}</p>
  </details>;
}
