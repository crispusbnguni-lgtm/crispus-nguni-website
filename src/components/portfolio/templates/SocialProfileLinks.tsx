import type { SocialProfilePlatform, SocialProfileValues } from "@/lib/product/social-profiles";
import { resolvePublishedSocialProfiles, type SocialProfileOrder } from "@/lib/product/social-profiles";
import styles from "./SocialProfileLinks.module.css";
import { LensGlass } from "@/components/ui/LensGlass";

function PlatformIcon({ platform }: { platform: SocialProfilePlatform }) {
  if (platform === "linkedin") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3.5h16a.5.5 0 0 1 .5.5v16a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5Z" fill="currentColor"/><path d="M7 10h2v7H7zm1-3.5a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3ZM11 10h1.9v1h.03a2.1 2.1 0 0 1 1.9-1.05c2.05 0 2.42 1.35 2.42 3.1V17h-2v-3.5c0-.84-.02-1.92-1.17-1.92-1.17 0-1.35.91-1.35 1.86V17h-2Z" fill="var(--social-icon-contrast,#101820)"/></svg>;
  if (platform === "instagram") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="17.5" cy="6.8" r="1.2" fill="currentColor"/></svg>;
  if (platform === "facebook") return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.7 21v-8.2h2.8l.4-3.2h-3.2v-2c0-.9.3-1.5 1.6-1.5H17V3.2c-.3 0-1.3-.2-2.5-.2-2.5 0-4.2 1.5-4.2 4.3v2.3H7.5v3.2h2.8V21h3.4Z"/></svg>;
  if (platform === "youtube") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="4" fill="currentColor"/><path d="m10 9 5 3-5 3z" fill="var(--social-icon-contrast,#101820)"/></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M15.2 3h-3.1v11.7a2.7 2.7 0 1 1-2-2.6V9a5.9 5.9 0 1 0 5.1 5.8V8.9a7.4 7.4 0 0 0 4.3 1.4V7.2a4.3 4.3 0 0 1-4.3-4.2Z"/></svg>;
}

export function SocialProfileLinks({
  profiles,
  published,
  showContact,
  order,
  visibility,
  compact = false,
  surface = true,
}: {
  profiles: SocialProfileValues;
  published: boolean;
  showContact: boolean;
  order?: SocialProfileOrder;
  visibility?: Partial<Record<SocialProfilePlatform, boolean>>;
  compact?: boolean;
  surface?: boolean;
}) {
  const entries = resolvePublishedSocialProfiles({ profiles, published, showContact, order, visibility });
  if (!entries.length) return null;

  const links = <nav aria-label="Online presence" className={compact ? styles.compact : styles.socialNav}>
      <ul className={styles.socialList}>
        {entries.map(({ platform, label, href }) => (
          <li key={platform}>
            <a className={styles.socialLink} data-platform={platform} href={href} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${label} profile`} title={label}>
              <PlatformIcon platform={platform} />
              <span className={styles.visuallyHidden}>{label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>;
  return surface ? <LensGlass className={styles.socialGlass} radius={999}>{links}</LensGlass> : links;
}
