import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { assessPortfolio, recommendPortfolio } from "@/lib/portfolio-assessment";
import { portfolioForEditor } from "@/lib/portfolio-profile-draft";

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return reply({ success: false }, 401);
    const target = new URL(request.url).searchParams.get("adminUserId")?.trim();
    if (target && user.role !== "SUPER_ADMIN") return reply({ success: false }, 403);
    const portfolio = await prisma.portfolioSite.findUnique({
      where: { userId: target || user.id },
      select: { name: true, title: true, bio: true, profileImage: true, published: true, profileDraft: true, profileDraftRevision: true,
        projects: { select: { title: true, description: true, technologies: true }, orderBy: { sortOrder: "asc" }, take: 50 },
        experiences: { select: { jobTitle: true, description: true }, orderBy: { sortOrder: "asc" }, take: 50 },
        skills: { select: { name: true }, take: 100 },
        education: { select: { institution: true, field: true }, take: 50 },
        additionalEntries: { where: { kind: "CERTIFICATION" }, select: { verificationStatus: true }, take: 100 },
        _count: { select: { education: true, experiences: true, skills: true, projects: true } } },
    });
    if (!portfolio) return reply({ success: false }, 404);
    const profile = portfolioForEditor(portfolio) as Record<string, unknown>;
    const value = (key: "name" | "title" | "bio" | "profileImage", fallback: string | null) =>
      typeof profile[key] === "string" || profile[key] === null ? profile[key] as string | null : fallback;
    const recommendations = recommendPortfolio({ bio: value("bio", portfolio.bio), projects: portfolio.projects, experiences: portfolio.experiences,
      skills: portfolio.skills, education: portfolio.education, certifications: portfolio.additionalEntries.length,
      verifiedCertifications: portfolio.additionalEntries.filter(item => item.verificationStatus === "VERIFIED").length });
    return reply({ success: true, recommendations, assessment: assessPortfolio({
      name: value("name", portfolio.name) ?? "", title: value("title", portfolio.title) ?? "",
      bio: value("bio", portfolio.bio), profileImage: value("profileImage", portfolio.profileImage),
      education: portfolio._count.education, experience: portfolio._count.experiences,
      skills: portfolio._count.skills, projects: portfolio._count.projects,
    }) });
  } catch {
    return reply({ success: false, message: "Unable to review portfolio." }, 500);
  }
}
