/** This cookie stores only a non-sensitive language selection, scoped by authenticated account. */
export function personalizationLocaleCookie(accountId: string) {
  return `crispus-greeting-locale-${encodeURIComponent(accountId)}`;
}
export function writePersonalizationLocaleCookie(accountId: string, locale?: "en" | "sw") {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${personalizationLocaleCookie(accountId)}=${locale ?? ""}; Path=/; SameSite=Lax; Max-Age=${locale ? 31536000 : 0}${secure}`;
}
