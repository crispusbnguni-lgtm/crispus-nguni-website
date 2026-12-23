import { defaultGreetingPreferences, validTimezone, type GreetingPreferences } from "./contextual-personalization.ts";
import { greetingMessageKinds, readGreetingMessageOverrides } from "./greeting-message-library.ts";
import { supportedPersonalizationLocale } from "./personalization-locales.ts";
import { calendarGreetingKinds } from "./contextual-calendar-occasions.ts";

const bands = ["night", "morning", "afternoon", "evening", "late"] as const;
const kinds = ["birthday", "anniversary", "holiday", "custom", "achievement", "appointment", "rest"] as const;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const bounded = (v: unknown, max: number): string | undefined => typeof v === "string" ? v.slice(0, max) : undefined;

/** Normalize browser caches and server requests with the same bounded contract. */
export function parseGreetingPreferences(value: unknown): GreetingPreferences | null {
  if (!record(value) || typeof value.automatic !== "boolean" || typeof value.useName !== "boolean" || !Array.isArray(value.enabledEvents)) return null;
  if (value.timezone && (typeof value.timezone !== "string" || !validTimezone(value.timezone))) return null;
  const messages = record(value.messages) ? value.messages : {};
  const occasions: NonNullable<GreetingPreferences["configuredOccasions"]> = [];
  if (Array.isArray(value.configuredOccasions)) {
    for (const item of value.configuredOccasions.slice(0, 50)) {
      if (!record(item) || typeof item.id !== "string" || !item.id || item.id.length > 180 ||
        !kinds.includes(item.kind as typeof kinds[number]) || typeof item.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(item.date) || typeof item.message !== "string" ||
        !item.message.trim() || typeof item.enabled !== "boolean") continue;
      occasions.push({ id: item.id, kind: item.kind as typeof kinds[number], date: item.date,
        message: item.message.slice(0, 120), enabled: item.enabled,
        ...(typeof item.startTime === "string" && /^\d{2}:\d{2}$/.test(item.startTime) ? { startTime: item.startTime } : {}),
        ...(typeof item.endTime === "string" && /^\d{2}:\d{2}$/.test(item.endTime) ? { endTime: item.endTime } : {}) });
    }
  }
  const locale = supportedPersonalizationLocale(typeof value.locale === "string" ? value.locale : undefined);
  const overrides = readGreetingMessageOverrides(value.occasionMessages);
  const enabledKinds = Array.isArray(value.enabledKinds) ? value.enabledKinds : [];
  return { ...defaultGreetingPreferences, automatic: value.automatic, useName: value.useName,
    ...(locale ? { locale } : {}), ...(typeof value.timezone === "string" && value.timezone ? { timezone: value.timezone } : {}),
    ...(typeof value.atmosphere === "boolean" ? { atmosphere: value.atmosphere } : {}),
    ...(typeof value.examFocus === "boolean" ? { examFocus: value.examFocus } : {}),
    ...(typeof value.override === "string" ? { override: bounded(value.override, 120) } : {}),
    messages: Object.fromEntries(bands.filter(b => typeof messages[b] === "string").map(b => [b, bounded(messages[b], 120)])),
    occasionMessages: Object.fromEntries(greetingMessageKinds.filter(k => typeof overrides[k] === "string").map(k => [k, overrides[k]])),
    enabledEvents: [...new Set(value.enabledEvents.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 180))].slice(0, 100),
    enabledKinds: calendarGreetingKinds.filter(k => enabledKinds.includes(k)),
    configuredOccasions: occasions };
}
