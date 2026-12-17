"use client";

import { useTranslation } from "react-i18next";
import { personalizationInstance, personalizationText } from "@/lib/personalization-i18n";
import type { PersonalizationKey, PersonalizationLocale } from "@/lib/personalization-locales";

export function usePersonalizationText(locale: PersonalizationLocale) {
  // Supply the fixed instance explicitly so concurrent requests/accounts cannot change language globally.
  useTranslation("translation", { i18n: personalizationInstance(locale), useSuspense: false });
  return (key: PersonalizationKey | "occasionCount", values?: Record<string, string | number>) => personalizationText(locale, key, values);
}
