"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { resolveGreetingSources, selectContextualInsight, type ContextPermissions, type ContextSource, type GreetingPreferences } from "@/lib/contextual-personalization";
import { useAccountGreetingPreferences } from "@/components/personalization/ContextualGreeting";
import { usePersonalizationText } from "./usePersonalizationText";
import type { PersonalizationLocale } from "@/lib/personalization-locales";

type Insight = { id: string; type: string; observation: string; whyItMatters: string; suggestedAction: string; evidence: Array<{ title: string; source: string }>; destination: string | null };
type ContextState = { id: string; selectionKey: string; permissions: ContextPermissions; dismissedIds: string[]; sources: ContextSource[]; insights: Insight[]; status: "ready" | "permissions-off" | "unavailable" };

function useContextInsights(accountId: string, preferences?: GreetingPreferences) {
  const kinds = preferences?.automatic ? (preferences.enabledKinds ?? []).filter(kind =>
    ["exam-preparation", "exam-day", "exam-follow-up", "tasks", "projects", "workspace-reminders"].includes(kind)).join(",") : "";
  const [state, setState] = useState<ContextState | null>(null);
  useEffect(() => {
    if (!kinds) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const permissionResponse = await fetch("/api/dashboard/workspace/intelligence/preferences", { credentials: "same-origin", cache: "no-store", signal: controller.signal });
        const saved = await permissionResponse.json() as { success?: boolean; permissions?: ContextPermissions; dismissedIds?: string[] };
        if (!permissionResponse.ok || !saved.success || !saved.permissions) throw new Error("Context permissions unavailable");
        const sources = resolveGreetingSources(kinds.split(",") as NonNullable<GreetingPreferences["enabledKinds"]>, saved.permissions);
        if (!sources.length) {
          if (!controller.signal.aborted) setState({ id: accountId, selectionKey: kinds, permissions: saved.permissions, dismissedIds: saved.dismissedIds ?? [], sources, insights: [], status: "permissions-off" });
          return;
        }
        const response = await fetch("/api/dashboard/workspace/intelligence", { method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sources, question: "" }) });
        const result = await response.json() as { success?: boolean; insights?: Insight[] };
        if (!response.ok || !result.success) throw new Error("Context request unavailable");
        if (!controller.signal.aborted) setState({ id: accountId, selectionKey: kinds, permissions: saved.permissions, dismissedIds: saved.dismissedIds ?? [], sources,
          insights: Array.isArray(result.insights) ? result.insights : [], status: "ready" });
      } catch {
        if (!controller.signal.aborted) setState({ id: accountId, selectionKey: kinds, permissions: {}, dismissedIds: [], sources: [], insights: [], status: "unavailable" });
      }
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [accountId, kinds]);
  return kinds && state?.id === accountId && state.selectionKey === kinds ? state : null;
}

export function ContextualRecommendation({ accountId, preferences, initialLocale = "en", browserLocale = initialLocale }: { accountId: string; preferences?: GreetingPreferences; initialLocale?: PersonalizationLocale; browserLocale?: PersonalizationLocale }) {
  const localPreferences = useAccountGreetingPreferences(accountId);
  const selected = preferences ?? localPreferences;
  const locale = selected ? selected.locale ?? browserLocale : initialLocale;
  const t = usePersonalizationText(locale);
  const state = useContextInsights(accountId, preferences ?? localPreferences);
  const [dismissed, setDismissed] = useState<{ accountId: string; ids: string[] }>({ accountId, ids: [] });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const dismissedIds = [...(state?.dismissedIds ?? []), ...(dismissed.accountId === accountId ? dismissed.ids : [])];
  const insight = state?.status === "ready" ? selectContextualInsight(state.insights, state.sources, dismissedIds) : undefined;
  if (!state || state.status === "unavailable") return null;
  if (state.status === "permissions-off") return <p lang={locale} className="mt-4 text-xs text-[var(--text-muted)]"><Link className="underline underline-offset-4" href="/dashboard/workspace/intelligence">{t("permissionOff")}</Link></p>;
  if (!insight) return null;
  const dismiss = async () => {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      const latestResponse = await fetch("/api/dashboard/workspace/intelligence/preferences", { credentials: "same-origin", cache: "no-store" });
      const latest = await latestResponse.json() as { success?: boolean; dismissedIds?: string[] };
      if (!latestResponse.ok || !latest.success) throw new Error("Current preferences unavailable");
      const dismissedIds = [...new Set([...(latest.dismissedIds ?? []), insight.id])].slice(-100);
      const response = await fetch("/api/dashboard/workspace/intelligence/preferences", { method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dismissedIds }) });
      const result = await response.json() as { success?: boolean };
      if (!response.ok || !result.success) throw new Error("Dismissal could not be saved");
      setDismissed({ accountId, ids: [...new Set([...(dismissed.accountId === accountId ? dismissed.ids : []), insight.id])] });
      setNotice(t("dismissed"));
    } catch { setNotice(t("dismissError")); }
    finally { setBusy(false); }
  };
  return <aside lang={locale} className="mt-4 max-w-3xl rounded-2xl border border-current/15 bg-black/[0.06] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,.08)] backdrop-blur-xl" aria-label={t("suggestion")}>
    <p className="text-xs font-semibold uppercase tracking-[.14em] text-[var(--text-muted)]">{t("sourceLabel")}</p>
    <h2 className="mt-1 text-base font-semibold">{insight.observation}</h2>
    <p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">{insight.whyItMatters}</p>
    {insight.evidence.length > 0 && <p className="mt-2 text-xs text-[var(--text-muted)]">{t("basedOn")} {insight.evidence.slice(0, 3).map((item) => item.title).join(" · ")}</p>}
    <div className="mt-3 flex flex-wrap items-center gap-3">
      {insight.destination && <Link className="min-h-10 rounded-full border border-current/20 px-4 py-2 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2" href={insight.destination}>{insight.suggestedAction}</Link>}
      <button type="button" disabled={busy} onClick={() => void dismiss()} className="min-h-10 rounded-full px-3 py-2 text-sm text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--text)] disabled:opacity-50">{busy ? t("dismissing") : t("dismiss")}</button>
      <a href="#greeting-preferences" className="min-h-10 px-3 py-2 text-sm text-[var(--text-muted)] underline underline-offset-4">{t("changeSources")}</a>
    </div>
    {notice && <p role="status" className="mt-2 text-xs text-[var(--text-muted)]">{notice}</p>}
    <p className="mt-2 text-xs text-[var(--text-muted)]">{t("suggestionHelp")}</p>
  </aside>;
}
