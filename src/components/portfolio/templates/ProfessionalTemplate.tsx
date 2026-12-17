import { HeroSection } from "../sections/HeroSection";
import { AboutSection } from "../sections/AboutSection";
import { ServicesSection } from "../sections/ServicesSection";
import { ExperienceSection } from "../sections/ExperienceSection";
import { EducationSection } from "../sections/EducationSection";
import { SkillsSection } from "../sections/SkillsSection";
import { ProjectsSection } from "../sections/ProjectsSection";
import { TestimonialsSection } from "../sections/TestimonialsSection";
import { InsightsSection } from "../sections/InsightsSection";
import { safePortfolioExternalLink, safePortfolioPhoneHref } from "@/lib/portfolio-public";
import { PublicPortfolioActions } from "./PublicPortfolioActions";
import { SocialProfileLinks } from "./SocialProfileLinks";
import { resolvePublishedSocialProfiles } from "@/lib/product/social-profiles";
import { PortfolioMediaSection, PortfolioTimelineSection } from "./PortfolioShowcaseSections";

type ProfessionalTemplateProps = {
  portfolio: PortfolioData;
  publicOrigin?: string | null;
};

export type PortfolioData = {
  slug: string;
  published?: boolean;
  name: string;
  title: string;
  bio: string | null;
  profileImage: string | null;
  location: string | null;
  phone: string | null;
  website: string | null;
  linkedin: string | null;
  instagram: string | null;
  facebook: string | null;
  youtube: string | null;
  tiktok: string | null;
  whatsapp: string | null;

  services: {
    id: string;
    title: string;
    description: string | null;
    icon: string | null;
    price: string | null;
    link: string | null;
  }[];

  experiences: {
    id: string;
    jobTitle: string;
    company: string;
    employmentType: string | null;
    location: string | null;
    startDate: Date;
    endDate: Date | null;
    current: boolean;
    description: string | null;
    sortOrder: number;
  }[];

  education: {
    id: string;
    institution: string;
    degree: string;
    field: string | null;
    location: string | null;
    startDate: Date;
    endDate: Date | null;
    current: boolean;
    description: string | null;
    sortOrder: number;
  }[];

  skills: {
    id: string;
    name: string;
    category: string | null;
    level: string | null;
    description: string | null;
    sortOrder: number;
  }[];

  projects: {
    id: string;
    title: string;
    description: string | null;
    image: string | null;
    link: string | null;
    category: string | null;
    technologies: string | null;
    featured: boolean;
    sortOrder: number;
  }[];

  testimonials: {
    id: string;
    name: string;
    role: string | null;
    company: string | null;
    message: string;
    image: string | null;
    rating: number | null;
    featured: boolean;
    sortOrder: number;
  }[];

  insights: {
    id: string;
    title: string;
    slug: string;
    excerpt: string | null;
    coverImage: string | null;
    category: string | null;
    published: boolean;
    featured: boolean;
    publishedAt: Date | null;
    sortOrder: number;
  }[];

  showHero: boolean;
  showAbout: boolean;
  showServices: boolean;
  showExperience: boolean;
  showEducation: boolean;
  showSkills: boolean;
  showProjects: boolean;
  showTestimonials: boolean;
  showInsights: boolean;
  showContact: boolean;
};

export function ProfessionalTemplate({
  portfolio,
  publicOrigin = null,
}: ProfessionalTemplateProps) {
  const socialProfiles = resolvePublishedSocialProfiles({
    profiles: { linkedin: portfolio.linkedin, instagram: portfolio.instagram, facebook: portfolio.facebook, youtube: portfolio.youtube, tiktok: portfolio.tiktok },
    published: portfolio.published === true,
    showContact: portfolio.showContact,
  });
  const website = safePortfolioExternalLink(portfolio.website);
  return (
    <>
      {portfolio.showHero && (
        <HeroSection
          name={portfolio.name}
          title={portfolio.title}
          bio={portfolio.bio}
          profileImage={portfolio.profileImage}
          location={portfolio.location}
        />
      )}

      {portfolio.showAbout && (
        <AboutSection
          name={portfolio.name}
          bio={portfolio.bio}
          location={portfolio.location}
        />
      )}

      {portfolio.showServices && (
        <ServicesSection services={portfolio.services} />
      )}

      {portfolio.showExperience && (
        <ExperienceSection experiences={portfolio.experiences} />
      )}

      <PortfolioTimelineSection portfolio={portfolio} />

      {portfolio.showEducation && (
        <EducationSection education={portfolio.education} />
      )}

      {portfolio.showSkills && (
        <SkillsSection skills={portfolio.skills} />
      )}

      {portfolio.showProjects && (
        <ProjectsSection projects={portfolio.projects} />
      )}

      <PortfolioMediaSection portfolio={portfolio} />

      {portfolio.showTestimonials && (
        <TestimonialsSection
          testimonials={portfolio.testimonials}
        />
      )}

      {portfolio.showInsights && (
        <InsightsSection insights={portfolio.insights} portfolioSlug={portfolio.slug} />
      )}

      {portfolio.showContact && (
        <section
          id="contact"
          className="border-t border-white/5 px-6 py-24 sm:py-32"
        >
          <div className="mx-auto max-w-7xl">
            <p className="text-sm font-medium uppercase tracking-[0.3em] text-[#D9A441]">
              Contact
            </p>

            <h2 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">
              Let&apos;s Connect
            </h2>

            <p className="mt-6 max-w-2xl text-lg leading-8 text-white/50">
              Get in touch to discuss professional opportunities,
              collaborations, services or enquiries.
            </p>

            <div className="mt-8 flex flex-wrap gap-4">
              <a
                href={`/p/${portfolio.slug}/consultation`}
                className="rounded-full bg-[#D9A441] px-6 py-3.5 text-sm font-semibold text-black transition hover:bg-[#e8b957] hover:shadow-[0_0_30px_rgba(217,164,65,0.25)]"
              >
                Book a Consultation
              </a>

              {safePortfolioPhoneHref(portfolio.phone) && (
                <a
                  href={safePortfolioPhoneHref(portfolio.phone)!}
                  className="rounded-full bg-[#126BFF] px-6 py-3.5 text-sm font-medium transition hover:bg-[#2477ff] hover:shadow-[0_0_30px_rgba(18,107,255,0.3)]"
                >
                  Call
                </a>
              )}

              {safePortfolioExternalLink(portfolio.whatsapp) && (
                <a
                  href={safePortfolioExternalLink(portfolio.whatsapp)!}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-white/10 bg-white/5 px-6 py-3.5 text-sm font-medium transition hover:bg-white/10"
                >
                  WhatsApp
                </a>
              )}

            </div>

            {(website || socialProfiles.length > 0) && <div className="mt-10">
              <h3 className="text-sm font-semibold uppercase tracking-[0.2em] text-white/55">Online presence</h3>
              {website && (
                <p className="mt-3"><a href={website} target="_blank" rel="noopener noreferrer" className="text-sm underline decoration-white/30 underline-offset-4 hover:decoration-white">Website</a></p>
              )}
              <SocialProfileLinks
                profiles={{ linkedin: portfolio.linkedin, instagram: portfolio.instagram, facebook: portfolio.facebook, youtube: portfolio.youtube, tiktok: portfolio.tiktok }}
                published={portfolio.published === true}
                showContact={portfolio.showContact}
              />
            </div>}
          </div>
        </section>
      )}

      <PublicPortfolioActions name={portfolio.name} title={portfolio.title} slug={portfolio.slug} contactAvailable={portfolio.showContact} publicOrigin={publicOrigin} />
    </>
  );
}
