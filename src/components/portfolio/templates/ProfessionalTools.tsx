"use client";

import { parseStudioPreferences } from "@/lib/portfolio-studio-preferences";

import { useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import type { PortfolioData } from "./ProfessionalTemplate";
import { createVCard, type ContactCardSelection } from "@/lib/product/vcard-export";
import { PROFESSIONAL_CV_STYLES, PROFESSIONAL_CV_STYLE_CLASS, type ProfessionalCvStyleId } from "@/lib/product/professional-cv-styles";
import { safePortfolioExternalLink, safePortfolioPhoneHref } from "@/lib/portfolio-public";
import { safeSocialProfileUrl } from "@/lib/product/social-profiles";
import styles from "./ProfessionalTools.module.css";

const EMPTY_SELECTION: ContactCardSelection = { phone: false, website: false, linkedin: false, instagram: false, facebook: false, youtube: false, tiktok: false };
const fieldLabel: Record<keyof ContactCardSelection, string> = { phone: "phone", website: "website", linkedin: "LinkedIn", instagram: "Instagram", facebook: "Facebook", youtube: "YouTube", tiktok: "TikTok" };

type ProfessionalPortfolio = Pick<PortfolioData, "slug" | "name" | "title" | "location" | "bio" | "phone" | "website" | "linkedin" | "instagram" | "facebook" | "youtube" | "tiktok" | "showExperience" | "experiences" | "showEducation" | "education" | "showSkills" | "skills">;

export function ProfessionalTools({ portfolio, publicUrl }: { portfolio: ProfessionalPortfolio; publicUrl: string | null }) {
  const [activeTool, setActiveTool] = useState<"card" | "share" | "cv">("card");
  const [cardSelection, setCardSelection] = useState<ContactCardSelection>(EMPTY_SELECTION);
  const [cvSelection, setCvSelection] = useState<ContactCardSelection>(EMPTY_SELECTION);
  const [cvStyle, setCvStyle] = useState<ProfessionalCvStyleId>("classic");
  const [qrResult, setQrResult] = useState<{ url: string; data: string } | null>(null);
  const [message, setMessage] = useState("");
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [views, setViews] = useState<{ day: string; count: number }[]>([]);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsRetry, setSettingsRetry] = useState(0);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadSettings() {
      try {
        const response = await fetch("/api/portfolio-studio", { cache: "no-store" });
        const data = await response.json();
        const preferences = parseStudioPreferences(data.preferences);
        if (!response.ok || !preferences) throw new Error("Studio settings could not be loaded.");
        if (cancelled) return;
        setCardSelection(preferences.cardSelection);
        setCvSelection(preferences.cvSelection);
        setCvStyle(preferences.cvStyle);
        setAnalyticsEnabled(data.analyticsEnabled === true);
        setViews(Array.isArray(data.views) ? data.views : []);
        setSettingsLoaded(true);
      } catch {
        if (!cancelled) setMessage("Studio settings could not be loaded. Retry before saving.");
      }
    }
    void loadSettings();
    return () => { cancelled = true; };
  }, [settingsRetry]);

  async function saveSettings() {
    setSavingSettings(true);
    try {
      const response = await fetch("/api/portfolio-studio", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: { cvStyle, cardSelection, cvSelection }, analyticsEnabled }),
      });
      if (!response.ok) throw new Error();
      setMessage("Studio preferences saved.");
    } catch {
      setMessage("Unable to save studio preferences.");
    } finally { setSavingSettings(false); }
  }

  useEffect(() => {
    let cancelled = false;
    if (!publicUrl) return () => { cancelled = true; };
    QRCode.toDataURL(publicUrl, { errorCorrectionLevel: "Q", margin: 4, width: 280 })
      .then((data) => { if (!cancelled) setQrResult({ url: publicUrl, data }); })
      .catch(() => { if (!cancelled) setMessage("QR preview is unavailable in this browser."); });
    return () => { cancelled = true; };
  }, [publicUrl]);
  const qr = publicUrl && qrResult?.url === publicUrl ? qrResult.data : "";

  function downloadCard() {
    const content = createVCard({ name: portfolio.name, title: portfolio.title, phone: portfolio.phone, website: portfolio.website, linkedin: portfolio.linkedin, instagram: portfolio.instagram, facebook: portfolio.facebook, youtube: portfolio.youtube, tiktok: portfolio.tiktok }, cardSelection);
    const url = URL.createObjectURL(new Blob([content], { type: "text/vcard;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${portfolio.slug || "contact"}.vcf`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyShareLink() {
    if (!publicUrl) return;
    try { await navigator.clipboard.writeText(publicUrl); setMessage("Portfolio link copied."); }
    catch { setMessage("Could not copy the link. Select and copy it manually."); }
  }

  const cvPhone = cvSelection.phone ? safePortfolioPhoneHref(portfolio.phone) : null;
  const cvWebsite = cvSelection.website ? safePortfolioExternalLink(portfolio.website) : null;
  const cvSocials = (["linkedin", "instagram", "facebook", "youtube", "tiktok"] as const).flatMap((platform) => {
    const href = cvSelection[platform] ? safeSocialProfileUrl(platform, portfolio[platform]) : null;
    return href ? [{ platform, label: fieldLabel[platform], href }] : [];
  });
  const selectedCvClass = styles[PROFESSIONAL_CV_STYLE_CLASS[cvStyle]];

  return <section aria-labelledby="professional-tools-heading" className="mx-auto max-w-5xl px-6 py-10">
    <div className="print:hidden">
      <h2 id="professional-tools-heading" className="sr-only">Professional Studio tools</h2>
      <div className="mb-5 rounded-2xl border border-[#85cde6]/15 bg-[#102b43]/25 p-4 text-sm leading-6 text-white/70"><strong className="text-white">Private Studio.</strong> Save your export preferences to your account. Contact details remain excluded unless you select them.</div>
      <div id="professional-analytics" className="mb-5 rounded-2xl border border-white/15 p-4">
        <h3 className="font-semibold">Studio preferences and analytics</h3>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={analyticsEnabled} disabled={!settingsLoaded}
            onChange={event => setAnalyticsEnabled(event.target.checked)} />
          <span>Collect aggregate public portfolio page loads. No visitor identifiers are stored. Counts may include bots and repeat visits.</span>
        </label>
        <p className="mt-2 text-sm text-white/65">Recorded page loads in the last 30 days: {views.reduce((total, day) => total + day.count, 0)}</p>
        {views.length > 0 && <details className="mt-2 text-sm"><summary>Daily counts (UTC)</summary>
          <ul>{views.map(view => <li key={view.day}>{view.day} · {view.count}</li>)}</ul>
        </details>}
        <button type="button" disabled={!settingsLoaded || savingSettings} onClick={() => void saveSettings()}
          className="mt-3 rounded-lg bg-blue-600 px-4 py-2 disabled:opacity-50">{savingSettings ? "Saving..." : "Save studio preferences"}</button>
        {!settingsLoaded && <button type="button" className="ml-3 underline" onClick={() => setSettingsRetry(value => value + 1)}>Retry loading</button>}
      </div>
      <nav role="tablist" aria-label="Professional Studio tools" className="mb-5 flex flex-wrap gap-2">
        {[{ id: "card", label: "Contact card" }, { id: "share", label: "Share and QR" }, { id: "cv", label: "Print CV" }].map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={activeTool === tab.id} aria-controls={`studio-panel-${tab.id}`} onClick={() => setActiveTool(tab.id as typeof activeTool)} className={`min-h-11 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6] ${activeTool === tab.id ? "border-[#85cde6]/50 bg-[#85cde6]/10 text-white" : "border-white/10 text-white/65 hover:bg-white/[.05]"}`}>{tab.label}</button>)}
      </nav>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        {activeTool === "card" && <div role="tabpanel" id="studio-panel-card" aria-label="Contact card" className="rounded-2xl border border-white/10 bg-white/[.04] p-5">
          <h3 className="font-semibold">Digital business card</h3>
          <p className="mt-1 text-sm text-white/65">Choose which public contact details to include. Nothing is selected automatically.</p>
          {(Object.keys(fieldLabel) as (keyof ContactCardSelection)[]).map((field) => <label key={field} className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={cardSelection[field]} onChange={(event) => setCardSelection((current) => ({ ...current, [field]: event.target.checked }))} /> Include {fieldLabel[field]}</label>)}
          <div aria-label="Business card preview" className="mt-4 rounded-xl border border-white/15 bg-black/15 p-4"><p className="font-semibold">{portfolio.name}</p><p className="mt-1 text-xs text-white/55">{portfolio.title}</p>{cardSelection.phone && portfolio.phone && <p className="mt-3 break-all text-xs">{portfolio.phone}</p>}{cardSelection.website && portfolio.website && <p className="mt-1 break-all text-xs">{safePortfolioExternalLink(portfolio.website) ?? "Website is not a safe HTTPS URL."}</p>}{(["linkedin", "instagram", "facebook", "youtube", "tiktok"] as const).map((field) => { const href = cardSelection[field] ? safeSocialProfileUrl(field, portfolio[field]) : null; return href ? <p key={field} className="mt-1 break-all text-xs">{fieldLabel[field]} · {href}</p> : null; })}</div>
          <button type="button" onClick={downloadCard} className="mt-4 min-h-11 rounded-xl bg-[#D9A441] px-4 py-2.5 text-sm font-semibold text-black">Download vCard</button>
        </div>}

        {activeTool === "share" && <div role="tabpanel" id="studio-panel-share" aria-label="Share and QR" className="rounded-2xl border border-white/10 bg-white/[.04] p-5">
          <h3 className="font-semibold">Share and print</h3>
          <p className="mt-1 break-all text-sm text-white/65">{publicUrl || "A verified public portfolio URL is not configured."}</p>
          <div className="mt-3 flex flex-wrap gap-3"><button type="button" onClick={copyShareLink} disabled={!publicUrl} className="min-h-11 rounded-xl border border-white/20 px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50">Copy link</button>{qr && <a href={qr} download={`${portfolio.slug || "portfolio"}-qr.png`} className="inline-flex min-h-11 items-center rounded-xl border border-white/20 px-4 py-2.5 text-sm">Download QR</a>}</div>
          {qr && <Image src={qr} width={160} height={160} unoptimized alt="QR code linking to this portfolio" className="mt-4 rounded-lg bg-white p-2" />}
          {message && <p role="status" className="mt-3 text-sm">{message}</p>}
        </div>}

        {activeTool === "cv" && <div role="tabpanel" id="studio-panel-cv" aria-label="Print CV" className="rounded-2xl border border-white/10 bg-white/[.04] p-5 md:col-span-2">
          <h3 className="font-semibold">Print CV</h3>
          <p className="mt-1 text-sm text-white/60">Choose a print presentation and optional contact details. Nothing is selected automatically; the print CV is private to this browser session.</p>
          <fieldset className="mt-4"><legend className="text-xs font-medium text-white/60">Choose a CV presentation</legend><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{PROFESSIONAL_CV_STYLES.map((style) => { const experience = portfolio.experiences[0]; const education = portfolio.education[0]; return <button key={style.id} type="button" aria-pressed={cvStyle === style.id} onClick={() => setCvStyle(style.id)} className={`min-w-0 rounded-2xl border p-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6] ${cvStyle === style.id ? "border-[#85cde6]/60 bg-[#85cde6]/[.08]" : "border-white/10 hover:border-white/25 hover:bg-white/[.035]"}`}><div className="h-[148px] overflow-hidden rounded-xl border border-white/15 bg-gradient-to-br from-slate-50 to-slate-200 p-[9px]" aria-hidden="true"><div className={`${styles.cv} ${styles[PROFESSIONAL_CV_STYLE_CLASS[style.id]]}`} style={{ width: "8.2in", minHeight: "6.4in", transform: "scale(.24)", transformOrigin: "top left", borderRadius: "3px", background: "#fff", padding: ".42in", boxShadow: "0 8px 20px rgba(0,0,0,.18)" }}><header className={styles.cvHeader}><h1>{portfolio.name || "Your name"}</h1><p>{portfolio.title || "Professional title"}</p>{portfolio.location && <p>{portfolio.location}</p>}</header>{portfolio.showExperience && <section className={styles.cvSection}><h2>Experience</h2>{experience ? <article className={styles.cvEntry}><h3>{experience.jobTitle} · {experience.company}</h3><p>{[experience.location, experience.startDate.getFullYear(), experience.current ? "Present" : experience.endDate?.getFullYear()].filter(Boolean).join(" · ")}</p>{experience.description && <p>{experience.description}</p>}</article> : <p>Experience section · no entries yet</p>}</section>}{portfolio.showEducation && <section className={styles.cvSection}><h2>Education</h2>{education ? <article className={styles.cvEntry}><h3>{education.degree} · {education.institution}</h3><p>{[education.field, education.startDate.getFullYear(), education.current ? "Present" : education.endDate?.getFullYear()].filter(Boolean).join(" · ")}</p></article> : <p>Education section · no entries yet</p>}</section>}</div></div><span className="mt-2 block text-xs font-semibold text-white">{style.label}</span><span className="mt-1 block min-h-8 text-[10px] leading-4 text-white/50">{style.description}</span></button>; })}</div></fieldset>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">{(Object.keys(fieldLabel) as (keyof ContactCardSelection)[]).map((field) => <label key={field} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={cvSelection[field]} onChange={(event) => setCvSelection((current) => ({ ...current, [field]: event.target.checked }))} /> Include {fieldLabel[field]}</label>)}</div>
          <button type="button" onClick={() => window.print()} className="mt-3 min-h-11 rounded-xl border border-white/20 px-4 py-2.5 text-sm">Print CV</button>
        </div>}
      </div>
    </div>

    <article className={`hidden print:block print:bg-white print:p-10 print:text-black ${styles.cv} ${selectedCvClass}`}>
      <header className={styles.cvHeader}><h1>{portfolio.name}</h1><p>{portfolio.title}</p>{portfolio.location && <p>{portfolio.location}</p>}
        {(cvPhone || cvWebsite || cvSocials.length > 0) && <ul className={styles.cvContacts}>{cvPhone && <li>{portfolio.phone}</li>}{cvWebsite && <li>{cvWebsite}</li>}{cvSocials.map(({ platform, href }) => <li key={platform}>{href}</li>)}</ul>}
      </header>
      {portfolio.bio && <section className={styles.cvSection}><h2>Professional profile</h2><p>{portfolio.bio}</p></section>}
      {portfolio.showExperience && portfolio.experiences.length > 0 && <section className={styles.cvSection}><h2>Experience</h2>{portfolio.experiences.map((item) => <article key={item.id} className={styles.cvEntry}><h3>{item.jobTitle} · {item.company}</h3><p>{[item.location, item.employmentType, `${new Date(item.startDate).getFullYear()}–${item.current ? "Present" : item.endDate ? new Date(item.endDate).getFullYear() : ""}`].filter(Boolean).join(" · ")}</p>{item.description && <p>{item.description}</p>}</article>)}</section>}
      {portfolio.showEducation && portfolio.education.length > 0 && <section className={styles.cvSection}><h2>Education</h2>{portfolio.education.map((item) => <article key={item.id} className={styles.cvEntry}><h3>{item.degree} · {item.institution}</h3><p>{[item.field, item.location, `${new Date(item.startDate).getFullYear()}–${item.current ? "Present" : item.endDate ? new Date(item.endDate).getFullYear() : ""}`].filter(Boolean).join(" · ")}</p>{item.description && <p>{item.description}</p>}</article>)}</section>}
      {portfolio.showSkills && portfolio.skills.length > 0 && <section className={styles.cvSection}><h2>Skills</h2><ul className={styles.cvSkills}>{portfolio.skills.map((item) => <li key={item.id}>{item.name}{item.category ? ` · ${item.category}` : ""}{item.level ? ` · ${item.level}` : ""}</li>)}</ul></section>}
    </article>
  </section>;
}
