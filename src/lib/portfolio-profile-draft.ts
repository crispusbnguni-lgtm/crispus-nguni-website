export const PORTFOLIO_SECTION_FLAGS = [
  "showHero", "showAbout", "showServices", "showExperience", "showEducation",
  "showSkills", "showProjects", "showTestimonials", "showInsights", "showContact",
] as const;

export type PortfolioSectionFlag = (typeof PORTFOLIO_SECTION_FLAGS)[number];

export function readSectionVisibility(input: Record<string, unknown>): Partial<Record<PortfolioSectionFlag, boolean>> | null {
  const flags: Partial<Record<PortfolioSectionFlag, boolean>> = {};
  for (const key of PORTFOLIO_SECTION_FLAGS) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "boolean") return null;
    flags[key] = input[key];
  }
  return flags;
}

export function profileWriteMode(published: boolean, intent: unknown): "draft" | "save" | "publish" | "unpublish" {
  if (intent === true) return "publish";
  if (intent === false) return "unpublish";
  return published ? "draft" : "save";
}

const DRAFT_FIELDS = [
  "name", "title", "bio", "profileImage", "location", "timezone", "timezoneReviewRequired",
  "phone", "website", "linkedin", "instagram", "facebook", "youtube", "tiktok", "whatsapp",
  "template", "theme", "dashboardBackground", "websiteBackground", "visibility",
  ...PORTFOLIO_SECTION_FLAGS,
] as const;

export function portfolioForEditor<T extends { profileDraft: unknown; published: boolean }>(portfolio: T) {
  const { profileDraft, ...live } = portfolio;
  for (const key of ["publishedSnapshot", "publishedSkillSearch", "publishedEducationSearch", "publishedExperienceSearch", "publishedProjectSearch", "publishedServiceSearch", "publishedTestimonialSearch", "publishedInsightSearch"]) {
    delete (live as Record<string, unknown>)[key];
  }
  const draft = profileDraft && typeof profileDraft === "object" && !Array.isArray(profileDraft)
    ? profileDraft as Record<string, unknown> : null;
  const overlay: Record<string, unknown> = {};
  if (draft) for (const key of DRAFT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(draft, key)) overlay[key] = draft[key];
  }
  return { ...live, ...overlay, published: portfolio.published, hasProfileDraft: Boolean(draft) };
}
