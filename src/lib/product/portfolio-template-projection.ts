import type { PortfolioData } from "@/components/portfolio/templates/ProfessionalTemplate";

// Rebuild a minimal allowlisted record instead of forwarding arbitrary fields.
// The source type is the public /p/[slug] query projection, never a workspace row.
export function projectPortfolioForTemplate(source: PortfolioData): PortfolioData {
  return {
    slug: source.slug,
    published: source.published,
    name: source.name,
    title: source.title,
    bio: source.bio,
    profileImage: source.profileImage,
    location: source.location,
    phone: source.phone,
    website: source.website,
    linkedin: source.linkedin,
    instagram: source.instagram,
    facebook: source.facebook,
    youtube: source.youtube,
    tiktok: source.tiktok,
    whatsapp: source.whatsapp,
    services: source.services.map(({ id, title, description, icon, price, link }) => ({ id, title, description, icon, price, link })),
    experiences: source.experiences.map(({ id, jobTitle, company, employmentType, location, startDate, endDate, current, description, sortOrder }) => ({ id, jobTitle, company, employmentType, location, startDate, endDate, current, description, sortOrder })),
    education: source.education.map(({ id, institution, degree, field, location, startDate, endDate, current, description, sortOrder }) => ({ id, institution, degree, field, location, startDate, endDate, current, description, sortOrder })),
    skills: source.skills.map(({ id, name, category, level, description, sortOrder }) => ({ id, name, category, level, description, sortOrder })),
    projects: source.projects.map(({ id, title, description, image, link, category, technologies, featured, sortOrder }) => ({ id, title, description, image, link, category, technologies, featured, sortOrder })),
    testimonials: source.testimonials.map(({ id, name, role, company, message, image, rating, featured, sortOrder }) => ({ id, name, role, company, message, image, rating, featured, sortOrder })),
    insights: source.insights.map(({ id, title, slug, excerpt, coverImage, category, published, featured, publishedAt, sortOrder }) => ({ id, title, slug, excerpt, coverImage, category, published, featured, publishedAt, sortOrder })),
    showHero: source.showHero,
    showAbout: source.showAbout,
    showServices: source.showServices,
    showExperience: source.showExperience,
    showEducation: source.showEducation,
    showSkills: source.showSkills,
    showProjects: source.showProjects,
    showTestimonials: source.showTestimonials,
    showInsights: source.showInsights,
    showContact: source.showContact,
  };
}
