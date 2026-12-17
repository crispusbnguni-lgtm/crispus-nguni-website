"use client";

import type { ReactNode } from "react";
import { AboutSection } from "@/components/portfolio/sections/AboutSection";
import { EducationSection } from "@/components/portfolio/sections/EducationSection";
import { ExperienceSection } from "@/components/portfolio/sections/ExperienceSection";
import { HeroSection } from "@/components/portfolio/sections/HeroSection";
import { InsightsSection } from "@/components/portfolio/sections/InsightsSection";
import { ProjectsSection } from "@/components/portfolio/sections/ProjectsSection";
import { ServicesSection } from "@/components/portfolio/sections/ServicesSection";
import { SkillsSection } from "@/components/portfolio/sections/SkillsSection";
import { TestimonialsSection } from "@/components/portfolio/sections/TestimonialsSection";
import { safePortfolioExternalLink, safePortfolioPhoneHref } from "@/lib/portfolio-public";
import { PORTFOLIO_TEMPLATE_SECTION_ORDER, resolvePortfolioTemplate, type PortfolioSectionId } from "@/lib/product/portfolio-templates";
import { projectPortfolioForTemplate } from "@/lib/product/portfolio-template-projection";
import type { PortfolioData } from "./ProfessionalTemplate";
import { PublicPortfolioActions } from "./PublicPortfolioActions";
import { SocialProfileLinks } from "./SocialProfileLinks";
import { PortfolioDestinationTabs } from "./PortfolioDestinationTabs";
import { resolvePublishedSocialProfiles } from "@/lib/product/social-profiles";
import { PortfolioMediaSection, PortfolioTimelineSection } from "./PortfolioShowcaseSections";
import styles from "./ProductPortfolioRenderer.module.css";
import { ProfessionalHero } from "./ProfessionalHero";
import { ArrowUpRight, CalendarDays, Globe2, MessageCircle, Phone } from "lucide-react";

export type ProductPortfolioDocumentProps = { templateId: string | null | undefined; portfolio: PortfolioData; publicOrigin?: string | null; previewMode?: boolean };

