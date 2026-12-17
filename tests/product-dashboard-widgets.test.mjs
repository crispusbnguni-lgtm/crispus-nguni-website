import test from "node:test";
import assert from "node:assert/strict";
import { DASHBOARD_LAYOUTS, DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGET_PREFERENCES, dashboardWidgetStorageKey, readDashboardWidgetPreferences, sanitizeDashboardWidgetPreferences, writeDashboardWidgetPreferences } from "../src/lib/product/dashboard-widgets.ts";
import { buildDashboardWidgetMetrics } from "../src/lib/product/dashboard-widget-data.ts";

test("dashboard widget registry maps 24 widgets to verified sources and provides eight layouts", () => {
  assert.equal(DASHBOARD_WIDGETS.length, 24);
  assert.equal(new Set(DASHBOARD_WIDGETS.map(({ id }) => id)).size, 24);
  assert.equal(DASHBOARD_LAYOUTS.length, 8);
  assert.ok(DASHBOARD_WIDGETS.every(({ source }) => source.length > 0));
  assert.deepEqual(DEFAULT_DASHBOARD_WIDGET_PREFERENCES.visible, DASHBOARD_WIDGETS.slice(0, 7).map(({ id }) => id));
});

test("local widget preferences are account-scoped and sanitized", () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  const one = writeDashboardWidgetPreferences(storage, "account-one", { version: 1, layout: "focus", visible: ["total-leads", "unknown"], order: ["quick-actions"] });
  assert.equal(one.layout, "focus");
  assert.deepEqual(one.visible, ["total-leads"]);
  assert.equal(one.order.length, 24);
  assert.equal(readDashboardWidgetPreferences(storage, "account-one").layout, "focus");
  assert.equal(readDashboardWidgetPreferences(storage, "account-two").layout, "balanced");
  assert.notEqual(dashboardWidgetStorageKey("account-one"), dashboardWidgetStorageKey("account-two"));
  assert.equal(sanitizeDashboardWidgetPreferences({ version: 9 }).layout, "balanced");
  assert.throws(() => dashboardWidgetStorageKey(""));
});

test("selected dashboard data sources produce timezone-aware aggregate-only metrics", () => {
  const metrics = buildDashboardWidgetMetrics({
    tasks: [
      { id: "today", status: "TODO", dueAt: "2026-12-03T22:30:00.000Z" },
      { id: "late", status: "IN_PROGRESS", dueAt: "2026-12-02T10:00:00.000Z" },
      { id: "done", status: "COMPLETED", dueAt: "2026-12-01T10:00:00.000Z" },
    ],
    projects: [{ status: "ACTIVE", milestones: [{ targetAt: "2026-12-10T12:00:00.000Z", completedAt: null }, { targetAt: "2026-12-05T12:00:00.000Z", completedAt: "2026-12-03T12:00:00.000Z" }] }],
    courses: [{ id: "c1", archivedAt: null }, { id: "c2", archivedAt: "2026-01-01" }],
    assignments: [{ status: "PLANNED", dueOn: "2026-12-17" }, { status: "PLANNED", dueOn: "2026-12-03" }, { status: "COMPLETED", dueOn: "2026-12-05" }],
    exams: [{ status: "PLANNED", startsAt: "2026-12-20T08:00:00.000Z" }],
    studySessions: [{ id: "study-1" }],
    calendar: { events: [{ date: "2026-12-04" }, { date: "2026-12-10" }, { date: "2026-12-12" }] },
    finance: { goals: [{ amount: "42000.00" }], budgets: [{ spent: "970.00" }] },
    nutrition: { meals: [{ calories: 1400 }], hydration: [{ amountMl: 2000 }, { amountMl: 250 }] },
    notifications: { unreadCount: 3, notifications: [{ message: "private message text" }] },
  }, "2026-12-04", "Africa/Nairobi");
  assert.equal(metrics["tasks-today"].value, 1);
  assert.equal(metrics["tasks-overdue"].value, 1);
  assert.equal(metrics["open-tasks"].value, 2);
  assert.equal(metrics["active-projects"].value, 1);
  assert.equal(metrics["upcoming-milestones"].value, 1);
  assert.equal(metrics["academic-courses"].value, 1);
  assert.equal(metrics["assignments-due"].value, 1);
  assert.equal(metrics["overdue-assignments"].value, 1);
  assert.equal(metrics["upcoming-exams"].value, 1);
  assert.equal(metrics["study-sessions"].value, 1);
  assert.equal(metrics["calendar-today"].value, 1);
  assert.equal(metrics["calendar-upcoming"].value, 2);
  assert.equal(metrics["financial-goals"].value, 1);
  assert.equal(metrics["budgets-to-review"].value, 1);
  assert.equal(metrics["nutrition-meals"].value, 1);
  assert.equal(metrics["hydration-records"].value, 2);
  assert.equal(metrics["unread-notifications"].value, 3);
  const presentation = JSON.stringify(metrics);
  assert.equal(presentation.includes("42000"), false);
  assert.equal(presentation.includes("970.00"), false);
  assert.equal(presentation.includes("1400"), false);
  assert.equal(presentation.includes("private message text"), false);
});

test("dashboard metric date comparisons honor Nairobi midnight boundaries and reject invalid dates", () => {
  const metrics = buildDashboardWidgetMetrics({ tasks: [{ status: "TODO", dueAt: "2026-12-03T21:30:00.000Z" }] }, "2026-12-04", "Africa/Nairobi");
  assert.equal(metrics["tasks-today"].value, 1);
  assert.match(metrics["tasks-today"].detail, /Africa\/Nairobi/);
  assert.throws(() => buildDashboardWidgetMetrics({}, "today"), RangeError);
});
