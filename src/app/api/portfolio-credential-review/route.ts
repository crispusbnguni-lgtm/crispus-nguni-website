import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireSameOriginApiRequest } from "@/lib/authorization";
import { readBoundedRequestJson } from "@/lib/bounded-request-body";
import { safePortfolioExternalLink } from "@/lib/portfolio-public";

export const dynamic = "force-dynamic";
function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
function sourceUrl(value: string | null) {
  const safe = safePortfolioExternalLink(value);
  if (!safe) return null;
  try { return new URL(safe).protocol === "https:" ? safe : null; } catch { return null; }
}
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "SUPER_ADMIN") return reply({ message: "Reviewer access required." }, 403);
  const entries = await prisma.portfolioEntry.findMany({
    where: { kind: "CERTIFICATION", verificationStatus: "PENDING", portfolio: { userId: { not: user.id } } },
    select: { id: true, title: true, organization: true, url: true, date: true, portfolio: { select: { name: true } } },
    orderBy: { updatedAt: "asc" }, take: 100,
  });
  return reply({ entries });
}
export async function POST(request: Request) {
  const origin = requireSameOriginApiRequest(request);
  if (origin) return origin;
  const user = await getCurrentUser();
  if (!user) return reply({ message: "Sign in first." }, 401);
  let input: Record<string, unknown>;
  try {
    const body = await readBoundedRequestJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    input = body as Record<string, unknown>;
  } catch { return reply({ message: "Invalid request." }, 400); }
  const id = typeof input.entryId === "string" ? input.entryId : "";
  if (!id) return reply({ message: "Entry is required." }, 400);
  try {
    if (input.action === "request") {
      const entry = await prisma.portfolioEntry.findFirst({
        where: { id, kind: "CERTIFICATION", portfolio: { userId: user.id } },
      });
      if (!entry) return reply({ message: "Certification not found." }, 404);
      if (!sourceUrl(entry.url)) return reply({ message: "Add a public HTTPS issuer verification link first." }, 400);
      const changed = await prisma.portfolioEntry.updateMany({
        where: { id, portfolioId: entry.portfolioId, updatedAt: entry.updatedAt },
        data: { verificationStatus: "PENDING", verifiedAt: null },
      });
      return changed.count ? reply({ success: true }) : reply({ message: "Entry changed. Reload and retry." }, 409);
    }
    if (input.action !== "review" || user.role !== "SUPER_ADMIN") return reply({ message: "Reviewer access required." }, 403);
    const decision = input.decision;
    const note = typeof input.note === "string" ? input.note.trim() : "";
    if ((decision !== "VERIFIED" && decision !== "REJECTED") || note.length < 10 || note.length > 2000 || input.checkedIssuer !== true) {
      return reply({ message: "Record your issuer check and a review note." }, 400);
    }
    const result = await prisma.$transaction(async tx => {
      const entry = await tx.portfolioEntry.findFirst({
        where: { id, kind: "CERTIFICATION", verificationStatus: "PENDING", portfolio: { userId: { not: user.id } } },
      });
      const url = entry && sourceUrl(entry.url);
      if (!entry || !url) return false;
      const changed = await tx.portfolioEntry.updateMany({
        where: { id, portfolioId: entry.portfolioId, verificationStatus: "PENDING", updatedAt: entry.updatedAt },
        data: { verificationStatus: decision, verifiedAt: decision === "VERIFIED" ? new Date() : null },
      });
      if (!changed.count) return false;
      await tx.portfolioCredentialReview.create({ data: {
        portfolioId: entry.portfolioId, entryId: id, reviewerId: user.id, decision, sourceUrl: url, note,
      } });
      return true;
    });
    return result ? reply({ success: true }) : reply({ message: "Request changed or is unavailable." }, 409);
  } catch { return reply({ message: "Unable to process verification. Please retry." }, 500); }
}
