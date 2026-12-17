import { PORTFOLIO_TEMPLATE_SECTION_ORDER, type PortfolioSectionId, resolvePortfolioTemplate } from "./portfolio-templates.ts";

export type PortfolioDestinationId = "home" | "about" | "career" | "education" | "timeline" | "expertise" | "work" | "services" | "insights" | "testimonials" | "contact";
const GROUPS: Record<PortfolioDestinationId, readonly PortfolioSectionId[]> = {
  home: ["identity"], about: ["story"], career: ["career"], education: ["education"], timeline: ["timeline"],
  expertise: ["skills"], work: ["projects", "media"], services: ["services"],
  insights: ["insights", "testimonials"], testimonials: ["testimonials"], contact: ["contact"],
};
const LABELS: Record<PortfolioDestinationId, string> = { home: "Overview", about: "About", career: "Experience", education: "Education", timeline: "Timeline", expertise: "Expertise", work: "Selected work", services: "Services", insights: "Insights", testimonials: "Testimonials", contact: "Contact" };

export function getPortfolioDestinations(templateId: string, available: readonly PortfolioSectionId[]) {
  const resolved = resolvePortfolioTemplate(templateId);
  const professional = resolved.template.id === "professional";
  const order: readonly PortfolioSectionId[] = professional
    ? ["identity", "story", "career", "education", "timeline", "skills", "projects", "services", "insights", "testimonials", "contact"]
    : resolved.template.id === "professional" ? [] : PORTFOLIO_TEMPLATE_SECTION_ORDER[resolved.template.id];
  const availableSet = new Set(available);
  const groups = (id: PortfolioDestinationId) => {
    if (!professional) return id === "testimonials" ? [] : GROUPS[id];
    if (id === "insights") return ["insights"] as const;
    if (id === "testimonials") return ["testimonials"] as const;
    return GROUPS[id];
  };
  const destinations = (Object.keys(GROUPS) as PortfolioDestinationId[])
    .filter((id) => groups(id).some((section) => availableSet.has(section)));
  return destinations
    .sort((a, b) => a === "home" ? -1 : b === "home" ? 1 : order.findIndex((section) => groups(a).includes(section)) - order.findIndex((section) => groups(b).includes(section)))
    .map((id) => ({ id, label: LABELS[id], sections: groups(id).filter((section) => availableSet.has(section)) }));
}
