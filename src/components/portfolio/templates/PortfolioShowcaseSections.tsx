import { PortfolioImage } from "@/components/portfolio/PortfolioImage";
import type { PortfolioData } from "./ProfessionalTemplate";
import styles from "./ProductPortfolioRenderer.module.css";

export function PortfolioTimelineSection({ portfolio }: { portfolio: PortfolioData }) {
  const entries = [
    ...(portfolio.showExperience ? portfolio.experiences.map((item) => ({ id: `experience:${item.id}`, date: item.startDate, title: item.jobTitle, organization: item.company, current: item.current, endDate: item.endDate })) : []),
    ...(portfolio.showEducation ? portfolio.education.map((item) => ({ id: `education:${item.id}`, date: item.startDate, title: item.degree, organization: item.institution, current: item.current, endDate: item.endDate })) : []),
  ].sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime());
  if (!entries.length) return null;
  return <section id="timeline" aria-labelledby="portfolio-timeline-title" className="px-6 py-16 sm:py-24"><div className="mx-auto max-w-5xl"><p className={styles.eyebrow}>Timeline</p><h2 id="portfolio-timeline-title" className="mt-2 text-3xl font-semibold">Career chronology</h2><ol className="mt-8 border-l border-current/20 pl-5">{entries.map((entry) => <li key={entry.id} className="relative border-b border-current/10 py-5 last:border-0"><span aria-hidden="true" className="absolute -left-[1.62rem] top-7 h-2.5 w-2.5 rounded-full bg-[var(--portfolio-accent)] ring-4 ring-[var(--bg)]"/><p className="text-xs text-current/60">{new Date(entry.date).getFullYear()} – {entry.current ? "Present" : entry.endDate ? new Date(entry.endDate).getFullYear() : ""}</p><h3 className="mt-1 font-semibold">{entry.title}</h3><p className="mt-0.5 text-sm text-current/70">{entry.organization}</p></li>)}</ol></div></section>;
}

export function PortfolioMediaSection({ portfolio }: { portfolio: PortfolioData }) {
  const projects = portfolio.showProjects ? portfolio.projects.filter((project) => project.image) : [];
  const profileImage = portfolio.showHero ? portfolio.profileImage : null;
  if (!profileImage && !projects.length) return null;
  return <section id="media" aria-labelledby="portfolio-media-title" className="px-6 py-16 sm:py-24"><div className="mx-auto max-w-7xl"><p className={styles.eyebrow}>Media</p><h2 id="portfolio-media-title" className="mt-2 text-3xl font-semibold">Selected visuals</h2><div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{profileImage && <figure className="overflow-hidden rounded-2xl border border-current/10 bg-black/10"><div className="relative aspect-[16/10] bg-black/10"><PortfolioImage src={profileImage} alt={`${portfolio.name} profile`} className="object-cover" fallback={<div className="grid h-full place-items-center text-sm text-current/60">Profile image unavailable</div>}/></div><figcaption className="p-3 text-sm text-current/65">{portfolio.name}</figcaption></figure>}{projects.map((project) => <figure key={project.id} className="overflow-hidden rounded-2xl border border-current/10 bg-black/10"><div className="relative aspect-[16/10] bg-black/10"><PortfolioImage src={project.image} alt={project.title} className="object-cover" fallback={<div className="grid h-full place-items-center text-sm text-current/60">Project image unavailable</div>}/></div><figcaption className="p-3 text-sm text-current/65">{project.title}</figcaption></figure>)}</div></div></section>;
}
