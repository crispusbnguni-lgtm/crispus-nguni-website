export const PROFESSIONAL_CV_STYLES = [
  { id: "classic", label: "Classic", description: "Traditional single-column résumé" },
  { id: "executive", label: "Executive", description: "Strong nameplate and leadership hierarchy" },
  { id: "editorial", label: "Editorial", description: "Serif headings with restrained spacing" },
  { id: "modern", label: "Modern", description: "Contemporary two-column contact and content" },
  { id: "academic", label: "Academic", description: "Education and career entries with full dates" },
  { id: "compact", label: "Compact", description: "Condensed spacing for shorter print output" },
  { id: "technical", label: "Technical", description: "Monospaced detail labels and clear structure" },
  { id: "creative", label: "Creative", description: "Editorial accent rule and generous section titles" },
] as const;

export type ProfessionalCvStyleId = (typeof PROFESSIONAL_CV_STYLES)[number]["id"];
export const PROFESSIONAL_CV_STYLE_CLASS: Record<ProfessionalCvStyleId, string> = {
  classic: "cvClassic",
  executive: "cvExecutive",
  editorial: "cvEditorial",
  modern: "cvModern",
  academic: "cvAcademic",
  compact: "cvCompact",
  technical: "cvTechnical",
  creative: "cvCreative",
};

export function createPublicPortfolioShareUrl(origin: string, slug: string): string | null {
  if (typeof slug !== "string" || slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  try {
    const url = new URL(origin);
    const secure = url.protocol === "https:";
    const localDevelopment = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((!secure && !localDevelopment) || url.username || url.password) return null;
    return `${url.origin}/p/${slug}`;
  } catch { return null; }
}
