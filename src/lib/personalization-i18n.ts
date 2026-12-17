import { createInstance } from "i18next";
import { personalizationCatalogs, type PersonalizationKey, type PersonalizationLocale } from "./personalization-locales.ts";

// Instances are fixed to a language. Never mutate a shared server instance per request.
function createPersonalizationInstance(locale: PersonalizationLocale) {
  const instance = createInstance();
  void instance.init({
    lng: locale, fallbackLng: "en", keySeparator: false, initAsync: false,
    resources: { en: { translation: personalizationCatalogs.en }, sw: { translation: personalizationCatalogs.sw } },
    interpolation: { escapeValue: false }, returnNull: false,
  });
  return instance;
}
const instances = { en: createPersonalizationInstance("en"), sw: createPersonalizationInstance("sw") };
export function personalizationInstance(locale: PersonalizationLocale) { return instances[locale]; }
export function personalizationText(locale: PersonalizationLocale, key: PersonalizationKey | "occasionCount", values: Record<string, string | number> = {}) {
  const instance = instances[locale];
  return instance.exists(key, values) ? String(instance.t(key, values)) : String(instance.t("welcome"));
}
export function formatPersonalizationNumber(locale: PersonalizationLocale, number: number) {
  return new Intl.NumberFormat(locale).format(number);
}
export function formatPersonalizationDate(locale: PersonalizationLocale, date: Date, timezone: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: timezone }).format(date);
}
