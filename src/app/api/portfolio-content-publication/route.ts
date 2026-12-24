import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireSameOriginApiRequest } from "@/lib/authorization";
import { readBoundedRequestJson } from "@/lib/bounded-request-body";

export const dynamic = "force-dynamic";
function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
async function owner(request: Request) {
  const user = await getCurrentUser();
  if (!user) return { error: reply({ message: "Sign in first." }, 401), site: null };
  const target = new URL(request.url).searchParams.get("adminUserId")?.trim();
  if (target && user.role !== "SUPER_ADMIN") return { error: reply({ message: "Access denied." }, 403), site: null };
  const site = await prisma.portfolioSite.findUnique({
    where: { userId: target || user.id },
    select: { id: true, published: true, contentRevision: true, contentDraftDirty: true },
  });
  return site ? { site, error: null } : { site: null, error: reply({ message: "Portfolio not found." }, 404) };
}
export async function GET(request: Request) {
  try {
    const result = await owner(request);
    return result.error || reply({ success: true, ...result.site });
  } catch { return reply({ message: "Unable to load publication status." }, 500); }
}
export async function POST(request: Request) {
  const origin = requireSameOriginApiRequest(request);
  if (origin) return origin;
  try {
    const result = await owner(request);
    if (!result.site) return result.error!;
    if (!result.site.published) return reply({ message: "Publish the portfolio profile first." }, 409);
    let body: unknown;
    try { body = await readBoundedRequestJson(request, 1024); }
    catch { return reply({ message: "Invalid request." }, 400); }
    const revision = body && typeof body === "object" ? (body as Record<string, unknown>).revision : null;
    if (!Number.isSafeInteger(revision) || Number(revision) < 0) return reply({ message: "Invalid revision." }, 400);
    const saved = await prisma.$transaction(async tx => {
      // Lock and recheck publication state to serialize against unpublishing.
      const rows = await tx.$queryRaw<{ published: boolean }[]>`SELECT "published" FROM "PortfolioSite" WHERE "id" = ${result.site!.id} FOR UPDATE`;
      if (!rows[0]?.published) return false;
      const resultRows = await tx.$queryRaw<{ saved: boolean }[]>`SELECT publish_portfolio_content(${result.site!.id}, ${Number(revision)}::integer) AS saved`;
      return resultRows[0]?.saved === true;
    });
    return saved ? reply({ success: true, message: "Saved content published." }) :
      reply({ message: "Content changed in another session. Refresh the publication status and review before publishing." }, 409);
  } catch { return reply({ message: "Unable to publish content. Please retry." }, 500); }
}
