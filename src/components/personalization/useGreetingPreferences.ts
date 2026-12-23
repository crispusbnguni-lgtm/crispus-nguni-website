"use client";
import { useEffect, useState } from "react";
import { defaultGreetingPreferences, greetingPreferenceStorageKey, type GreetingPreferences } from "@/lib/contextual-personalization";
import { parseGreetingPreferences } from "@/lib/greeting-preference-contract";
import { writePersonalizationLocaleCookie } from "@/lib/personalization-locale-cookie";
import type { PersonalizationLocale } from "@/lib/personalization-locales";

const defaults: GreetingPreferences = { ...defaultGreetingPreferences, automatic: true };
const key = greetingPreferenceStorageKey;
function read(id: string): GreetingPreferences {
  try { return parseGreetingPreferences(JSON.parse(localStorage.getItem(key(id)) || "null")) ?? { ...defaults }; }
  catch { return { ...defaults }; }
}

type GreetingState = { id: string; prefs: GreetingPreferences; now: Date; zone?: string; revision: number | null; sync: "loading" | "ready" | "unavailable" };
export function useGreeting(id: string) {
  const [state, setState] = useState<GreetingState | null>(null);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const tick = () => setState(current => current?.id === id ? { ...current, now: new Date() } :
      { id, prefs: read(id), now: new Date(), zone, revision: null, sync: "loading" });
    const load = async () => {
      const request = ++sequence;
      try {
        const response = await fetch("/api/dashboard/greeting-preferences", { credentials: "same-origin", cache: "no-store" });
        const result = await response.json();
        if (!response.ok || !result.success || result.accountId !== id || !Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error("Unavailable");
        const prefs = result.preferences === null ? read(id) : parseGreetingPreferences(result.preferences);
        if (!prefs || (result.revision > 0 && result.preferences === null)) throw new Error("Invalid preferences");
        if (!active || request !== sequence) return;
        if (result.preferences !== null) {
          try { localStorage.setItem(key(id), JSON.stringify(prefs)); } catch { /* Server remains authoritative. */ }
          try { writePersonalizationLocaleCookie(id, prefs.locale); } catch { /* Cookie unavailable. */ }
        }
        setState({ id, prefs, now: new Date(), zone, revision: result.revision, sync: "ready" });
      } catch {
        if (active && request === sequence) setState(current => ({
          id, prefs: current?.id === id ? current.prefs : read(id), now: new Date(), zone, revision: null, sync: "unavailable",
        }));
      }
    };
    tick(); void load();
    const timer = window.setInterval(tick, 15000);
    const reload = () => { void load(); };
    const visibility = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener("crispus-greetings-changed", reload);
    window.addEventListener("storage", reload);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", visibility);
    return () => { active = false; clearInterval(timer); window.removeEventListener("crispus-greetings-changed", reload);
      window.removeEventListener("storage", reload); window.removeEventListener("focus", reload); document.removeEventListener("visibilitychange", visibility); };
  }, [id]);
  return state?.id === id ? state : null;
}

export async function persistGreeting(id: string, revision: number, prefs: GreetingPreferences): Promise<"saved" | "conflict" | "error"> {
  try {
    const response = await fetch("/api/dashboard/greeting-preferences", {
      method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: id, revision, preferences: prefs }),
    });
    if (response.status === 409) { window.dispatchEvent(new Event("crispus-greetings-changed")); return "conflict"; }
    const result = await response.json();
    const saved = parseGreetingPreferences(result.preferences);
    if (!response.ok || !result.success || result.accountId !== id || !saved) return "error";
    try { localStorage.setItem(key(id), JSON.stringify(saved)); } catch { /* Server save succeeded. */ }
    try { writePersonalizationLocaleCookie(id, saved.locale); } catch { /* Cookie unavailable. */ }
    window.dispatchEvent(new Event("crispus-greetings-changed"));
    return "saved";
  } catch { return "error"; }
}

export function syncNotice(result: "saved" | "conflict" | "error", locale: PersonalizationLocale, saved: string) {
  if (result === "saved") return saved;
  if (result === "conflict") return locale === "sw" ? "Mapendeleo yamebadilika kwenye kifaa kingine. Kagua kisha ujaribu tena." : "Preferences changed on another device. Review and apply again.";
  return locale === "sw" ? "Imeshindikana kuhifadhi kwenye akaunti. Jaribu tena." : "Could not save to your account. Please try again.";
}
