"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";
import {
  DASHBOARD_LAYOUTS,
  DASHBOARD_WIDGETS,
  DEFAULT_DASHBOARD_WIDGET_PREFERENCES,
  dashboardWidgetStorageKey,
  readDashboardWidgetPreferences,
  writeDashboardWidgetPreferences,
  type DashboardLayout,
  type DashboardWidgetId,
  type DashboardWidgetPreferences,
} from "@/lib/product/dashboard-widgets";
import { buildDashboardWidgetMetrics, type DashboardWidgetMetric, type DashboardWidgetSourceData } from "@/lib/product/dashboard-widget-data";

type Props = {
  accountId: string;
  statistics: { id: DashboardWidgetId; label: string; value: number; detail: string; color: string }[];
  portfolio: { slug: string; title: string; published: boolean } | null;
  recentLeads: { id: string; name: string; email: string | null; company: string | null; createdAt: string }[];
};
type LiveMetric = { status: "loading" | "ready" | "error"; metric?: DashboardWidgetMetric };
type ApiRecord = Record<string, unknown>;

const layoutClasses: Record<DashboardLayout, string> = {
  balanced: "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3",
  compact: "grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-4",
  wide: "grid grid-cols-1 gap-4",
  focus: "grid grid-cols-1 gap-4 xl:grid-cols-2",
  "two-column": "grid grid-cols-1 gap-4 md:grid-cols-2",
  "three-column": "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3",
  list: "grid grid-cols-1 gap-2",
  editorial: "grid grid-cols-1 gap-5 xl:grid-cols-[1.4fr_1fr]",
};

const liveWidgetIds = DASHBOARD_WIDGETS.slice(7).map(({ id }) => id);
const taskIds = new Set<DashboardWidgetId>(["tasks-today", "tasks-overdue", "open-tasks"]);
const projectIds = new Set<DashboardWidgetId>(["active-projects", "upcoming-milestones"]);
const academicPaths = {
  "academic-courses": "courses",
  "assignments-due": "assignments",
  "overdue-assignments": "assignments",
  "upcoming-exams": "exams",
  "study-sessions": "study",
} as const;

function dayInZone(date: Date, timezone: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const values = Object.fromEntries(parts.filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  }
}

function addDays(day: string, days: number) {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function readApi(path: string, signal: AbortSignal): Promise<ApiRecord> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", signal });
  const result = await response.json() as ApiRecord;
  if (!response.ok || result.success !== true) throw new Error("This workspace source is temporarily unavailable.");
  return result;
}

function responseData<T>(response: ApiRecord): T {
  return response.data as T;
}

