import type { OccasionKind } from "./contextual-personalization.ts";
import type { PersonalizationLocale } from "./personalization-locales.ts";

type Variants = readonly [string, string];
const library: Record<PersonalizationLocale, Record<OccasionKind, Variants>> = {
  en: {
    "exam-preparation": ["Your exam preparation is underway", "One study session at a time. You’ve got this"],
    "exam-day": ["Today is your exam day. All the best", "Take a breath and trust your preparation"],
    "exam-follow-up": ["Your exam is complete. Take a moment to reflect", "Well done finishing your exam. Make time to rest"],
    achievement: ["Congratulations on {title}", "Celebrate your progress: {title}"],
    birthday: ["Happy birthday", "Wishing you a wonderful birthday"],
    anniversary: ["Happy anniversary", "Wishing you a meaningful anniversary"],
    appointment: ["Your appointment is coming up", "A little reminder to prepare for your appointment"],
    holiday: ["Enjoy the holiday", "Wishing you a peaceful holiday"],
    rest: ["This is your scheduled rest time", "Take a moment to recharge"],
    custom: ["A reminder for {title}", "Your planned moment is here: {title}"],
    tasks: ["Your tasks are ready to review", "Choose one task to focus on next"],
    projects: ["Your project update is ready", "Take the next step on your project"],
    "workspace-reminders": ["You have a workspace reminder", "Review your upcoming workspace plans"],
  },
  sw: {
    "exam-preparation": ["Maandalizi yako ya mtihani yanaendelea", "Soma hatua kwa hatua. Unaweza"],
    "exam-day": ["Leo ni siku ya mtihani wako. Kila la heri", "Tulia na uamini maandalizi yako"],
    "exam-follow-up": ["Mtihani wako umekamilika. Tafakari maendeleo yako", "Hongera kwa kumaliza mtihani. Pata muda wa kupumzika"],
    achievement: ["Hongera kwa {title}", "Sherehekea maendeleo yako: {title}"],
    birthday: ["Heri ya siku ya kuzaliwa", "Nakutakia siku nzuri ya kuzaliwa"],
    anniversary: ["Heri ya kumbukumbu ya mwaka", "Nakutakia kumbukumbu yenye furaha"],
    appointment: ["Miadi yako inakaribia", "Kumbuka kujiandaa kwa miadi yako"],
    holiday: ["Furahia sikukuu", "Nakutakia sikukuu yenye amani"],
    rest: ["Huu ni wakati wako wa kupumzika", "Pata muda wa kutulia na kujipumzisha"],
    custom: ["Kikumbusho kuhusu {title}", "Wakati uliopanga umefika: {title}"],
    tasks: ["Kazi zako ziko tayari kukaguliwa", "Chagua kazi moja ya kuifanyia kazi sasa"],
    projects: ["Taarifa ya mradi wako iko tayari", "Chukua hatua inayofuata katika mradi wako"],
    "workspace-reminders": ["Una kikumbusho cha eneo lako la kazi", "Kagua mipango yako inayokuja ya eneo la kazi"],
  },
};
export const greetingMessageKinds = Object.keys(library.en) as OccasionKind[];
export function greetingTemplates(locale: PersonalizationLocale, kind: OccasionKind): Variants {
  return library[locale][kind] ?? library.en.custom;
}
/** Templates are plain text. Unknown tokens remain visible for correction. */
export function formatGreetingTemplate(template: string, title?: string): string {
  const safeTitle = (title?.trim() || "").slice(0, 80);
  return template.slice(0, 120).replace(/\{title\}/g, safeTitle || "…");
}
export function readGreetingMessageOverrides(value: unknown): Partial<Record<OccasionKind, string>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  return Object.fromEntries(greetingMessageKinds.filter(kind => typeof source[kind] === "string")
    .map(kind => [kind, (source[kind] as string).slice(0, 120)]));
}
