import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";

/** Preserve old article links while moving their canonical URL under the owner portfolio. */
export default async function LegacyPortfolioInsight({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const rows = await prisma.$queryRaw<{ slug: string; insightSlug: string }[]>`
    SELECT p."slug", item->>'slug' AS "insightSlug" FROM "PortfolioSite" p
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p."publishedSnapshot"->'insights', '[]'::jsonb)) item
    WHERE p."published" = true AND p."showInsights" = true AND item->>'slug' = ${slug}
    ORDER BY p."updatedAt" DESC, p."id" LIMIT 1
  `;
  const insight = rows[0];
  if (!insight) notFound();
  redirect(`/p/${encodeURIComponent(insight.slug)}/insights/${encodeURIComponent(insight.insightSlug)}`);
}
