import type { PersonalizationKey, PersonalizationLocale } from "./personalization-locales.ts";
import { formatGreetingTemplate } from "./greeting-message-library.ts";
export type GreetingBand = "night" | "morning" | "afternoon" | "evening" | "late";
export type OccasionKind = "exam-preparation" | "exam-day" | "exam-follow-up" | "achievement" | "birthday" | "anniversary" | "appointment" | "holiday" | "rest" | "custom" | "tasks" | "projects" | "workspace-reminders";
export type VerifiedOccasion = { id: string; kind: OccasionKind; message: string; messageKey?: PersonalizationKey; messageValues?: Record<string, string>; startsAt: string; endsAt: string; verified: boolean; enabled: boolean; personal: boolean; title?: string; reason?: string; href?: string };
export type GreetingPreferences = {
  automatic: boolean; useName: boolean; timezone?: string; override?: string; locale?: PersonalizationLocale;
  messages?: Partial<Record<GreetingBand, string>>; enabledEvents: string[]; enabledKinds?: OccasionKind[]; atmosphere?: boolean; examFocus?: boolean;
  occasionMessages?: Partial<Record<OccasionKind, string>>;
  configuredOccasions?: { id: string; kind: "birthday" | "anniversary" | "holiday" | "custom" | "achievement" | "appointment" | "rest"; date: string; message: string; enabled: boolean; startTime?: string; endTime?: string }[];
};
export const defaultGreetingPreferences: GreetingPreferences = { automatic: false, useName: true, enabledEvents: [] };
export const greetingMessages: Record<GreetingBand, string> = {
  night: "Welcome back", morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening", late: "Welcome back",
};
export function validTimezone(value?: string): string | undefined {
  if (!value) return undefined;
  try { new Intl.DateTimeFormat("en", { timeZone: value }).format(0); return value; } catch { return undefined; }
}
export function greetingBand(hour: number): GreetingBand {
  if (hour < 5) return "night";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  if (hour < 21) return "evening";
  return "late";
}
export function resolveContextualGreeting(input: {
  now: Date; preferences: GreetingPreferences; name?: string | null; browserTimezone?: string; savedTimezone?: string | null;
  occasions?: VerifiedOccasion[]; studioDefault?: string; studioMessages?: Partial<Record<GreetingBand, string>>; studioAtmosphereDefault?: boolean; reducedMotion?: boolean;
  translate?: (key: PersonalizationKey, values?: Record<string, string | number>) => string;
}) {
  const { preferences: p, now } = input;
  const timezone = validTimezone(p.timezone) ?? validTimezone(input.savedTimezone ?? undefined) ?? validTimezone(input.browserTimezone);
  const hour = timezone && Number.isFinite(now.getTime())
    ? Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now)) : undefined;
  const band = hour === undefined ? undefined : greetingBand(hour);
  const time = now.getTime();
  const events = (input.occasions ?? []).filter(e => e.verified && e.enabled && p.enabledEvents.includes(e.id)
    && Date.parse(e.startsAt) <= time && time < Date.parse(e.endsAt) && e.message.trim())
    .sort((a, b) => Number(b.personal) - Number(a.personal) || Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id, "en"));
  const event = p.automatic ? events[0] : undefined;
  const override = p.override?.trim();
  const selectedTemplate = event && !event.personal ? p.occasionMessages?.[event.kind]?.trim() : undefined;
  const translatedEvent = selectedTemplate
    ? formatGreetingTemplate(selectedTemplate, event?.title ?? event?.messageValues?.title)
    : event?.messageKey && input.translate ? input.translate(event.messageKey, event.messageValues) : event?.message.trim();
  const defaultBand = band && input.translate ? input.translate(`band.${band}`) : band ? greetingMessages[band] : "";
  const message = override || translatedEvent || (p.automatic && band ? p.messages?.[band]?.trim() || input.studioMessages?.[band]?.trim() || defaultBand : "")
    || input.studioDefault?.trim() || (input.translate ? input.translate("welcome") : "Welcome back");
  const name = p.useName ? input.name?.trim() : undefined;
  const atmosphereEnabled = p.atmosphere ?? input.studioAtmosphereDefault ?? false;
  return { message: name ? input.translate ? input.translate("named", { message, name }) : `${message}, ${name}` : message, band, timezone, event: override ? undefined : event,
    atmosphere: atmosphereEnabled && band ? band : undefined, motionAllowed: !input.reducedMotion };
}

export type ContextSource = "ACADEMICS" | "TASKS" | "PROJECTS" | "CALENDAR_DIARY";
export type ContextPermissions = Partial<Record<ContextSource, boolean>>;
const sourceByPreference: Partial<Record<OccasionKind, ContextSource>> = {
  "exam-preparation": "ACADEMICS", "exam-day": "ACADEMICS", "exam-follow-up": "ACADEMICS",
  tasks: "TASKS", projects: "PROJECTS", "workspace-reminders": "CALENDAR_DIARY",
};
/** Only request categories the user both selected for greetings and enabled in Personal Intelligence. */
export function resolveGreetingSources(kinds: readonly OccasionKind[], permissions: ContextPermissions): ContextSource[] {
  return [...new Set(kinds.map((kind) => sourceByPreference[kind]).filter((source): source is ContextSource => Boolean(source && permissions[source])))];
}

export function insightMatchesGreetingSources(insight: { evidence?: Array<{ source?: string }> }, sources: readonly ContextSource[]): boolean {
  return (insight.evidence ?? []).some((evidence) => sources.includes(evidence.source as ContextSource));
}

export function greetingPreferenceStorageKey(accountId: string): string {
  return `crispus:greetings:v1:${encodeURIComponent(accountId)}`;
}

export function isExamFocusActive(enabled: boolean | undefined, event?: VerifiedOccasion): boolean {
  return enabled === true && (event?.kind === "exam-preparation" || event?.kind === "exam-day");
}

/** Context treatment follows the existing atmosphere preference and an enabled event only. */
export function contextualAtmosphere(enabled: boolean | undefined, event?: VerifiedOccasion) {
  const supported = ["exam-preparation", "exam-day", "achievement", "appointment", "rest"] as const;
  return enabled === true && event && supported.some(kind => kind === event.kind) ? event.kind : undefined;
}

export type ContextualInsightOption = { id: string; type: string; evidence?: Array<{ source?: string }> };
export function selectContextualInsight<T extends ContextualInsightOption>(insights: readonly T[], sources: readonly ContextSource[], dismissedIds: readonly string[]): T | undefined {
  const priority: Record<string, number> = { SCHEDULE_CONFLICT: 0, OVERDUE: 1, UPCOMING: 2, PERSONAL_CONTEXT: 3 };
  return insights.filter((item) => item.type !== "LIMITATION" && !dismissedIds.includes(item.id) && insightMatchesGreetingSources(item, sources))
    .slice().sort((a, b) => (priority[a.type] ?? 4) - (priority[b.type] ?? 4))[0];
}
