export const CV_STYLES = ["classic", "executive", "editorial", "modern", "academic", "compact", "technical", "creative"] as const;
export const CONTACT_FIELDS = ["phone", "website", "linkedin", "instagram", "facebook", "youtube", "tiktok"] as const;
export type StudioStyle = (typeof CV_STYLES)[number];
export type StudioSelection = Record<(typeof CONTACT_FIELDS)[number], boolean>;
export type StudioPreferences = { cvStyle: StudioStyle; cardSelection: StudioSelection; cvSelection: StudioSelection };

export function defaultStudioPreferences(): StudioPreferences {
  const empty = () => ({ phone: false, website: false, linkedin: false, instagram: false, facebook: false, youtube: false, tiktok: false });
  return { cvStyle: "classic", cardSelection: empty(), cvSelection: empty() };
}

export function parseStudioPreferences(value: unknown): StudioPreferences | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.cvStyle !== "string" || !(CV_STYLES as readonly string[]).includes(input.cvStyle)) return null;
  function selection(value: unknown): StudioSelection | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (CONTACT_FIELDS.some(key => typeof record[key] !== "boolean")) return null;
    return Object.fromEntries(CONTACT_FIELDS.map(key => [key, record[key]])) as StudioSelection;
  }
  const cardSelection = selection(input.cardSelection);
  const cvSelection = selection(input.cvSelection);
  return cardSelection && cvSelection ? { cvStyle: input.cvStyle as StudioStyle, cardSelection, cvSelection } : null;
}
