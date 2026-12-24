import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { requireSameOriginApiRequest } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { readBoundedRequestJson } from "@/lib/bounded-request-body";
import { isPortfolioEntryKind } from "@/lib/portfolio-entry-contract";
import { safePortfolioExternalLink, safePortfolioImageUrl } from "@/lib/portfolio-public";

export const dynamic = "force-dynamic";

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function ownerPortfolio(request: Request, mutation = false) {
  if (mutation) {
    const error = requireSameOriginApiRequest(request);
    if (error) return { error, id: null };
  }
  const user = await getCurrentUser();
  if (!user) return { error: reply({ success: false, message: "Sign in to manage portfolio content." }, 401), id: null };
  const target = new URL(request.url).searchParams.get("adminUserId")?.trim();
  if (target && user.role !== "SUPER_ADMIN") {
    return { error: reply({ success: false, message: "Access denied." }, 403), id: null };
  }
  const portfolio = await prisma.portfolioSite.findUnique({
    where: { userId: target || user.id }, select: { id: true },
  });
  return portfolio ? { error: null, id: portfolio.id } :
    { error: reply({ success: false, message: "Portfolio not found." }, 404), id: null };
}

async function readInput(request: Request) {
  try {
    const body = await readBoundedRequestJson(request, 32_000);
    return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function parseEntry(input: Record<string, unknown>) {
  const kind = input.kind;
  const title = text(input.title);
  const organization = text(input.organization);
  const description = text(input.description);
  const url = text(input.url);
  const imageUrl = text(input.imageUrl);
  const altText = text(input.altText);
  const projectId = text(input.projectId);
  const dateText = text(input.date);
  const sortOrder = input.sortOrder === undefined ? 0 : input.sortOrder;
  if (!isPortfolioEntryKind(kind) || !title || title.length > 160 ||
    organization.length > 160 || description.length > 10_000 || altText.length > 300 ||
    typeof input.visible !== "boolean" || typeof sortOrder !== "number" ||
    !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999 ||
    (url && !safePortfolioExternalLink(url)) || (imageUrl && !safePortfolioImageUrl(imageUrl)) ||
    (imageUrl && !altText) || (kind === "PROJECT_GALLERY" && (!projectId || !imageUrl)) ||
    (kind !== "PROJECT_GALLERY" && projectId)) return null;
  let date: Date | null = null;
  if (dateText) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return null;
    date = new Date(dateText + "T00:00:00.000Z");
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateText) return null;
  }
  return {
    kind, title, organization: organization || null, description: description || null,
    url: url ? safePortfolioExternalLink(url) : null,
    imageUrl: imageUrl ? safePortfolioImageUrl(imageUrl) : null, altText: altText || null,
    projectId: kind === "PROJECT_GALLERY" ? projectId : null,
    visible: input.visible, sortOrder, date,
  };
}

export async function GET(request: Request) {
  try {
    const owner = await ownerPortfolio(request);
    if (!owner.id) return owner.error!;
    const [entries, projects] = await Promise.all([
      prisma.portfolioEntry.findMany({ where: { portfolioId: owner.id }, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { id: "asc" }] }),
      prisma.project.findMany({ where: { portfolioId: owner.id }, select: { id: true, title: true }, orderBy: { sortOrder: "asc" } }),
    ]);
    return reply({ success: true, entries, projects });
  } catch {
    return reply({ success: false, message: "Unable to load portfolio content." }, 500);
  }
}

async function save(request: Request, updating: boolean) {
  try {
    const owner = await ownerPortfolio(request, true);
    if (!owner.id) return owner.error!;
    const input = await readInput(request);
    const data = input && parseEntry(input);
    const id = input ? text(input.id) : "";
    if (!data || (updating && !id)) return reply({ success: false, message: "Check the content fields and links." }, 400);
    if (data.projectId && !await prisma.project.findFirst({ where: { id: data.projectId, portfolioId: owner.id }, select: { id: true } })) {
      return reply({ success: false, message: "Project not found in this portfolio." }, 404);
    }
    if (updating) {
      const existing = await prisma.portfolioEntry.findFirst({ where: { id, portfolioId: owner.id } });
      if (!existing) return reply({ success: false, message: "Content not found." }, 404);
      const credentialChanged = existing.kind !== data.kind || existing.title !== data.title ||
        existing.organization !== data.organization || existing.url !== data.url ||
        (existing.date?.toISOString() ?? null) !== (data.date?.toISOString() ?? null);
      const result = await prisma.portfolioEntry.updateMany({
        where: { id, portfolioId: owner.id, updatedAt: existing.updatedAt },
        data: { ...data, ...(credentialChanged ? { verificationStatus: "UNVERIFIED", verifiedAt: null } : {}) },
      });
      if (!result.count) return reply({ success: false, message: "Content changed in another session. Reload and retry." }, 409);
    } else {
      await prisma.portfolioEntry.create({ data: { ...data, portfolioId: owner.id } });
    }
    return reply({ success: true });
  } catch {
    return reply({ success: false, message: "Unable to save portfolio content." }, 500);
  }
}

export async function POST(request: Request) { return save(request, false); }
export async function PUT(request: Request) { return save(request, true); }

export async function DELETE(request: Request) {
  try {
    const owner = await ownerPortfolio(request, true);
    if (!owner.id) return owner.error!;
    const input = await readInput(request);
    const id = input ? text(input.id) : "";
    if (!id) return reply({ success: false, message: "Content ID is required." }, 400);
    const result = await prisma.portfolioEntry.deleteMany({ where: { id, portfolioId: owner.id } });
    return result.count ? reply({ success: true }) : reply({ success: false, message: "Content not found." }, 404);
  } catch {
    return reply({ success: false, message: "Unable to delete portfolio content." }, 500);
  }
}
