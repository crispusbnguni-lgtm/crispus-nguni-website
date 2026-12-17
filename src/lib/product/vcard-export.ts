import { SOCIAL_PROFILE_PLATFORMS, safeSocialProfileUrl, type SocialProfilePlatform } from "./social-profiles.ts";

export type ContactCardFields = { name: string; title: string; phone?: string | null; website?: string | null } & Partial<Record<SocialProfilePlatform, string | null>>;
export type ContactCardSelection = { phone: boolean; website: boolean } & Record<SocialProfilePlatform, boolean>;

function escapeVCard(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function safeVCardPhone(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40 || !/^\+?[0-9().\-\s]{5,40}$/.test(value)) return null;
  const normalized = value.replace(/[().\-\s]/g, "");
  return normalized.length >= 5 ? normalized : null;
}

function safeVCardUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 2_048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function createVCard(fields: ContactCardFields, selection: ContactCardSelection) {
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${escapeVCard(fields.name)}`, `TITLE:${escapeVCard(fields.title)}`];
  const phone = selection.phone ? safeVCardPhone(fields.phone) : null;
  const website = selection.website ? safeVCardUrl(fields.website) : null;
  if (phone) lines.push(`TEL;TYPE=WORK,VOICE:${escapeVCard(phone)}`);
  if (website) lines.push(`URL:${escapeVCard(website)}`);
  for (const platform of SOCIAL_PROFILE_PLATFORMS) {
    const profile = selection[platform] ? safeSocialProfileUrl(platform, fields[platform]) : null;
    if (profile) lines.push(`X-SOCIALPROFILE;TYPE=${platform}:${escapeVCard(profile)}`);
  }
  lines.push("END:VCARD");
  return `${lines.join("\r\n")}\r\n`;
}
