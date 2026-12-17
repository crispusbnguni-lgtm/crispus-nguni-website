import type { DashboardWidgetId } from "./dashboard-widgets";

export type DashboardWidgetMetric = { value: number; detail: string; href: string };
export type DashboardWidgetSourceData = {
  tasks?: unknown;
  projects?: unknown;
  courses?: unknown;
  assignments?: unknown;
  overdueAssignments?: unknown;
  exams?: unknown;
  studySessions?: unknown;
  calendar?: unknown;
  finance?: unknown;
  nutrition?: unknown;
  consultations?: unknown;
  notifications?: unknown;
};
export type DashboardWidgetMetrics = Partial<Record<DashboardWidgetId, DashboardWidgetMetric>>;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.map(record).filter((item): item is Record<string, unknown> => item !== null);
}
function localDate(value: unknown, timezone: string): string | null {
  if (typeof value !== "string" || !value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const values = Object.fromEntries(parts.filter(({ type }) => type !== "literal").map(({ type, value: part }) => [type, part]));
    return `${values.year}-${values.month}-${values.day}`;
  } catch { return null; }
}
function offsetDate(day: string, offset: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
const metric = (value: number, detail: string, href: string): DashboardWidgetMetric => ({ value, detail, href });

export function buildDashboardWidgetMetrics(source: DashboardWidgetSourceData, today: string, timezone = "Africa/Nairobi"): DashboardWidgetMetrics {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new RangeError("A calendar date is required.");
  const result: DashboardWidgetMetrics = {};
  const tasks = rows(source.tasks);
  const activeTasks = tasks.filter((item) => !["COMPLETED", "CANCELLED"].includes(String(item.status)));
  result["tasks-today"] = metric(activeTasks.filter((item) => localDate(item.dueAt ?? item.startsAt, timezone) === today).length, `Non-completed tasks due today · ${timezone}`, "/dashboard/workspace/tasks");
  result["tasks-overdue"] = metric(activeTasks.filter((item) => { const date = localDate(item.dueAt, timezone); return date !== null && date < today; }).length, `Non-completed tasks past their due date · ${timezone}`, "/dashboard/workspace/tasks");
  result["open-tasks"] = metric(activeTasks.length, "Non-completed tasks in the first 200 returned records", "/dashboard/workspace/tasks");

  const projects = rows(source.projects);
  result["active-projects"] = metric(projects.filter((item) => item.status === "ACTIVE" && !item.archivedAt).length, "Active projects in the current workspace response", "/dashboard/workspace/projects");
  const milestones = projects.flatMap((project) => rows(project.milestones));
  result["upcoming-milestones"] = metric(milestones.filter((item) => !item.completedAt && typeof item.targetAt === "string" && item.targetAt.slice(0, 10) >= today && item.targetAt.slice(0, 10) <= offsetDate(today, 6)).length, "Incomplete milestones due in the next 7 days", "/dashboard/workspace/projects");

  result["academic-courses"] = metric(rows(source.courses).filter((item) => !item.archivedAt).length, "Active courses", "/dashboard/workspace/academics/courses");
  const assignments = rows(source.assignments).filter((item) => !["COMPLETED", "CANCELLED"].includes(String(item.status)));
  result["assignments-due"] = metric(assignments.filter((item) => { const date = localDate(item.dueOn ?? item.dueAt, timezone); return date !== null && date >= today && date <= offsetDate(today, 13); }).length, `Open assignments due in the next 14 days · ${timezone}`, "/dashboard/workspace/academics/assignments");
  const overdueAssignments = rows(source.overdueAssignments ?? source.assignments).filter((item) => !["COMPLETED", "CANCELLED"].includes(String(item.status)));
  result["overdue-assignments"] = metric(overdueAssignments.filter((item) => { const date = localDate(item.dueOn ?? item.dueAt, timezone); return date !== null && date < today; }).length, `Open assignments past their due date · ${timezone}`, "/dashboard/workspace/academics/assignments");
  const exams = rows(source.exams).filter((item) => !["COMPLETED", "CANCELLED"].includes(String(item.status)));
  result["upcoming-exams"] = metric(exams.filter((item) => { const date = localDate(item.startsAt ?? item.dueOn ?? item.dueAt, timezone); return date !== null && date >= today && date <= offsetDate(today, 29); }).length, `Unfinished exams scheduled in the next 30 days · ${timezone}`, "/dashboard/workspace/academics/exams");
  result["study-sessions"] = metric(rows(source.studySessions).length, "Study session records returned by the workspace", "/dashboard/workspace/academics/study");

  const calendar = record(source.calendar);
  const events = rows(calendar?.events);
  const eventDates = events.map((item) => localDate(item.date ?? item.occurrenceDate ?? item.startAt, timezone));
  result["calendar-today"] = metric(eventDates.filter((date) => date === today).length, `Calendar records today · ${timezone}; event details stay in Calendar`, "/dashboard/workspace/calendar");
  result["calendar-upcoming"] = metric(eventDates.filter((date) => date !== null && date >= today && date <= offsetDate(today, 6)).length, `Calendar records in the next 7 days · ${timezone}`, "/dashboard/workspace/calendar");

  const finance = record(source.finance);
  result["financial-goals"] = metric(rows(finance?.goals).length, "Goal count only; no amount is shown", "/dashboard/workspace/finance");
  result["budgets-to-review"] = metric(rows(finance?.budgets).length, "Budget count only; no spending or limit is shown", "/dashboard/workspace/finance");
  const nutrition = record(source.nutrition);
  result["nutrition-meals"] = metric(rows(nutrition?.meals).length, "Meal record count only; no health values are shown", "/dashboard/workspace/nutrition");
  result["hydration-records"] = metric(rows(nutrition?.hydration).length, "Hydration record count only; no health values are shown", "/dashboard/workspace/nutrition");

  const notifications = record(source.notifications);
  result["unread-notifications"] = metric(typeof notifications?.unreadCount === "number" && Number.isFinite(notifications.unreadCount) ? Math.max(0, Math.floor(notifications.unreadCount)) : 0, "Unread count only; message text stays in Notifications", "/dashboard");

  return result;
}
