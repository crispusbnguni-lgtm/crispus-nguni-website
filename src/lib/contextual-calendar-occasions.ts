import type { WorkspaceCalendarEvent } from "@/lib/personal-workspace-calendar-core";
import { validTimezone, type GreetingPreferences, type OccasionKind, type VerifiedOccasion } from "./contextual-personalization.ts";
import { getZonedDateTimeCandidates } from "./consultations/timezone-core.ts";

export const calendarGreetingKinds: OccasionKind[] = ["exam-preparation", "exam-day", "exam-follow-up", "achievement", "appointment", "rest", "custom", "holiday", "birthday", "anniversary", "tasks", "projects", "workspace-reminders"];
const messages: Record<OccasionKind, string> = {
  "exam-preparation": "Take a moment to prepare for your examination", "exam-day": "You've got this today",
  "exam-follow-up": "If useful, review your examination plans", achievement: "Your milestone is on the calendar",
  appointment: "You have a scheduled appointment", rest: "Your scheduled rest time is approaching",
  custom: "Your calendar event is approaching", holiday: "A public holiday is on your calendar",
  birthday: "Your birthday occasion is enabled", anniversary: "Your anniversary occasion is enabled",
  tasks: "A selected task needs attention", projects: "A selected project has an upcoming milestone",
  "workspace-reminders": "A selected workspace reminder is approaching",
};
export function calendarGreetingOccasions(events: WorkspaceCalendarEvent[], now: Date, enabled: OccasionKind[]): VerifiedOccasion[] {
  const result: VerifiedOccasion[] = [];
  const add = (e: WorkspaceCalendarEvent, kind: OccasionKind, start: number, end: number) => {
    if (!enabled.includes(kind) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start || now.getTime() < start || now.getTime() >= end) return;
    const title = e.title?.trim().slice(0, 100);
    const message = title && kind === "exam-preparation" ? `Prepare for ${title}`
      : title && kind === "exam-day" ? `${title} is scheduled today`
      : title && kind === "exam-follow-up" ? `If useful, review your plans after ${title}`
      : title && kind === "achievement" ? `You recorded completion of ${title}` : messages[kind];
    const titled = title && ["exam-preparation", "exam-day", "exam-follow-up", "achievement"].includes(kind);
    const messageKey = titled ? `${kind}-title` as "exam-preparation-title" | "exam-day-title" | "exam-follow-up-title" | "achievement-title" : kind;
    result.push({ id: `${e.sourceType}:${e.sourceId}:${kind}`, kind, message, messageKey, title, messageValues: titled ? { title } : undefined, startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(), verified: true, enabled: true, personal: false });
  };
  for (const e of events) {
    if (["CANCELLED", "RESCHEDULED", "ARCHIVED"].includes(e.status ?? "")) continue;
    const start = Date.parse(e.startAt ?? "");
    const end = Date.parse(e.endAt ?? "");
    const dueKind = e.sourceType === "GREETING_TASK" ? "tasks" : e.sourceType === "GREETING_PROJECT" ? "projects" : e.sourceType === "GREETING_REMINDER" ? "workspace-reminders" : undefined;
    if (dueKind && Number.isFinite(start)) { add(e, dueKind, start - 3600000, start + 3600000); continue; }
    if (e.sourceType === "WORKSPACE_MILESTONE" && e.status === "COMPLETED" && (e.date || e.startAt)) {
      const zone = validTimezone(e.timezone ?? undefined) ?? "UTC";
      const instant = new Date(e.startAt ?? "");
      const parts = Number.isFinite(instant.getTime()) ? Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant).map(p => [p.type, p.value])) : null;
      const date = e.date ?? (parts ? `${parts.year}-${parts.month}-${parts.day}` : undefined);
      if (!date) continue;
      const day = localDayStart(date, zone);
      const nextDate = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000);
      const next = Number.isFinite(nextDate.getTime()) ? localDayStart(nextDate.toISOString().slice(0, 10), zone) : undefined;
      if (day !== undefined && next !== undefined) add(e, "achievement", day, next);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (e.sourceType === "EXAM") {
      const zone = validTimezone(e.timezone ?? undefined) ?? "UTC";
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(start).map(p => [p.type, p.value]));
      const date = `${parts.year}-${parts.month}-${parts.day}`;
      const previous = new Date(Date.parse(`${date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
      const day = localDayStart(date, zone) ?? start;
      add(e, "exam-preparation", localDayStart(previous, zone) ?? day - 86400000, day);
      add(e, "exam-day", day, end);
      add(e, "exam-follow-up", end, end + 86400000);
    } else if (e.sourceType === "CONSULTATION") add(e, "appointment", start - 3600000, end);
    else if (e.sourceType.includes("STUDY") && e.purpose === "REST") add(e, "rest", start - 900000, end);
  }
  return result;
}

export function localDayStart(date: string, zone: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !validTimezone(zone)) return undefined;
  const base = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(base)) return undefined;
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  const key = (time: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(time).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  let low = base - 86400000, high = base + 86400000;
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (key(mid) < date) low = mid; else high = mid; }
  return key(high) === date ? high : undefined;
}

export function configuredGreetingOccasions(prefs: GreetingPreferences, zone?: string, now?: Date): VerifiedOccasion[] {
  if (!validTimezone(zone)) return [];
  const parts = now && Number.isFinite(now.getTime()) ? Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map(p => [p.type, p.value])) : null;
  const today = parts ? `${parts.year}-${parts.month}-${parts.day}` : undefined;
  return (prefs.configuredOccasions ?? []).flatMap(item => {
    if (today && item.date !== today) return [];
    if (!item.enabled || !["birthday", "anniversary", "holiday", "custom", "achievement", "appointment", "rest"].includes(item.kind) || !item.message?.trim()) return [];
    if (item.startTime || item.endTime) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(item.startTime ?? "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.endTime ?? "")) return [];
      const [year, month, day] = item.date.split("-").map(Number);
      const [sh, sm] = item.startTime!.split(":").map(Number);
      const [eh, em] = item.endTime!.split(":").map(Number);
      try {
        const starts = getZonedDateTimeCandidates(year, month, day, sh, sm, zone!);
        const ends = getZonedDateTimeCandidates(year, month, day, eh, em, zone!);
        if (starts.length !== 1 || ends.length !== 1 || ends[0] <= starts[0]) return [];
        return [{ id: item.id, kind: item.kind, message: item.message.slice(0, 120), startsAt: starts[0].toISOString(), endsAt: ends[0].toISOString(), verified: true, enabled: true, personal: item.kind !== "holiday" }];
      } catch { return []; }
    }
    const start = localDayStart(item.date, zone!);
    const nextDate = new Date(Date.parse(`${item.date}T00:00:00Z`) + 86400000);
    const end = Number.isFinite(nextDate.getTime()) ? localDayStart(nextDate.toISOString().slice(0, 10), zone!) : undefined;
    if (start === undefined || end === undefined) return [];
    return [{ id: item.id, kind: item.kind, message: item.message.slice(0, 120), startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(), verified: true, enabled: true, personal: item.kind !== "holiday" }];
  });
}
