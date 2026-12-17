import Link from "next/link";
import { notFound } from "next/navigation";
import { PersonalAppearanceControlPanel, PersonalAppearanceProvider } from "@/components/appearance/PersonalAppearanceProvider";
import { ProfessionalTools } from "@/components/portfolio/templates/ProfessionalTools";
import { requireUser } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { resolveConfiguredPublicSiteBaseUrl } from "@/lib/portfolio-public";

export const dynamic = "force-dynamic";

export default async function ProfessionalToolsPage() {
  const user = await requireUser();
  const portfolio = await prisma.portfolioSite.findUnique({
    where: { userId: user.id },
    select: {
      slug: true,
      name: true,
      title: true,
      bio: true,
      location: true,
      phone: true,
      website: true,
      linkedin: true,
      instagram: true,
      facebook: true,
      youtube: true,
      tiktok: true,
      published: true,
      showExperience: true,
      showEducation: true,
      showSkills: true,
      experiences: { orderBy: { sortOrder: "asc" }, select: { id: true, jobTitle: true, company: true, employmentType: true, location: true, startDate: true, endDate: true, current: true, description: true, sortOrder: true } },
      education: { orderBy: [{ sortOrder: "asc" }, { startDate: "desc" }], select: { id: true, institution: true, degree: true, field: true, location: true, startDate: true, endDate: true, current: true, description: true, sortOrder: true } },
      skills: { orderBy: { sortOrder: "asc" }, select: { id: true, name: true, category: true, level: true, description: true, sortOrder: true } },
    },
  });

  if (!portfolio) notFound();
  const baseUrl = resolveConfiguredPublicSiteBaseUrl();
  const publicUrl = portfolio.published && baseUrl ? `${baseUrl}/p/${portfolio.slug}` : null;

  return <PersonalAppearanceProvider accountId={user.id} scope="portfolio">
    <PersonalAppearanceControlPanel scope="portfolio" />
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
      <header className="mb-7 flex flex-col gap-5 rounded-[26px] border border-white/10 bg-[#102b43]/45 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)] backdrop-blur-xl sm:flex-row sm:items-end sm:justify-between sm:p-7">
        <div><p className="text-xs font-semibold uppercase tracking-[.2em] text-[#85cde6]">Professional identity</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Professional Studio</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">Prepare contact cards, a print-ready CV and a scan-friendly QR code from your existing portfolio information.</p></div>
        <Link href="/dashboard/portfolio" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-medium hover:bg-white/[.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]">Back to portfolio editor</Link>
      </header>
      <nav aria-label="Professional Studio destinations" className="mx-auto mb-5 flex max-w-5xl flex-wrap gap-2 rounded-2xl border border-white/10 bg-white/[.025] p-3">
        <a href="#business-card-studio" className="inline-flex min-h-10 items-center rounded-full border border-white/10 px-4 text-xs text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]">Business card</a>
        <a href="#cv-studio" className="inline-flex min-h-10 items-center rounded-full border border-white/10 px-4 text-xs text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]">CV Studio</a>
        <a href="#qr-sharing-studio" className="inline-flex min-h-10 items-center rounded-full border border-white/10 px-4 text-xs text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]">QR and sharing</a>
        <Link href="/dashboard/portfolio#portfolio-visibility" className="inline-flex min-h-10 items-center rounded-full border border-white/10 px-4 text-xs text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]">Publishing and privacy</Link>
        <a href="#professional-analytics" className="inline-flex min-h-10 items-center rounded-full border border-white/10 px-4 text-xs text-white/75 hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]">Analytics</a>
      </nav>
      {!portfolio.published && <div className="mx-auto mb-5 max-w-5xl rounded-2xl border border-amber-100/15 bg-amber-100/[.04] p-4 text-sm leading-6 text-amber-50/80"><strong className="text-amber-50">Sharing is gated.</strong> Your portfolio is unpublished. Review and publish it from the portfolio editor before generating a public QR link.</div>}
      {portfolio.published && !baseUrl && <div className="mx-auto mb-5 max-w-5xl rounded-2xl border border-amber-100/15 bg-amber-100/[.04] p-4 text-sm leading-6 text-amber-50/80"><strong className="text-amber-50">A verified public URL is not configured.</strong> QR and copy-link actions remain disabled until APP_URL or NEXT_PUBLIC_APP_URL is configured as a clean HTTPS origin.</div>}
      <ProfessionalTools portfolio={portfolio} publicUrl={publicUrl} />
      <section id="professional-analytics" aria-labelledby="professional-analytics-title" className="mx-auto mt-5 max-w-5xl rounded-2xl border border-white/10 bg-white/[.025] p-5 sm:p-6"><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#85cde6]">Analytics</p><h2 id="professional-analytics-title" className="mt-2 text-lg font-semibold">Professional analytics are not connected</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-white/60">This installation has no verified account-scoped portfolio analytics producer or persistence contract. Visit counts and engagement statistics are not shown until a trusted source is available.</p></section>
    </div>
  </PersonalAppearanceProvider>;
}
