"use client";
import { useState } from "react";
import type { GreetingPreferences, OccasionKind } from "@/lib/contextual-personalization";
import type { PersonalizationLocale } from "@/lib/personalization-locales";
import { formatGreetingTemplate, greetingMessageKinds, greetingTemplates } from "@/lib/greeting-message-library";

const labels: Record<PersonalizationLocale, Record<OccasionKind, string>> = {
  en: { "exam-preparation": "Exam preparation", "exam-day": "Exam day", "exam-follow-up": "After an exam", achievement: "Achievement", birthday: "Birthday", anniversary: "Anniversary", appointment: "Appointment", holiday: "Holiday", rest: "Rest", custom: "Custom occasion", tasks: "Tasks", projects: "Projects", "workspace-reminders": "Workspace reminders" },
  sw: { "exam-preparation": "Maandalizi ya mtihani", "exam-day": "Siku ya mtihani", "exam-follow-up": "Baada ya mtihani", achievement: "Mafanikio", birthday: "Siku ya kuzaliwa", anniversary: "Kumbukumbu ya mwaka", appointment: "Miadi", holiday: "Sikukuu", rest: "Mapumziko", custom: "Tukio maalumu", tasks: "Kazi", projects: "Miradi", "workspace-reminders": "Vikumbusho vya kazi" },
};
const copy = {
  en: { heading: "Personal message library", help: "Choose a message for each occasion. Leave it blank to use the standard greeting.", occasion: "Occasion", preset: "Use a library message", choose: "Choose a message", edit: "Your message", preview: "Example", token: "Use {title} for the occasion name when available.", clear: "Use standard greeting", example: "your milestone" },
  sw: { heading: "Maktaba ya ujumbe binafsi", help: "Chagua ujumbe kwa kila tukio. Acha wazi kutumia salamu ya kawaida.", occasion: "Tukio", preset: "Tumia ujumbe wa maktaba", choose: "Chagua ujumbe", edit: "Ujumbe wako", preview: "Mfano", token: "Tumia {title} kwa jina la tukio likipatikana.", clear: "Tumia salamu ya kawaida", example: "mafanikio yako" },
};
export function GreetingMessageLibrary({ locale, preferences, onChange }: { locale: PersonalizationLocale; preferences: GreetingPreferences; onChange: (patch: Partial<GreetingPreferences>) => void }) {
  const [kind, setKind] = useState<OccasionKind>("exam-preparation");
  const c = copy[locale];
  const value = preferences.occasionMessages?.[kind] ?? "";
  const templates = greetingTemplates(locale, kind);
  const update = (message: string) => onChange({ occasionMessages: { ...preferences.occasionMessages, [kind]: message.slice(0, 120) } });
  return <fieldset className="mt-4 space-y-3 rounded-2xl border border-current/15 p-4">
    <legend className="px-1 font-medium">{c.heading}</legend><p className="text-xs opacity-75">{c.help}</p>
    <label className="block">{c.occasion}<select className="block w-full rounded border border-current/25 p-2" value={kind} onChange={e => setKind(e.target.value as OccasionKind)}>{greetingMessageKinds.map(k => <option key={k} value={k}>{labels[locale][k]}</option>)}</select></label>
    <label className="block">{c.preset}<select className="block w-full rounded border border-current/25 p-2" value="" onChange={e => { if (e.target.value === "0" || e.target.value === "1") update(templates[Number(e.target.value)]); }}><option value="">{c.choose}</option>{templates.map((message, index) => <option key={index} value={index}>{message}</option>)}</select></label>
    <label className="block">{c.edit}<input className="block w-full rounded border border-current/25 p-2" maxLength={120} value={value} onChange={e => update(e.target.value)} /></label>
    <p className="text-xs opacity-75">{c.token}</p><p aria-live="polite">{c.preview} — {formatGreetingTemplate(value || templates[0], c.example)}</p>
    <button type="button" className="underline underline-offset-4" onClick={() => update("")}>{c.clear}</button>
  </fieldset>;
}
