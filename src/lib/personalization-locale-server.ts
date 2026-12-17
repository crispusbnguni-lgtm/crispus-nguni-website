import "server-only";
import { cookies, headers } from "next/headers";
import { browserPersonalizationLocale, personalizationLocale } from "./personalization-locales";
import { personalizationLocaleCookie } from "./personalization-locale-cookie";

export async function accountPersonalizationLocales(accountId: string) {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  const language = requestHeaders.get("accept-language");
  return { locale: personalizationLocale(cookieStore.get(personalizationLocaleCookie(accountId))?.value, language), browserLocale: browserPersonalizationLocale(language) };
}
