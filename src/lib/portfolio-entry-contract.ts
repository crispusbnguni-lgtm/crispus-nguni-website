export const PORTFOLIO_ENTRY_KINDS = [
  "CERTIFICATION", "ACHIEVEMENT", "AWARD", "PUBLICATION", "MEMBERSHIP",
  "CASE_STUDY", "INTEREST", "CUSTOM_SECTION", "PROJECT_GALLERY",
] as const;

export type PortfolioEntryKind = (typeof PORTFOLIO_ENTRY_KINDS)[number];

export const PORTFOLIO_ENTRY_LABELS: Record<PortfolioEntryKind, string> = {
  CERTIFICATION: "Certifications", ACHIEVEMENT: "Achievements", AWARD: "Awards",
  PUBLICATION: "Publications", MEMBERSHIP: "Professional memberships",
  CASE_STUDY: "Case studies", INTEREST: "Professional interests",
  CUSTOM_SECTION: "Custom sections", PROJECT_GALLERY: "Project galleries",
};

export function isPortfolioEntryKind(value: unknown): value is PortfolioEntryKind {
  return typeof value === "string" && (PORTFOLIO_ENTRY_KINDS as readonly string[]).includes(value);
}
