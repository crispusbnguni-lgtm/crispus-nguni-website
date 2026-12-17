export const DASHBOARD_WIDGETS = [
  { id: "total-leads", title: "Total leads", source: "Existing portfolio leads query", classification: "D2 private" },
  { id: "hot-leads", title: "Hot leads", source: "Existing portfolio leads query", classification: "D2 private" },
  { id: "qualified-leads", title: "Qualified leads", source: "Existing portfolio leads query", classification: "D2 private" },
  { id: "converted-leads", title: "Converted leads", source: "Existing portfolio leads query", classification: "D2 private" },
  { id: "portfolio-status", title: "Portfolio status", source: "Existing portfolio record", classification: "D2 private" },
  { id: "recent-leads", title: "Recent leads", source: "Existing portfolio leads query", classification: "D2 private" },
  { id: "quick-actions", title: "Quick actions", source: "Existing product destinations", classification: "D1 operational" },
  { id: "tasks-today", title: "Tasks due today", source: "GET /api/dashboard/workspace/tasks?limit=200", classification: "D2 personal" },
  { id: "tasks-overdue", title: "Overdue tasks", source: "GET /api/dashboard/workspace/tasks?limit=200", classification: "D2 personal" },
  { id: "open-tasks", title: "Open tasks", source: "GET /api/dashboard/workspace/tasks?limit=200", classification: "D2 personal" },
  { id: "active-projects", title: "Active projects", source: "GET /api/dashboard/workspace/projects", classification: "D2 personal" },
  { id: "upcoming-milestones", title: "Milestones in 7 days", source: "GET /api/dashboard/workspace/projects", classification: "D2 personal" },
  { id: "academic-courses", title: "Active courses", source: "GET /api/dashboard/workspace/academics/courses", classification: "D2 personal" },
  { id: "assignments-due", title: "Assignments due in 14 days", source: "GET /api/dashboard/workspace/academics/assignments", classification: "D2 personal" },
  { id: "overdue-assignments", title: "Overdue assignments", source: "GET /api/dashboard/workspace/academics/assignments", classification: "D2 personal" },
  { id: "upcoming-exams", title: "Exams in 30 days", source: "GET /api/dashboard/workspace/academics/exams", classification: "D2 personal" },
  { id: "study-sessions", title: "Study sessions recorded", source: "GET /api/dashboard/workspace/academics/study", classification: "D2 personal" },
  { id: "calendar-today", title: "Calendar items today", source: "GET /api/dashboard/workspace/academics/calendar", classification: "D2 personal · opt-in" },
  { id: "calendar-upcoming", title: "Calendar items in 7 days", source: "GET /api/dashboard/workspace/academics/calendar", classification: "D2 personal · opt-in" },
  { id: "financial-goals", title: "Financial goals", source: "GET /api/dashboard/workspace/finance", classification: "D3 financial · opt-in" },
  { id: "budgets-to-review", title: "Budgets to review", source: "GET /api/dashboard/workspace/finance", classification: "D3 financial · opt-in" },
  { id: "nutrition-meals", title: "Meals logged", source: "GET /api/dashboard/workspace/nutrition", classification: "D3 health · opt-in" },
  { id: "hydration-records", title: "Hydration records", source: "GET /api/dashboard/workspace/nutrition", classification: "D3 health · opt-in" },
  { id: "unread-notifications", title: "Unread notifications", source: "GET /api/notifications", classification: "D2 private · opt-in" },
] as const;

export type DashboardWidgetId = (typeof DASHBOARD_WIDGETS)[number]["id"];
export const DASHBOARD_LAYOUTS = ["balanced", "compact", "wide", "focus", "two-column", "three-column", "list", "editorial"] as const;
export type DashboardLayout = (typeof DASHBOARD_LAYOUTS)[number];
export type DashboardWidgetPreferences = { version: 1; layout: DashboardLayout; visible: DashboardWidgetId[]; order: DashboardWidgetId[] };
export const DEFAULT_DASHBOARD_WIDGET_PREFERENCES: DashboardWidgetPreferences = { version: 1, layout: "balanced", visible: DASHBOARD_WIDGETS.slice(0, 7).map(({ id }) => id), order: DASHBOARD_WIDGETS.map(({ id }) => id) };

export function dashboardWidgetStorageKey(accountId: string) {
  const id = accountId.trim();
  if (!id || id.length > 180) throw new Error("A bounded account identifier is required.");
  return `crispus:dashboard-widgets:v1:${encodeURIComponent(id)}`;
}

export function sanitizeDashboardWidgetPreferences(value: unknown): DashboardWidgetPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_DASHBOARD_WIDGET_PREFERENCES;
  const input = value as Record<string, unknown>;
  if (input.version !== 1) return DEFAULT_DASHBOARD_WIDGET_PREFERENCES;
  const known = new Set<string>(DASHBOARD_WIDGETS.map(({ id }) => id));
  const order = Array.isArray(input.order) ? input.order.filter((id): id is DashboardWidgetId => typeof id === "string" && known.has(id)) : [];
  const visible = Array.isArray(input.visible) ? input.visible.filter((id): id is DashboardWidgetId => typeof id === "string" && known.has(id)) : DEFAULT_DASHBOARD_WIDGET_PREFERENCES.visible;
  return {
    version: 1,
    layout: DASHBOARD_LAYOUTS.includes(input.layout as DashboardLayout) ? input.layout as DashboardLayout : "balanced",
    order: [...new Set([...order, ...DEFAULT_DASHBOARD_WIDGET_PREFERENCES.order])],
    visible: [...new Set(visible)],
  };
}

export function readDashboardWidgetPreferences(storage: Pick<Storage, "getItem">, accountId: string) {
  try {
    const raw = storage.getItem(dashboardWidgetStorageKey(accountId));
    return raw ? sanitizeDashboardWidgetPreferences(JSON.parse(raw)) : DEFAULT_DASHBOARD_WIDGET_PREFERENCES;
  } catch { return DEFAULT_DASHBOARD_WIDGET_PREFERENCES; }
}

export function writeDashboardWidgetPreferences(storage: Pick<Storage, "setItem">, accountId: string, value: unknown) {
  const safe = sanitizeDashboardWidgetPreferences(value);
  storage.setItem(dashboardWidgetStorageKey(accountId), JSON.stringify(safe));
  return safe;
}
