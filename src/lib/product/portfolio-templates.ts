const SHARED_PUBLIC_CONTENT = ["identity", "story", "education", "career", "skills", "projects", "services", "testimonials", "insights", "media", "timeline", "contact"] as const;

export const PORTFOLIO_TEMPLATES = [
  { id: "professional", name: "Professional", category: "General", layout: "classic", sections: SHARED_PUBLIC_CONTENT },
  { id: "executive-elite", name: "Executive Elite", category: "Leadership", layout: "executive", sections: SHARED_PUBLIC_CONTENT },
  { id: "editorial-biography", name: "Editorial Biography", category: "Editorial", layout: "editorial", sections: SHARED_PUBLIC_CONTENT },
  { id: "liquid-future", name: "Liquid Future", category: "Technology", layout: "liquid", sections: SHARED_PUBLIC_CONTENT },
  { id: "intelligent-bento", name: "Intelligent Bento", category: "General", layout: "bento", sections: SHARED_PUBLIC_CONTENT },
  { id: "cinematic-showcase", name: "Cinematic Showcase", category: "Creative", layout: "cinematic", sections: SHARED_PUBLIC_CONTENT },
  { id: "academic-scholar", name: "Academic Scholar", category: "Academic", layout: "academic", sections: SHARED_PUBLIC_CONTENT },
  { id: "creative-studio", name: "Creative Studio", category: "Creative", layout: "studio", sections: SHARED_PUBLIC_CONTENT },
  { id: "minimal-prestige", name: "Minimal Prestige", category: "General", layout: "minimal", sections: SHARED_PUBLIC_CONTENT },
  { id: "entrepreneur", name: "Entrepreneur", category: "Business", layout: "venture", sections: SHARED_PUBLIC_CONTENT },
  { id: "technology-architect", name: "Technology Architect", category: "Technology", layout: "architect", sections: SHARED_PUBLIC_CONTENT },
  { id: "career-professional", name: "Career Professional", category: "Career", layout: "resume", sections: SHARED_PUBLIC_CONTENT },
  { id: "professional-authority", name: "Professional Authority", category: "Leadership", layout: "authority", sections: SHARED_PUBLIC_CONTENT },
  { id: "legacy-timeline", name: "Legacy Timeline", category: "Career", layout: "timeline", sections: SHARED_PUBLIC_CONTENT },
] as const;

export type PortfolioTemplateId = (typeof PORTFOLIO_TEMPLATES)[number]["id"];
export type PortfolioSectionId = "identity" | "story" | "education" | "career" | "skills" | "projects" | "achievements" | "publications" | "community" | "media" | "services" | "recommendations" | "timeline" | "contact" | "custom" | "insights" | "testimonials";
export const PORTFOLIO_TEMPLATE_SECTION_ORDER: Record<Exclude<PortfolioTemplateId, "professional">, readonly PortfolioSectionId[]> = {
  "executive-elite": ["identity", "career", "skills", "projects", "education", "services", "testimonials", "insights", "story", "media", "timeline", "contact"],
  "editorial-biography": ["identity", "story", "timeline", "career", "education", "insights", "projects", "skills", "testimonials", "services", "media", "contact"],
  "liquid-future": ["identity", "skills", "projects", "career", "services", "education", "media", "insights", "testimonials", "story", "timeline", "contact"],
  "intelligent-bento": ["identity", "skills", "projects", "services", "career", "education", "testimonials", "insights", "media", "story", "timeline", "contact"],
  "cinematic-showcase": ["identity", "media", "projects", "story", "career", "skills", "services", "insights", "testimonials", "education", "timeline", "contact"],
  "academic-scholar": ["identity", "education", "story", "career", "insights", "projects", "skills", "testimonials", "media", "services", "timeline", "contact"],
  "creative-studio": ["identity", "media", "projects", "services", "skills", "story", "testimonials", "career", "education", "insights", "timeline", "contact"],
  "minimal-prestige": ["identity", "story", "career", "education", "projects", "skills", "services", "testimonials", "insights", "media", "timeline", "contact"],
  entrepreneur: ["identity", "story", "services", "projects", "career", "skills", "testimonials", "education", "insights", "media", "timeline", "contact"],
  "technology-architect": ["identity", "skills", "projects", "career", "education", "services", "insights", "media", "testimonials", "story", "timeline", "contact"],
  "career-professional": ["identity", "story", "skills", "career", "education", "projects", "services", "testimonials", "insights", "media", "timeline", "contact"],
  "professional-authority": ["identity", "story", "services", "career", "testimonials", "insights", "projects", "education", "skills", "media", "timeline", "contact"],
  "legacy-timeline": ["identity", "timeline", "career", "education", "projects", "skills", "services", "testimonials", "insights", "media", "story", "contact"],
};
export const PORTFOLIO_SECTION_LABELS: Record<PortfolioSectionId, string> = {
  identity: "Identity", story: "Professional story", education: "Education", career: "Career", skills: "Skills", projects: "Projects", achievements: "Achievements", publications: "Publications", community: "Community", media: "Media", services: "Services", recommendations: "Recommendations", timeline: "Timeline", contact: "Contact", custom: "Custom sections", insights: "Insights", testimonials: "Testimonials",
};

export function resolvePortfolioTemplate(id: string | null | undefined) {
  const template = PORTFOLIO_TEMPLATES.find((candidate) => candidate.id === id);
  return { template: template ?? PORTFOLIO_TEMPLATES[0], requestedId: id ?? "professional", isFallback: !template };
}

// The current PUT endpoint writes directly to the public record. Until an
// isolated draft endpoint is verified, published records must not use it.
export function canSaveThroughLegacyPortfolioEndpoint(published: boolean) {
  return !published;
}

export type PublicPortfolioProjection = { name: string; title: string; bio?: string | null; location?: string | null; profileImage?: string | null; website?: string | null; linkedin?: string | null; phone?: string | null; skills?: readonly { name: string; category?: string | null }[]; projects?: readonly { title: string; description?: string | null; image?: string | null; link?: string | null }[] };
export function projectPublicPortfolio(source: PublicPortfolioProjection): PublicPortfolioProjection {
  return { name: source.name, title: source.title, bio: source.bio ?? null, location: source.location ?? null, profileImage: source.profileImage ?? null, website: source.website ?? null, linkedin: source.linkedin ?? null, phone: source.phone ?? null, skills: source.skills?.map(({ name, category }) => ({ name, category: category ?? null })), projects: source.projects?.map(({ title, description, image, link }) => ({ title, description: description ?? null, image: image ?? null, link: link ?? null })) };
}