export function DashboardWidgetStudio({ accountId, statistics, portfolio, recentLeads }: Props) {
  const [preferences, setPreferences] = useState<DashboardWidgetPreferences>(DEFAULT_DASHBOARD_WIDGET_PREFERENCES);
  const [loadedAccountId, setLoadedAccountId] = useState("");
  const [showLeadDetails, setShowLeadDetails] = useState(false);
  const [storageMessage, setStorageMessage] = useState("");
  const [liveMetrics, setLiveMetrics] = useState<Partial<Record<DashboardWidgetId, LiveMetric>>>({});
  const accountReady = loadedAccountId === accountId;
  const activePreferences = accountReady ? preferences : DEFAULT_DASHBOARD_WIDGET_PREFERENCES;
  const activeShowLeadDetails = accountReady && showLeadDetails;
  const activeStorageMessage = accountReady ? storageMessage : "";
  const activeLiveMetrics = accountReady ? liveMetrics : {};

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        dashboardWidgetStorageKey(accountId);
        const local = readDashboardWidgetPreferences(window.localStorage, accountId);
        if (active) {
          setPreferences(local);
          setShowLeadDetails(false);
          setLiveMetrics({});
          setStorageMessage("Layout and visibility are stored in this browser for this account only.");
          setLoadedAccountId(accountId);
        }
      } catch {
        if (active) {
          setPreferences(DEFAULT_DASHBOARD_WIDGET_PREFERENCES);
          setShowLeadDetails(false);
          setLiveMetrics({});
          setStorageMessage("Browser storage is unavailable; widget choices last for this page session.");
          setLoadedAccountId(accountId);
        }
      }
    });
    return () => { active = false; };
  }, [accountId]);

  useEffect(() => {
    if (!accountReady) return;
    try { writeDashboardWidgetPreferences(window.localStorage, accountId, preferences); }
    catch { void Promise.resolve().then(() => setStorageMessage("Browser storage is unavailable; widget choices last for this page session.")); }
  }, [accountId, accountReady, preferences]);

  const visible = activePreferences.order.filter((id) => activePreferences.visible.includes(id));
  const selectedLive = liveWidgetIds.filter((id) => visible.includes(id));
  const liveKey = selectedLive.join("|");

  useEffect(() => {
    if (!accountReady || !liveKey) return;
    const selected = liveKey.split("|") as DashboardWidgetId[];
    const controller = new AbortController();
    let current = true;
    let workspaceResponsePromise: Promise<ApiRecord | null> | null = null;
    const readWorkspacePreferences = () => {
      workspaceResponsePromise ??= readApi("/api/dashboard/workspace", controller.signal).catch(() => null);
      return workspaceResponsePromise;
    };
    async function loadGroup(ids: DashboardWidgetId[], load: () => Promise<DashboardWidgetSourceData>) {
      if (!ids.length) return;
      try {
        const source = await load();
        if (!current) return;
        const needsTimezone = ids.some((id) => ["tasks-today", "tasks-overdue", "assignments-due", "overdue-assignments", "upcoming-exams", "calendar-today", "calendar-upcoming"].includes(id));
        const preferenceResponse = needsTimezone ? await readWorkspacePreferences() : null;
        const preferencesValue = preferenceResponse && typeof preferenceResponse.preferences === "object" && preferenceResponse.preferences !== null
          ? preferenceResponse.preferences as Record<string, unknown>
          : {};
        const timezone = typeof preferencesValue.timezone === "string" && preferencesValue.timezone ? preferencesValue.timezone : "Africa/Nairobi";
        const today = dayInZone(new Date(), timezone);
        const metrics = buildDashboardWidgetMetrics(source, today, timezone);
        setLiveMetrics((previous) => ({ ...previous, ...Object.fromEntries(ids.map((id) => [id, { status: "ready" as const, metric: metrics[id] }])) }));
      } catch {
        if (!current) return;
        setLiveMetrics((previous) => ({ ...previous, ...Object.fromEntries(ids.map((id) => [id, { status: "error" as const }])) }));
      }
    }

    const jobs: Promise<void>[] = [];
    const planningIds = selected.filter((id) => taskIds.has(id) || projectIds.has(id));
    if (planningIds.length) jobs.push(loadGroup(planningIds, async () => {
      const source: DashboardWidgetSourceData = {};
      const requests: Promise<void>[] = [];
      if (planningIds.some((id) => taskIds.has(id))) requests.push(readApi("/api/dashboard/workspace/tasks?limit=200", controller.signal).then((value) => { source.tasks = responseData(value); }));
      if (planningIds.some((id) => projectIds.has(id))) requests.push(readApi("/api/dashboard/workspace/projects", controller.signal).then((value) => { source.projects = responseData(value); }));
      await Promise.all(requests);
      return source;
    }));

    const academicIds = selected.filter((id) => Object.hasOwn(academicPaths, id));
    if (academicIds.length) jobs.push(loadGroup(academicIds, async () => {
      const source: DashboardWidgetSourceData = {};
      await Promise.all(academicIds.map(async (id) => {
        const path = academicPaths[id as keyof typeof academicPaths];
        const value = await readApi(`/api/dashboard/workspace/academics/${path}`, controller.signal);
        if (id === "academic-courses") source.courses = responseData(value);
        if (id === "assignments-due" || id === "overdue-assignments") source.assignments = responseData(value);
        if (id === "upcoming-exams") source.exams = responseData(value);
        if (id === "study-sessions") source.studySessions = responseData(value);
      }));
      return source;
    }));

    const calendarIds = selected.filter((id) => id === "calendar-today" || id === "calendar-upcoming");
    if (calendarIds.length) jobs.push(loadGroup(calendarIds, async () => {
      const preferenceResponse = await readWorkspacePreferences();
      const workspacePreferences = preferenceResponse?.preferences as Record<string, unknown> | undefined;
      const timezone = typeof workspacePreferences?.timezone === "string" && workspacePreferences.timezone ? workspacePreferences.timezone : "Africa/Nairobi";
      const today = dayInZone(new Date(), timezone);
      const value = await readApi(`/api/dashboard/workspace/academics/calendar?from=${today}&to=${addDays(today, 6)}`, controller.signal);
      return { calendar: responseData(value) };
    }));

    const financeIds = selected.filter((id) => id === "financial-goals" || id === "budgets-to-review");
    if (financeIds.length) jobs.push(loadGroup(financeIds, async () => {
      const today = new Date().toISOString().slice(0, 10);
      const value = await readApi(`/api/dashboard/workspace/finance?from=${today.slice(0, 4)}-01-01&to=${today}&page=1&pageSize=1`, controller.signal);
      return { finance: responseData(value) };
    }));

    if (selected.includes("nutrition-meals") || selected.includes("hydration-records")) {
      const ids = selected.filter((id) => id === "nutrition-meals" || id === "hydration-records");
      jobs.push(loadGroup(ids, async () => ({ nutrition: responseData(await readApi("/api/dashboard/workspace/nutrition", controller.signal)) })));
    }
    if (selected.includes("unread-notifications")) jobs.push(loadGroup(["unread-notifications"], async () => ({ notifications: await readApi("/api/notifications", controller.signal) })));

    void Promise.all(jobs);
    return () => { current = false; controller.abort(); };
  }, [accountId, accountReady, liveKey]);

  const changeLayout = (layout: DashboardLayout) => setPreferences((current) => ({ ...current, layout }));
  function toggleWidget(id: DashboardWidgetId) {
    setPreferences((current) => ({ ...current, visible: current.visible.includes(id) ? current.visible.filter((item) => item !== id) : [...current.visible, id] }));
  }
  function moveWidget(id: DashboardWidgetId, delta: -1 | 1) {
    setPreferences((current) => {
      const order = [...current.order];
      const index = order.indexOf(id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= order.length) return current;
      [order[index], order[target]] = [order[target], order[index]];
      return { ...current, order };
    });
  }
  const statById = new Map(statistics.map((item) => [item.id, item]));

  return <section aria-labelledby="dashboard-widget-title" className="mt-8">
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-[var(--text-muted)]">Your overview</p><h2 id="dashboard-widget-title" className="mt-1 text-xl font-semibold sm:text-2xl">Dashboard widgets</h2><p className="mt-1 text-xs text-[var(--text-muted)]">Existing summary cards are visible by default. Select optional workspace sources below to load their live counts.</p></div><button type="button" onClick={() => setPreferences(DEFAULT_DASHBOARD_WIDGET_PREFERENCES)} disabled={!accountReady} className="min-h-10 rounded-full border border-white/15 px-4 text-xs text-white/65 hover:bg-white/[.06] disabled:opacity-40">Reset layout</button></div>
    <div className="mb-4 flex flex-wrap gap-2" aria-label="Dashboard layouts">{DASHBOARD_LAYOUTS.map((layout) => <button key={layout} type="button" onClick={() => changeLayout(layout)} disabled={!accountReady} aria-pressed={activePreferences.layout === layout} className={`min-h-9 rounded-full border px-3 text-xs capitalize ${activePreferences.layout === layout ? "border-[#D9A441]/50 bg-[#D9A441]/10 text-[#f2cf86]" : "border-white/10 text-white/55"}`}>{layout.replaceAll("-", " ")}</button>)}</div>
    <details className="mb-4 rounded-2xl border border-white/10 bg-white/[.025] p-3"><summary className="cursor-pointer text-sm font-medium">Choose widgets ({activePreferences.visible.length} shown)</summary><p className="mt-2 text-xs leading-5 text-white/45">Selecting a private widget loads its existing authenticated workspace source. Finance, health, calendar, consultation, and notification widgets are hidden until selected and show aggregate counts only.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{DASHBOARD_WIDGETS.map((widget) => <label key={widget.id} className="flex min-h-11 items-center gap-3 rounded-xl border border-white/[.07] px-3 text-sm text-white/70"><input type="checkbox" disabled={!accountReady} checked={activePreferences.visible.includes(widget.id)} onChange={() => toggleWidget(widget.id)} className="h-4 w-4 accent-[#D9A441]"/><span>{widget.title}</span><span className="ml-auto text-[10px] text-white/35">{widget.classification}</span></label>)}</div></details>
    <div className={layoutClasses[activePreferences.layout]}>
      {visible.map((id) => {
        const index = activePreferences.order.indexOf(id);
        const definition = DASHBOARD_WIDGETS.find((item) => item.id === id)!;
        const moveControls = <div className="flex gap-1"><button type="button" disabled={!accountReady || index === 0} onClick={() => moveWidget(id, -1)} aria-label={`Move ${definition.title} up`} className="min-h-8 min-w-8 rounded-full border border-white/10 text-xs disabled:opacity-30">↑</button><button type="button" disabled={!accountReady || index === activePreferences.order.length - 1} onClick={() => moveWidget(id, 1)} aria-label={`Move ${definition.title} down`} className="min-h-8 min-w-8 rounded-full border border-white/10 text-xs disabled:opacity-30">↓</button></div>;
        const stat = statById.get(id);
        const live = activeLiveMetrics[id];
        return <LiquidLensSurface key={id} radius={22} intensity="subtle" className="min-w-0 p-4 sm:p-5"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">{definition.title}</p>{stat && <><p className="mt-3 text-3xl font-semibold tabular-nums" style={{ color: stat.color }}>{stat.value.toLocaleString()}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{stat.detail}</p></>}{!stat && <div role="status" className="mt-3"><p className="text-3xl font-semibold tabular-nums">{live?.status === "loading" || !live ? "…" : live.status === "error" ? "—" : live.metric?.value.toLocaleString() ?? "0"}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{live?.status === "error" ? "Source unavailable. Open the workspace to retry." : live?.metric?.detail ?? (live?.status === "loading" || !live ? "Loading the selected workspace source…" : "No matching records returned.")}</p></div>}</div>{moveControls}</div>
          {id === "portfolio-status" && <div className="mt-4"><p className="text-sm font-medium">{portfolio?.title || "Portfolio not configured"}</p><p className="mt-1 text-xs text-white/50">{portfolio?.published ? "Published" : "Not published"}</p><div className="mt-3 flex flex-wrap gap-2"><Link href="/dashboard/portfolio" className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-xs">Manage portfolio</Link>{portfolio?.published && portfolio.slug && <Link href={`/p/${encodeURIComponent(portfolio.slug)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-xs">Open public site</Link>}</div></div>}
          {id === "recent-leads" && <div className="mt-3"><p className="text-xs text-white/45">{recentLeads.length} recent records loaded. Contact details are hidden by default.</p><button type="button" onClick={() => setShowLeadDetails((value) => !value)} aria-pressed={activeShowLeadDetails} disabled={!accountReady} className="mt-2 min-h-9 rounded-full border border-white/15 px-3 text-xs disabled:opacity-40">{activeShowLeadDetails ? "Hide contact details" : "Show contact details"}</button>{activeShowLeadDetails && <ul className="mt-3 divide-y divide-white/10">{recentLeads.map((lead) => <li key={lead.id} className="py-2"><p className="break-words text-sm">{lead.name}</p><p className="break-all text-xs text-white/45">{lead.email ?? "Email unavailable"}{lead.company ? ` · ${lead.company}` : ""}</p><time className="text-[10px] text-white/35" dateTime={lead.createdAt}>{new Date(lead.createdAt).toLocaleDateString()}</time></li>)}{recentLeads.length === 0 && <li className="py-2 text-xs text-white/45">No leads yet.</li>}</ul>}</div>}
          {id === "quick-actions" && <div className="mt-3 grid grid-cols-2 gap-2">{[["Tasks", "/dashboard/workspace/tasks"], ["Calendar", "/dashboard/workspace/calendar"], ["Learning", "/dashboard/workspace/learning"], ["Calculations", "/dashboard/workspace/calculations"]].map(([label, href]) => <Link key={href} href={href} className="flex min-h-10 items-center rounded-xl border border-white/10 px-3 text-xs hover:bg-white/[.06]">{label}</Link>)}</div>}
          {!stat && live?.metric && <Link href={live.metric.href} className="mt-4 inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-xs hover:bg-white/[.06]">Open workspace</Link>}
          <button type="button" onClick={() => toggleWidget(id)} disabled={!accountReady} className="mt-3 min-h-9 rounded-full border border-white/10 px-3 text-[11px] text-white/45 hover:text-white disabled:opacity-40">Hide widget</button>
        </LiquidLensSurface>;
      })}
      {visible.length === 0 && <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-white/50">All widgets are hidden. Choose widgets above to add one to your dashboard.</div>}
    </div>
    <p className="mt-3 text-xs text-white/40" role="status">{activeStorageMessage} {DASHBOARD_WIDGETS.length} verified widget definitions; optional data appears only when selected.</p>
  </section>;
}
