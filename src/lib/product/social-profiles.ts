export const SOCIAL_PROFILE_PLATFORMS = [
  "linkedin",
  "instagram",
  "facebook",
  "youtube",
  "tiktok",
] as const;

export type SocialProfilePlatform = (typeof SOCIAL_PROFILE_PLATFORMS)[number];
export type SocialProfileValues = Partial<Record<SocialProfilePlatform, string | null>>;
export type SocialProfileOrder = readonly SocialProfilePlatform[];

const LABELS: Record<SocialProfilePlatform, string> = {
  linkedin: "LinkedIn",
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
};

const HOSTS: Record<SocialProfilePlatform, readonly string[]> = {
  linkedin: ["linkedin.com"],
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.com"],
  youtube: ["youtube.com", "youtu.be"],
  tiktok: ["tiktok.com"],
};

export type ResolvedSocialProfile = {
  platform: SocialProfilePlatform;
  label: string;
  href: string;
};

/**
 * Validate both the URL scheme and the platform host. The public renderer calls
 * this only for a published portfolio whose existing showContact switch is on.
 */
export function safeSocialProfileUrl(platform: SocialProfilePlatform, value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 2_048 || /[\u0000-\u0020\u007f]/.test(value)) return null;

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const permitted = HOSTS[platform].some((root) => host === root || host.endsWith(`.${root}`));
    return permitted ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The current deployed schema has one existing publication switch for contact
 * details. Until per-profile visibility/order columns exist, published +
 * showContact is the only durable consent boundary, and the stable default
 * order is used. Callers may pass a versioned future contract without changing
 * how legacy records are interpreted.
 */
export function resolvePublishedSocialProfiles(input: {
  profiles: SocialProfileValues;
  published: boolean;
  showContact: boolean;
  order?: SocialProfileOrder;
  visibility?: Partial<Record<SocialProfilePlatform, boolean>>;
}): ResolvedSocialProfile[] {
  if (!input.published || !input.showContact) return [];

  const requested = input.order ?? SOCIAL_PROFILE_PLATFORMS;
  const order = [...new Set(requested.filter((item): item is SocialProfilePlatform =>
    SOCIAL_PROFILE_PLATFORMS.includes(item),
  ))];
  for (const platform of SOCIAL_PROFILE_PLATFORMS) {
    if (!order.includes(platform)) order.push(platform);
  }

  return order.flatMap((platform) => {
    if (input.visibility && input.visibility[platform] !== true) return [];
    const href = safeSocialProfileUrl(platform, input.profiles[platform]);
    return href ? [{ platform, label: LABELS[platform], href }] : [];
  });
}
