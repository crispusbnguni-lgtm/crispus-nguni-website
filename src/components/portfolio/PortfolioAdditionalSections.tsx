import { isPortfolioEntryKind, PORTFOLIO_ENTRY_KINDS, PORTFOLIO_ENTRY_LABELS } from "@/lib/portfolio-entry-contract";
import { safePortfolioExternalLink, safePortfolioImageUrl } from "@/lib/portfolio-public";

type PublicEntry = {
  id: string; kind: string; title: string; organization: string | null;
  description: string | null; date: Date | null; url: string | null;
  imageUrl: string | null; altText: string | null; project: { title: string } | null;
  verificationStatus?: string; verifiedAt?: Date | null;
};

export function PortfolioAdditionalSections({ entries, showProjects }: { entries: PublicEntry[]; showProjects: boolean }) {
  return <div className="mx-auto max-w-6xl space-y-12 px-6 py-12">
    {PORTFOLIO_ENTRY_KINDS.map(kind => {
      if (kind === "PROJECT_GALLERY" && !showProjects) return null;
      const items = entries.filter(entry => isPortfolioEntryKind(entry.kind) && entry.kind === kind);
      if (!items.length) return null;
      return <section key={kind} aria-label={PORTFOLIO_ENTRY_LABELS[kind]}>
        <h2 className="mb-5 text-2xl font-semibold">{PORTFOLIO_ENTRY_LABELS[kind]}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {items.map(entry => {
            const href = safePortfolioExternalLink(entry.url);
            const image = safePortfolioImageUrl(entry.imageUrl);
            return <article key={entry.id} className="rounded-2xl border border-white/15 bg-black/15 p-5">
              {image && entry.altText && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image} alt={entry.altText} loading="lazy" className="mb-4 max-h-72 w-full rounded-xl object-cover" />
              )}
              {entry.project && kind === "PROJECT_GALLERY" && <p className="text-sm opacity-70">{entry.project.title}</p>}
              <h3 className="text-lg font-semibold">{entry.title}</h3>
              {kind === "CERTIFICATION" && entry.verificationStatus === "VERIFIED" && <p className="text-sm font-semibold text-emerald-300">Independently reviewed</p>}
              {entry.organization && <p className="text-sm opacity-80">{entry.organization}</p>}
              {entry.date && <time dateTime={entry.date.toISOString().slice(0, 10)} className="text-sm opacity-70">{entry.date.toISOString().slice(0, 10)}</time>}
              {entry.description && <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{entry.description}</p>}
              {href && <a href={href} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block underline">View source <span className="sr-only">for {entry.title}</span></a>}
            </article>;
          })}
        </div>
      </section>;
    })}
  </div>;
}