function contactSection(portfolio: PortfolioData, previewMode: boolean, professional: boolean) {
  if (!portfolio.showContact) return null;
  const phone = safePortfolioPhoneHref(portfolio.phone);
  const website = safePortfolioExternalLink(portfolio.website);
  const whatsapp = safePortfolioExternalLink(portfolio.whatsapp);
  const published = portfolio.published === true || previewMode;
  const socialProfiles = resolvePublishedSocialProfiles({ profiles: { linkedin: portfolio.linkedin, instagram: portfolio.instagram, facebook: portfolio.facebook, youtube: portfolio.youtube, tiktok: portfolio.tiktok }, published, showContact: portfolio.showContact });
  if (!professional) return <section id="contact" className={styles.contact}><div className={styles.contactInner}><p className={styles.eyebrow}>Contact</p><h2>Professional enquiries</h2><div className={styles.contactLinks}><a href={`/p/${encodeURIComponent(portfolio.slug)}/consultation`}>Book a consultation</a>{phone && <a href={phone}>Call</a>}{whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>}</div>{(website || socialProfiles.length > 0) && <div className="mt-5"><h3 className="text-sm font-semibold uppercase tracking-[.14em]">Online presence</h3>{website && <p className="mt-2"><a href={website} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Website</a></p>}<SocialProfileLinks profiles={{ linkedin: portfolio.linkedin, instagram: portfolio.instagram, facebook: portfolio.facebook, youtube: portfolio.youtube, tiktok: portfolio.tiktok }} published={published} showContact={portfolio.showContact} compact /></div>}</div></section>;
  return (
    <section id="contact" className={styles.contact}>
      <div className={styles.contactInner}>
        <p className={styles.eyebrow}>Contact</p>
        <h2>Professional enquiries</h2>
        <div className={styles.contactLinks}>
          <a href={`/p/${encodeURIComponent(portfolio.slug)}/consultation`}>
            <CalendarDays aria-hidden="true" size={18} />
            <span>Book a consultation</span>
            <ArrowUpRight aria-hidden="true" size={15} />
          </a>
          {phone && <a href={phone}><Phone aria-hidden="true" size={18} /><span>Call</span></a>}
          {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" size={18} /><span>WhatsApp</span><ArrowUpRight aria-hidden="true" size={15} /></a>}
        </div>
        {(website || socialProfiles.length > 0) && (
          <div className={styles.onlinePresence}>
            <h3>Online presence</h3>
            {website && <a href={website} target="_blank" rel="noopener noreferrer" className={styles.websiteLink}><Globe2 aria-hidden="true" size={18} /><span>Website</span><ArrowUpRight aria-hidden="true" size={15} /></a>}
            <SocialProfileLinks profiles={{ linkedin: portfolio.linkedin, instagram: portfolio.instagram, facebook: portfolio.facebook, youtube: portfolio.youtube, tiktok: portfolio.tiktok }} published={published} showContact={portfolio.showContact} compact surface={false} />
          </div>
        )}
      </div>
    </section>
  );
}

export function ProductPortfolioDocument({ templateId, portfolio: input, publicOrigin = null, previewMode = false }: ProductPortfolioDocumentProps) {
  const resolved = resolvePortfolioTemplate(templateId);
  const portfolio = projectPortfolioForTemplate(input);
  const nodes: Partial<Record<PortfolioSectionId, ReactNode>> = {
    identity: portfolio.showHero ? (resolved.template.id === "professional" ? <ProfessionalHero name={portfolio.name} title={portfolio.title} bio={portfolio.bio} profileImage={portfolio.profileImage} location={portfolio.location} contactAvailable={portfolio.showContact} /> : <HeroSection name={portfolio.name} title={portfolio.title} bio={portfolio.bio} profileImage={portfolio.profileImage} location={portfolio.location} />) : undefined,
    story: portfolio.showAbout && Boolean(portfolio.bio?.trim() || portfolio.location?.trim()) ? <AboutSection name={portfolio.name} bio={portfolio.bio} location={resolved.template.id === "professional" ? null : portfolio.location} /> : undefined,
    education: portfolio.showEducation && portfolio.education.length ? <EducationSection education={portfolio.education} /> : undefined,
    career: portfolio.showExperience && portfolio.experiences.length ? <ExperienceSection experiences={portfolio.experiences} /> : undefined,
    skills: portfolio.showSkills && portfolio.skills.length ? <SkillsSection skills={portfolio.skills} /> : undefined,
    projects: portfolio.showProjects && portfolio.projects.length ? <ProjectsSection projects={portfolio.projects} /> : undefined,
    services: portfolio.showServices && portfolio.services.length ? <ServicesSection services={portfolio.services} /> : undefined,
    insights: portfolio.showInsights && portfolio.insights.some((insight) => insight.published) ? <InsightsSection insights={portfolio.insights} portfolioSlug={portfolio.slug} /> : undefined,
    testimonials: portfolio.showTestimonials && portfolio.testimonials.length ? <TestimonialsSection testimonials={portfolio.testimonials} /> : undefined,
    timeline: (portfolio.showExperience && portfolio.experiences.length > 0) || (portfolio.showEducation && portfolio.education.length > 0) ? <PortfolioTimelineSection portfolio={portfolio} /> : undefined,
    media: (portfolio.showHero && Boolean(portfolio.profileImage)) || (portfolio.showProjects && portfolio.projects.some((project) => project.image)) ? <PortfolioMediaSection portfolio={portfolio} /> : undefined,
    contact: contactSection(portfolio, previewMode, resolved.template.id === "professional") ?? undefined,
  };
  const selected = resolved.template.id === "professional" ? ["identity", "story", "career", "education", "skills", "projects", "services", "insights", "testimonials", "timeline", "contact"] as const : PORTFOLIO_TEMPLATE_SECTION_ORDER[resolved.template.id];
  const available = selected.filter((section) => Boolean(nodes[section]));
  return <><main className={`${styles.portfolio} ${styles[resolved.template.layout]} ${resolved.template.id === "professional" ? styles.professional : ""}`} data-template={resolved.template.id} data-template-fallback={resolved.isFallback || undefined} data-requested-template={resolved.requestedId}>
    <PortfolioDestinationTabs templateId={resolved.template.id} available={available} panels={nodes} professional={resolved.template.id === "professional"} />
    {!available.length && <div className={styles.empty}><p className={styles.eyebrow}>Portfolio</p><h1>{portfolio.name}</h1><p>{portfolio.title}</p><p>This profile has not added public content to this view yet.</p></div>}
  </main>{!previewMode && <PublicPortfolioActions name={portfolio.name} title={portfolio.title} slug={portfolio.slug} contactAvailable={portfolio.showContact} publicOrigin={publicOrigin} professional={resolved.template.id === "professional"} />}</>;
}
