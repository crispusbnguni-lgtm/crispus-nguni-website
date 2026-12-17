export type PersonalizationLocale = "en" | "sw";

export function supportedPersonalizationLocale(value?: string | null): PersonalizationLocale | undefined {
  const language = value?.trim().toLowerCase().split(/[-_]/)[0];
  return language === "en" || language === "sw" ? language : undefined;
}

/** Match browser preferences in quality order; never return an unsupported language. */
export function browserPersonalizationLocale(header?: string | null): PersonalizationLocale {
  const candidates = (header ?? "").split(",").map((entry, index) => {
    const [tag, ...parameters] = entry.trim().split(";");
    const quality = parameters.find(p => p.trim().startsWith("q="));
    const q = quality ? Number(quality.trim().slice(2)) : 1;
    return { locale: supportedPersonalizationLocale(tag), q, index };
  }).filter(item => item.locale && Number.isFinite(item.q) && item.q > 0 && item.q <= 1)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  return candidates[0]?.locale ?? "en";
}

export function personalizationLocale(saved: string | null | undefined, browser: string | null | undefined): PersonalizationLocale {
  return supportedPersonalizationLocale(saved) ?? browserPersonalizationLocale(browser);
}

export const personalizationCatalogs = {
  en: {
    "band.night": "Welcome back", "band.morning": "Good morning", "band.afternoon": "Good afternoon", "band.evening": "Good evening", "band.late": "Welcome back",
    "bandLabel.night": "Night", "bandLabel.morning": "Morning", "bandLabel.afternoon": "Afternoon", "bandLabel.evening": "Evening", "bandLabel.late": "Late night",
    "welcome": "Welcome back", "named": "{{message}}, {{name}}",
    "exam-preparation": "Take a moment to prepare for your examination", "exam-day": "You've got this today", "exam-follow-up": "If useful, review your examination plans",
    "exam-preparation-title": "Prepare for {{title}}", "exam-day-title": "{{title}} is scheduled today", "exam-follow-up-title": "If useful, review your plans after {{title}}",
    "achievement": "Your milestone is on the calendar", "achievement-title": "You recorded completion of {{title}}", "appointment": "You have a scheduled appointment", "rest": "Your scheduled rest time is approaching",
    "custom": "Your calendar event is approaching", "holiday": "A public holiday is on your calendar", "birthday": "Your birthday occasion is enabled", "anniversary": "Your anniversary occasion is enabled",
    "tasks": "A selected task needs attention", "projects": "A selected project has an upcoming milestone", "workspace-reminders": "A selected workspace reminder is approaching",
    "review": "Review your study plan", "enabledOccasions": "From your enabled occasions", "preferences": "Greeting preferences", "language": "Greeting language", "languageBrowser": "Use browser language",
    "automatic": "Automatic greetings", "includeName": "Include my name", "timezone": "Timezone (blank uses workspace or browser)", "override": "Override greeting", "atmosphere": "Time-responsive atmosphere", "preview": "Preview",
    "apply": "Apply", "reset": "Reset", "cancel": "Cancel", "saved": "Saved in this browser for this account.", "storageError": "Browser storage is unavailable. Preferences could not be saved.",
    "invalidTimezone": "Enter a valid IANA timezone.", "examFocus": "Subtle focus atmosphere during enabled exam preparation and exam day greetings",
    "sources": "Academic events and milestones also require their Personal Intelligence permissions.", "localOnly": "Greeting preferences are stored in this browser for this account.",
    "adjustAtmosphere": "Adjust atmosphere in Display Studio", "occasions": "Explicit occasions", "occasionType": "Occasion type", "occasionDate": "Occasion date", "occasionGreeting": "Occasion greeting",
    "addOccasion": "Add enabled occasion", "restStart": "Rest starts", "restEnd": "Rest ends the same day", "occasionHelp": "Add only occasions you want CRISPUS to use. These entries stay in this browser for this account.",
    "invalidOccasion": "Choose a valid date and, for rest, two distinct times on the same day. Ambiguous times need another selection.",
    "studioDefaults": "Dashboard greeting defaults", "studioAutomatic": "Enable automatic greetings by default", "studioAtmosphere": "Default to a restrained time responsive atmosphere on the dashboard", "previewHour": "Preview hour (UTC)", "resetStudio": "Reset greeting defaults",
    "customKind": "Custom", "birthdayKind": "Birthday", "anniversaryKind": "Anniversary", "holidayKind": "Holiday", "achievementKind": "Achievement", "appointmentKind": "Appointment", "restKind": "Rest",
    "suggestion": "Personalized suggestion", "sourceLabel": "From your selected workspace sources", "basedOn": "Based on", "dismiss": "Dismiss", "dismissing": "Dismissing…", "changeSources": "Change sources", "dismissed": "Dismissed for this account.",
    "permissionOff": "Selected sources are permissioned off. Review them in Personal Intelligence.", "dismissError": "Dismissal could not be saved. Change the selected sources in Greeting preferences to pause suggestions in this browser.",
    "suggestionHelp": "This suggestion uses only the enabled records shown above. CRISPUS does not know your complete schedule.",
    "occasionCount_one": "{{count}} occasion", "occasionCount_other": "{{count}} occasions",
    "sourceExams": "Academic preparation and exam dates", "sourceExamDay": "Academic events due today", "sourceFollowup": "Academic follow up after due dates",
    "sourceTasks": "Tasks", "sourceProjects": "Projects and upcoming milestones", "sourceReminders": "Workspace reminders", "sourceAchievements": "Completed project milestones", "sourceAppointments": "Confirmed professional appointments",
    "sourceHelp": "Academic events require Personal Intelligence permissions. Appointments use confirmed bookings. Rest periods can be added as dated occasions. No celebrations are inferred.",
    "dismissalHelp": "Context suggestions require separate source permission in Personal Intelligence. Dismissals use its account-scoped preference service.",
    "dashboardAtmosphere": "Dashboard time atmosphere", "atmosphereHelp": "Preview the local time treatment inside your current dashboard glass. Your glass settings and accessibility preferences remain in effect.",
    "dashboardPreview": "Dashboard preview", "atmospherePreference": "Atmosphere preference", "studioDefault": "Use Studio default", "on": "On", "off": "Off",
    "atmosphereLocal": "This preference is stored in this browser for this account. The inherited default is managed in Welcome Page Studio.",
    "atmosphereSaveError": "Browser storage is unavailable. Your choice could not be saved.",
    "studioDraft": "Draft changes follow the existing Studio save and publish controls.",
  },
  sw: {
    "band.night": "Karibu tena", "band.morning": "Habari za asubuhi", "band.afternoon": "Habari za mchana", "band.evening": "Habari za jioni", "band.late": "Karibu tena",
    "bandLabel.night": "Usiku", "bandLabel.morning": "Asubuhi", "bandLabel.afternoon": "Mchana", "bandLabel.evening": "Jioni", "bandLabel.late": "Usiku wa manane",
    "welcome": "Karibu tena", "named": "{{message}}, {{name}}",
    "exam-preparation": "Chukua muda kujiandaa kwa mtihani wako", "exam-day": "Umejiandaa kwa siku ya leo", "exam-follow-up": "Ukipenda, kagua mipango yako ya mtihani",
    "exam-preparation-title": "Jiandae kwa {{title}}", "exam-day-title": "{{title}} imepangwa leo", "exam-follow-up-title": "Ukipenda, kagua mipango yako baada ya {{title}}",
    "achievement": "Lengo lako muhimu liko kwenye kalenda", "achievement-title": "Umeandika kuwa umekamilisha {{title}}", "appointment": "Una miadi iliyopangwa", "rest": "Muda wako wa kupumzika unakaribia",
    "custom": "Tukio lako la kalenda linakaribia", "holiday": "Sikukuu ya umma iko kwenye kalenda yako", "birthday": "Tukio lako la siku ya kuzaliwa limewezeshwa", "anniversary": "Tukio lako la kumbukumbu limewezeshwa",
    "tasks": "Jukumu ulilochagua linahitaji uangalifu", "projects": "Mradi uliochagua una hatua muhimu inayokaribia", "workspace-reminders": "Kikumbusho ulichochagua kinakaribia",
    "review": "Kagua mpango wako wa masomo", "enabledOccasions": "Kutokana na matukio uliyowezesha", "preferences": "Mapendeleo ya salamu", "language": "Lugha ya salamu", "languageBrowser": "Tumia lugha ya kivinjari",
    "automatic": "Salamu za kiotomatiki", "includeName": "Jumuisha jina langu", "timezone": "Saa za eneo (acha wazi kutumia eneo la kazi au kivinjari)", "override": "Salamu mbadala", "atmosphere": "Mandhari kulingana na wakati", "preview": "Onyesho la awali",
    "apply": "Tumia", "reset": "Weka upya", "cancel": "Ghairi", "saved": "Imehifadhiwa katika kivinjari hiki kwa akaunti hii.", "storageError": "Hifadhi ya kivinjari haipatikani. Mapendeleo hayakuhifadhiwa.",
    "invalidTimezone": "Weka saa halali za eneo la IANA.", "examFocus": "Mandhari tulivu wakati wa maandalizi na siku ya mtihani zilizowezeshwa",
    "sources": "Matukio ya masomo na hatua muhimu pia yanahitaji ruhusa za Personal Intelligence.", "localOnly": "Mapendeleo ya salamu yamehifadhiwa katika kivinjari hiki kwa akaunti hii.",
    "adjustAtmosphere": "Rekebisha mandhari katika Display Studio", "occasions": "Matukio yaliyochaguliwa", "occasionType": "Aina ya tukio", "occasionDate": "Tarehe ya tukio", "occasionGreeting": "Salamu ya tukio",
    "addOccasion": "Ongeza tukio lililowezeshwa", "restStart": "Mwanzo wa mapumziko", "restEnd": "Mwisho wa mapumziko siku hiyo", "occasionHelp": "Ongeza matukio unayotaka CRISPUS itumie pekee. Yanabaki katika kivinjari hiki kwa akaunti hii.",
    "invalidOccasion": "Chagua tarehe halali na, kwa mapumziko, nyakati mbili tofauti siku hiyo. Nyakati zisizo wazi zinahitaji kuchaguliwa tena.",
    "studioDefaults": "Salamu chaguo-msingi za dashibodi", "studioAutomatic": "Washa salamu za kiotomatiki kwa chaguo-msingi", "studioAtmosphere": "Weka mandhari tulivu kulingana na wakati kwenye dashibodi", "previewHour": "Saa ya onyesho (UTC)", "resetStudio": "Weka upya salamu chaguo-msingi",
    "customKind": "Maalumu", "birthdayKind": "Siku ya kuzaliwa", "anniversaryKind": "Kumbukumbu", "holidayKind": "Sikukuu", "achievementKind": "Mafanikio", "appointmentKind": "Miadi", "restKind": "Mapumziko",
    "suggestion": "Pendekezo binafsi", "sourceLabel": "Kutoka vyanzo vya eneo la kazi ulivyochagua", "basedOn": "Kulingana na", "dismiss": "Ondoa", "dismissing": "Inaondoa…", "changeSources": "Badilisha vyanzo", "dismissed": "Limeondolewa kwa akaunti hii.",
    "permissionOff": "Ruhusa za vyanzo ulivyochagua zimezimwa. Vikague katika Personal Intelligence.", "dismissError": "Pendekezo halikuondolewa. Badilisha vyanzo katika mapendeleo ya salamu ili kusitisha mapendekezo hapa.",
    "suggestionHelp": "Pendekezo hili linatumia rekodi ulizowezesha tu. CRISPUS haijui ratiba yako yote.",
    "occasionCount_one": "Tukio {{count}}", "occasionCount_other": "Matukio {{count}}",
    "sourceExams": "Maandalizi na tarehe za mitihani", "sourceExamDay": "Matukio ya masomo yanayotarajiwa leo", "sourceFollowup": "Ufuatiliaji wa masomo baada ya tarehe zilizopangwa",
    "sourceTasks": "Majukumu", "sourceProjects": "Miradi na hatua muhimu zinazokaribia", "sourceReminders": "Vikumbusho vya eneo la kazi", "sourceAchievements": "Hatua za miradi zilizokamilika", "sourceAppointments": "Miadi ya kitaalamu iliyothibitishwa",
    "sourceHelp": "Matukio ya masomo yanahitaji ruhusa za Personal Intelligence. Miadi inategemea nafasi zilizothibitishwa. Unaweza kuongeza mapumziko yenye tarehe. Sherehe hazikadiriwi.",
    "dismissalHelp": "Mapendekezo yanahitaji ruhusa tofauti za vyanzo katika Personal Intelligence. Kuondoa mapendekezo hutumia mapendeleo ya akaunti yake.",
    "dashboardAtmosphere": "Mandhari ya wakati wa dashibodi", "atmosphereHelp": "Hakiki mandhari ya wakati wa eneo ndani ya glasi ya dashibodi. Mipangilio ya glasi na ufikivu inaendelea kutumika.",
    "dashboardPreview": "Hakikisho la dashibodi", "atmospherePreference": "Mapendeleo ya mandhari", "studioDefault": "Tumia chaguo-msingi la Studio", "on": "Washa", "off": "Zima",
    "atmosphereLocal": "Mapendeleo haya yanahifadhiwa katika kivinjari hiki kwa akaunti hii. Chaguo-msingi linadhibitiwa katika Welcome Page Studio.",
    "atmosphereSaveError": "Hifadhi ya kivinjari haipatikani. Chaguo halikuhifadhiwa.",
    "studioDraft": "Mabadiliko ya rasimu yanatumia vidhibiti vya kuhifadhi na kuchapisha vya Studio.",
  },
} as const;

export type PersonalizationKey = keyof typeof personalizationCatalogs.en;
