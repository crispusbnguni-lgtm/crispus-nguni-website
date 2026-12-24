import { snapshotSection } from "@/lib/portfolio-published-snapshot";
import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { resolvePublicSiteBaseUrl } from "@/lib/portfolio-public";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolvePublicSiteBaseUrl();

  const portfolios = await prisma.portfolioSite.findMany({
    where: { published: true, visibility: "PUBLIC" },
    select: { slug: true, updatedAt: true, showInsights: true, publishedSnapshot: true },
  });
  const insights = portfolios.flatMap(portfolio => portfolio.showInsights
    ? snapshotSection(portfolio.publishedSnapshot, "insights").filter(row => typeof row.slug === "string")
      .map(row => ({ slug: String(row.slug), portfolio: { slug: portfolio.slug } })) : []);

  return [
    {
      url: baseUrl,
      lastModified: new Date(),
    },
    ...["about", "how-it-works", "services", "contact", "explore"].map((path) => ({
      url: `${baseUrl}/${path}`,
      lastModified: new Date(),
    })),
    ...portfolios.map((portfolio) => ({
      url: `${baseUrl}/p/${portfolio.slug}`,
      lastModified: portfolio.updatedAt,
    })),
    ...insights.map((insight) => ({
      url: `${baseUrl}/p/${insight.portfolio.slug}/insights/${insight.slug}`,
      lastModified: new Date(),
    })),
  ];
}
