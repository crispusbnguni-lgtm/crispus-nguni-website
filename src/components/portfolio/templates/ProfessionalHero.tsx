import { ArrowDownRight, MapPin } from "lucide-react";
import { PortfolioImage } from "@/components/portfolio/PortfolioImage";
import styles from "./ProductPortfolioRenderer.module.css";

function conciseIntroduction(value: string | null) {
  if (!value) return "";
  const firstParagraph = value
    .replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/g, "$1")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[\*_`#>]/g, "")
    .split(/\n\s*\n/)[0]
    .replace(/\s+/g, " ")
    .trim();
  const firstSentence = firstParagraph.match(/^(.+?[.!?])(?:\s|$)/)?.[1];
  if (firstSentence && firstSentence.length <= 180) return firstSentence;
  if (firstParagraph.length <= 180) return firstParagraph;
  const excerpt = firstParagraph.slice(0, 177);
  const wordBoundary = excerpt.lastIndexOf(" ");
  return `${excerpt.slice(0, wordBoundary > 120 ? wordBoundary : 177).trimEnd()}…`;
}

export function ProfessionalHero({
  name,
  title,
  bio,
  profileImage,
  location,
  contactAvailable,
}: {
  name: string;
  title: string;
  bio: string | null;
  profileImage: string | null;
  location: string | null;
  contactAvailable: boolean;
}) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const introduction = conciseIntroduction(bio);
  const displayLocation = location?.trim().replace(/\s+/g, " ");

  return (
    <section className={styles.professionalHero} aria-labelledby="professional-name">
      <div className={styles.heroCopy}>
        <p className={styles.heroKicker}>Professional profile</p>
        <h1 id="professional-name">{name}</h1>
        {title && <p className={styles.heroTitle}>{title}</p>}
        {introduction && <p className={styles.heroSummary}>{introduction}</p>}
        {displayLocation && <p className={styles.heroLocation}><MapPin aria-hidden="true" size={16} />{displayLocation}</p>}
        <div className={styles.heroActions}>
          {contactAvailable && <a href="#contact" className={styles.primaryAction}>Contact <ArrowDownRight aria-hidden="true" size={16} /></a>}
          {bio?.trim() && <a href="#about" className={styles.secondaryAction}>Read profile</a>}
        </div>
      </div>
      {profileImage && <div className={styles.heroPortrait}>
        <PortfolioImage
          src={profileImage}
          alt={name}
          priority
          className="object-cover"
          sizes="(max-width: 700px) 76vw, 34vw"
          fallback={<div className={styles.heroInitials} aria-hidden="true">{initials || "•"}</div>}
        />
      </div>}
      {!profileImage && <div className={styles.heroMonogram} aria-hidden="true">{initials || "•"}</div>}
    </section>
  );
}
